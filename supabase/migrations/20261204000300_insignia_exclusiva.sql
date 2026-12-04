-- Insignia exclusiva por torneo (p. ej. "Copa Pioneros"): solo la gana quien termina ese torneo, con número
-- de edición según su lugar final (el campeón tiene la Nº 001). Misma regla que packages/torneo (eventEditions).
-- Pionero queda cerrada: solo la tienen quienes terminaron Reta Zero.

alter table public.tournaments add column if not exists event_badge jsonb;

create table if not exists public.event_badges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null,
  subtitle text,
  edition int not null check (edition >= 1),
  total int not null check (total >= edition),
  earned_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (user_id, tournament_id),
  unique (tournament_id, edition)
);
alter table public.event_badges enable row level security;
drop policy if exists "insignias de torneo públicas" on public.event_badges;
create policy "insignias de torneo públicas" on public.event_badges for select using (true);
grant select on public.event_badges to anon, authenticated;

create or replace function public._check_tournament(t public.tournaments)
returns void language plpgsql stable set search_path = '' as $$
declare x jsonb; o text; n int; arch jsonb;
begin
  if t.pace->>'kind' not in ('en_vivo', 'jornadas', 'ventana') then raise exception 'Elige un ritmo válido.'; end if;
  if t.pace->>'kind' = 'ventana' and coalesce((t.pace->>'windowHours')::int, 0) not in (24, 48) then
    raise exception 'El plazo por ronda es de 24 o 48 horas.';
  end if;
  if t.pace->>'kind' = 'jornadas' and jsonb_array_length(coalesce(t.pace->'sessions', '[]')) = 0 then
    raise exception 'Agrega al menos una jornada.';
  end if;
  perform public._check_sessions(t.pace);
  if t.format in ('swiss_topcut', 'swiss') and t.swiss_rounds < 1 then raise exception 'Elige cuántas rondas suizas.'; end if;
  if t.format = 'swiss_topcut' and t.top_cut < 2 then raise exception 'Elige el tamaño del top cut.'; end if;
  if t.format = 'groups' then
    if t.group_count not between 2 and 8 then raise exception 'Elige de 2 a 8 grupos.'; end if;
    if t.group_advance not between 1 and 4 then raise exception 'Pasan de 1 a 4 por grupo.'; end if;
    if t.capacity < t.group_count * 3 then raise exception 'Con % grupos el cupo debe ser de al menos % jugadores.', t.group_count, t.group_count * 3; end if;
  end if;
  -- Premios: lista corta y cerrada; el detalle es texto libre corto.
  if jsonb_typeof(t.prize_list) <> 'array' or jsonb_array_length(t.prize_list) > 12 then
    raise exception 'Puedes poner hasta 12 premios.';
  end if;
  for x in select * from jsonb_array_elements(t.prize_list) loop
    if coalesce(x->>'place', '') not in ('1', '2', '3', 'top4', 'top8', 'todos', 'mencion') then raise exception 'Elige para qué lugar es cada premio.'; end if;
    if coalesce(x->>'kind', '') not in ('carta', 'pase', 'dinero', 'fisico', 'otro') then raise exception 'Elige el tipo de cada premio.'; end if;
    if length(trim(coalesce(x->>'detail', ''))) not between 1 and 80 then raise exception 'Describe cada premio en 80 caracteres o menos.'; end if;
    perform public._require_clean(x->>'detail', 'texto', 'El detalle de un premio');
    if coalesce(x->>'choice', 'none') not in ('none', 'lista', 'libre') then raise exception 'Elige cómo se escoge cada premio.'; end if;
    -- Fotos del premio (opcional): hasta 3, subidas al almacenamiento "premios" (<usuario>/<archivo>).
    if x ? 'images' then
      if jsonb_typeof(x->'images') <> 'array' or jsonb_array_length(x->'images') > 3 then raise exception 'Cada premio admite hasta 3 fotos.'; end if;
      for o in select * from jsonb_array_elements_text(x->'images') loop
        if o !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' then raise exception 'Una foto de premio no es válida; vuelve a subirla.'; end if;
      end loop;
    end if;
    if x->>'choice' = 'lista' then
      n := jsonb_array_length(coalesce(x->'options', '[]'));
      if n not between 2 and 12 then raise exception 'Un premio "a elegir de una lista" necesita de 2 a 12 opciones.'; end if;
      for o in select * from jsonb_array_elements_text(x->'options') loop
        if length(trim(o)) not between 1 and 60 then raise exception 'Cada opción de premio debe tener de 1 a 60 caracteres.'; end if;
        perform public._require_clean(o, 'texto', 'Una opción de premio');
      end loop;
    end if;
  end loop;
  -- Mazos permitidos.
  arch := coalesce(t.restrictions->'allowedArchetypes', '[]');
  if jsonb_typeof(arch) <> 'array' then raise exception 'La lista de mazos permitidos no es válida.'; end if;
  n := jsonb_array_length(arch);
  if n = 1 then raise exception 'Una lista de mazos permitidos necesita al menos 2 mazos.'; end if;
  if n > 40 then raise exception 'La lista de mazos permitidos admite hasta 40.'; end if;
  for o in select * from jsonb_array_elements_text(arch) loop
    if length(public._norm_archetype(o)) < 2 or length(trim(o)) > 40 then raise exception 'Cada mazo de la lista debe tener de 2 a 40 caracteres.'; end if;
    perform public._require_clean(o, 'texto', 'La lista de mazos permitidos');
  end loop;
  if (select count(distinct public._norm_archetype(v)) from jsonb_array_elements_text(arch) v) <> n then
    raise exception 'Hay mazos repetidos en la lista de permitidos.';
  end if;
  -- Insignia exclusiva (opcional): nombre corto y subtítulo, sin marcas ni groserías.
  if t.event_badge is not null then
    if jsonb_typeof(t.event_badge) <> 'object' then raise exception 'La insignia del torneo no es válida.'; end if;
    if length(trim(coalesce(t.event_badge->>'name', ''))) not between 3 and 22 then raise exception 'El nombre de la insignia lleva de 3 a 22 caracteres.'; end if;
    if length(trim(coalesce(t.event_badge->>'subtitle', ''))) > 32 then raise exception 'El subtítulo de la insignia lleva hasta 32 caracteres.'; end if;
    perform public._require_clean(t.event_badge->>'name', 'texto', 'El nombre de la insignia');
    perform public._require_clean(t.event_badge->>'subtitle', 'texto', 'El subtítulo de la insignia');
  end if;
  -- Nombres y textos públicos.
  perform public._require_clean(t.name, 'torneo', 'El nombre del torneo');
  perform public._require_clean(t.club, 'club', 'El nombre del club');
  perform public._require_clean(t.prizes, 'texto', 'La entrega de premios');
  perform public._require_clean(t.notes, 'texto', 'Las notas');
end $$;

create or replace function public._apply_tournament_fields(t public.tournaments, p jsonb)
returns public.tournaments language plpgsql stable set search_path = '' as $$
begin
  if p ? 'name' then t.name := trim(p->>'name'); end if;
  if p ? 'club' then t.club := nullif(trim(p->>'club'), ''); end if;
  if p ? 'category' then t.category := p->>'category'; end if;
  if p ? 'format' then t.format := p->>'format'; end if;
  if p ? 'swiss_rounds' then t.swiss_rounds := (p->>'swiss_rounds')::int; end if;
  if p ? 'top_cut' then t.top_cut := (p->>'top_cut')::int; end if;
  if p ? 'swiss_best_of' then t.swiss_best_of := (p->>'swiss_best_of')::int; end if;
  if p ? 'top_best_of' then t.top_best_of := (p->>'top_best_of')::int; end if;
  if p ? 'pace' then t.pace := p->'pace'; end if;
  if p ? 'deck_policy' then t.deck_policy := p->>'deck_policy'; end if;
  if p ? 'restrictions' then t.restrictions := coalesce(p->'restrictions', '{}'::jsonb); end if;
  if p ? 'capacity' then t.capacity := (p->>'capacity')::int; end if;
  if p ? 'starts_at' then t.starts_at := (p->>'starts_at')::timestamptz; end if;
  if p ? 'checkin_minutes' then t.checkin_minutes := (p->>'checkin_minutes')::int; end if;
  if p ? 'round_minutes' then t.round_minutes := nullif(p->>'round_minutes', '')::int; end if;
  if p ? 'confirm_minutes' then t.confirm_minutes := nullif(p->>'confirm_minutes', '')::int; end if;
  if p ? 'min_rank' then t.min_rank := (p->>'min_rank')::int; end if;
  if p ? 'prizes' then t.prizes := nullif(trim(p->>'prizes'), ''); end if;
  if p ? 'invite_only' then t.invite_only := coalesce((p->>'invite_only')::boolean, false); end if;
  t.invite_only := coalesce(t.invite_only, false);
  if p ? 'prize_list' then t.prize_list := coalesce(p->'prize_list', '[]'::jsonb); end if;
  t.prize_list := coalesce(t.prize_list, '[]'::jsonb);
  if p ? 'prize_hours' then t.prize_hours := coalesce(nullif(p->>'prize_hours', '')::int, 48); end if;
  t.prize_hours := coalesce(t.prize_hours, 48);
  if p ? 'auto_advance' then t.auto_advance := coalesce((p->>'auto_advance')::boolean, true); end if;
  t.auto_advance := coalesce(t.auto_advance, true);
  if p ? 'noshow_minutes' then t.noshow_minutes := nullif(p->>'noshow_minutes', '')::int; end if;
  if p ? 'notes' then t.notes := nullif(trim(p->>'notes'), ''); end if;
  if p ? 'group_count' then t.group_count := (p->>'group_count')::int; end if;
  t.group_count := coalesce(t.group_count, 4);
  if p ? 'group_advance' then t.group_advance := (p->>'group_advance')::int; end if;
  t.group_advance := coalesce(t.group_advance, 2);
  -- Inscripción prioritaria para quien invitó amigos: 0, 24 o 48 horas. No aplica en torneos con invitación.
  if p ? 'priority_hours' then t.priority_hours := coalesce(nullif(p->>'priority_hours', '')::int, 0); end if;
  t.priority_hours := coalesce(t.priority_hours, 0);
  if t.invite_only then t.priority_hours := 0; end if;
  -- Insignia exclusiva del torneo: {"name", "subtitle"} o null para no dar.
  if p ? 'event_badge' then
    t.event_badge := case when jsonb_typeof(p->'event_badge') = 'object'
      then jsonb_build_object('name', trim(p->'event_badge'->>'name'), 'subtitle', nullif(trim(coalesce(p->'event_badge'->>'subtitle', '')), ''))
      else null end;
  end if;
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  -- En grupos, las rondas de la fase salen de cuántos llegan: se fijan al empezar.
  if t.format = 'groups' then t.top_cut := 0; t.swiss_rounds := 0; end if;
  t.pace := public._complete_sessions(t.pace, public._planned_rounds(t));
  return t;
end $$;

create or replace function public._referrals_for_tournament(p_tournament uuid, p_notify boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; ref public.referrals; n int; who text;
begin
  for r in
    select g.user_id from public.registrations g
    where g.tournament_id = p_tournament and g.user_id is not null and g.status in ('checked_in', 'registered')
      and exists (select 1 from public.results x where x.registration_id = g.id)
  loop
    -- Pionero quedó cerrada en Reta Zero: ya no se da.
    update public.referrals set qualified_at = now(), qualified_tournament = p_tournament
      where referred_id = r.user_id and qualified_at is null
      returning * into ref;
    if found then
      n := public._active_referrals(ref.referrer_id);
      select username::text into who from public.profiles where id = r.user_id;
      if p_notify then
        perform public._notify(ref.referrer_id, 'insignia', who || ' terminó su primer torneo',
          'Ya cuenta como amigo activo. Llevas ' || n || case when n = 1 then ' amigo activo.' else ' amigos activos.' end, '/invitar');
      end if;
      if n >= 1 then perform public._grant_badge(ref.referrer_id, 'reclutador1', p_notify); end if;
      if n >= 3 then perform public._grant_badge(ref.referrer_id, 'reclutador3', p_notify); end if;
      if n >= 5 then perform public._grant_badge(ref.referrer_id, 'reclutador5', p_notify); end if;
    end if;
  end loop;
end $$;

-- Da la insignia exclusiva a quienes terminaron, numerada por lugar final, y avisa a cada uno.
create or replace function public._event_badges_for_tournament(p_tournament uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; r record; k int;
begin
  select * into t from public.tournaments where id = p_tournament;
  if t.event_badge is null then return; end if;
  for r in
    with f as (
      select g.user_id, x.placement from public.registrations g join public.results x on x.registration_id = g.id
      where g.tournament_id = p_tournament and g.user_id is not null and g.status in ('checked_in', 'registered')
    )
    select user_id, row_number() over (order by placement)::int as edition, count(*) over ()::int as total from f
  loop
    insert into public.event_badges (user_id, tournament_id, name, subtitle, edition, total)
    values (r.user_id, p_tournament, t.event_badge->>'name', t.event_badge->>'subtitle', r.edition, r.total)
    on conflict do nothing;
    get diagnostics k = row_count;
    if k > 0 then
      perform public._notify(r.user_id, 'insignia', 'Insignia exclusiva: ' || (t.event_badge->>'name'),
        'Nº ' || lpad(r.edition::text, 3, '0') || ' de ' || lpad(r.total::text, 3, '0') || '. Solo la tienen quienes terminaron ' || t.name || '.',
        '/perfil');
    end if;
  end loop;
end $$;

create or replace function public._referrals_on_finish()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public._referrals_for_tournament(new.id);
  exception when others then
    raise warning 'invitaciones al terminar falló: %', sqlerrm;
  end;
  begin
    perform public._event_badges_for_tournament(new.id);
  exception when others then
    raise warning 'insignia del torneo falló: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.my_unseen_rewards()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public._me(); res jsonb; b jsonb; ev jsonb;
begin
  select jsonb_build_object(
      'tournament_id', t.id, 'name', t.name, 'code', t.code, 'placement', x.placement, 'pr_delta', x.pr_delta,
      'wins', x.wins, 'losses', x.losses, 'draws', x.draws, 'new_medals', coalesce(to_jsonb(x.new_medals), '[]'::jsonb),
      'players', (select count(*) from public.results y where y.tournament_id = t.id),
      'prize', exists (select 1 from public.prize_awards a where a.tournament_id = t.id and a.user_id = uid))
    into res
  from public.results x join public.tournaments t on t.id = x.tournament_id
  where x.user_id = uid and x.seen_at is null and x.created_at > now() - interval '7 days' and t.status = 'finished'
  order by x.created_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('badge', badge, 'tournament_id', tournament_id) order by earned_at), '[]'::jsonb)
    into b from public.badges where user_id = uid and seen_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'subtitle', subtitle, 'edition', edition, 'total', total, 'tournament_id', tournament_id) order by earned_at), '[]'::jsonb)
    into ev from public.event_badges where user_id = uid and seen_at is null;
  if res is null and jsonb_array_length(b) = 0 and jsonb_array_length(ev) = 0 then return null; end if;
  return jsonb_build_object('result', res, 'badges', b, 'events', ev);
end $$;

create or replace function public.mark_rewards_seen()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me();
begin
  update public.results set seen_at = now() where user_id = uid and seen_at is null;
  update public.badges set seen_at = now() where user_id = uid and seen_at is null;
  update public.event_badges set seen_at = now() where user_id = uid and seen_at is null;
end $$;

revoke execute on function public._event_badges_for_tournament(uuid) from public, anon, authenticated;
