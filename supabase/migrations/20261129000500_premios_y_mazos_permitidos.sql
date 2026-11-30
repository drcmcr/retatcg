-- Reta · Entrega de premios y lista de mazos permitidos.
-- 1) Mazos permitidos: restrictions.allowedArchetypes (lista cerrada; el jugador elige uno). Misma regla que packages/torneo.
-- 2) Premios: cada premio puede ser fijo, "de una lista" o "libre" (el ganador escribe cuál). Al terminar el torneo
--    se crea una entrega por ganador: elige → solicitud enviada (Pocket) → entregado → recibido / no me llegó (caso al juez).
--    Sin chat libre: todos los avisos son textos fijos. Reta no cobra ni paga: el dinero se entrega fuera de la app.
-- 3) Arreglo: editar el torneo no guardaba premios ni "solo con invitación".

-- ───────── Mazos permitidos ─────────

create or replace function public._norm_archetype(p text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9]+', ' ', 'g'))
$$;

create or replace function public._archetype_allowed(r jsonb, p text)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_array_length(coalesce(r->'allowedArchetypes', '[]')) = 0
      or (public._norm_archetype(p) <> '' and exists (
            select 1 from jsonb_array_elements_text(r->'allowedArchetypes') x
            where public._norm_archetype(x) = public._norm_archetype(p)))
$$;

create or replace function public._has_restrictions(r jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_array_length(coalesce(r->'allowedSets', '[]')) > 0 or r ? 'upToReleaseOrder'
    or jsonb_array_length(coalesce(r->'bannedCards', '[]')) > 0 or jsonb_array_length(coalesce(r->'limitedCards', '[]')) > 0
    or coalesce(r->'ex'->>'kind', 'permitidos') <> 'permitidos'
    or coalesce((r->>'onlyDiamondRarity')::boolean, false) or coalesce((r->>'noPromos')::boolean, false)
    or coalesce(r->>'monotype', '') <> '' or btrim(coalesce(r->>'freeText', '')) <> ''
    or jsonb_array_length(coalesce(r->'allowedArchetypes', '[]')) > 0, false)
$$;

create or replace function public.declare_deck(p_tournament uuid, p_round int, p_archetype text, p_screenshot text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); t public.tournaments; reg uuid; eff text;
begin
  select * into t from public.tournaments where id = p_tournament;
  select id into reg from public.registrations where tournament_id = p_tournament and user_id = uid and status in ('registered', 'checked_in', 'waitlist');
  if reg is null then raise exception 'No estás inscrito en este torneo.'; end if;
  eff := case when t.deck_policy = 'libre' and t.restrictions <> '{}'::jsonb then 'por_ronda' else t.deck_policy end;
  if eff = 'libre' then raise exception 'Este torneo no pide declarar mazo.'; end if;
  if eff = 'fijo' and (p_round <> 0 or t.status <> 'registration') then raise exception 'El mazo fijo se declara al inscribirte.'; end if;
  if eff = 'por_ronda' and p_round <= t.current_round and t.status = 'running' then
    raise exception 'La ronda % ya está emparejada; declara para la siguiente.', p_round;
  end if;
  if not public._archetype_allowed(t.restrictions, p_archetype) then
    raise exception 'Ese mazo no está en la lista de mazos permitidos del torneo.';
  end if;
  if p_screenshot !~ ('^' || p_tournament || '/' || uid || '/') then raise exception 'Sube la captura de tu mazo.'; end if;
  insert into public.deck_declarations (tournament_id, registration_id, round, archetype, screenshot)
  values (p_tournament, reg, greatest(p_round, 0), trim(p_archetype), p_screenshot)
  on conflict (registration_id, round) do update set archetype = excluded.archetype, screenshot = excluded.screenshot,
    status = 'unreviewed', reviewed_by = null, reviewed_at = null, created_at = now();
end $$;

-- ───────── Campos del torneo ─────────

alter table public.tournaments add column if not exists prize_hours int not null default 48 check (prize_hours between 1 and 336);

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
  if p ? 'notes' then t.notes := nullif(trim(p->>'notes'), ''); end if;
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  return t;
end $$;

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
  if t.format in ('swiss_topcut', 'swiss') and t.swiss_rounds < 1 then raise exception 'Elige cuántas rondas suizas.'; end if;
  if t.format = 'swiss_topcut' and t.top_cut < 2 then raise exception 'Elige el tamaño del top cut.'; end if;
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
  -- Nombres y textos públicos.
  perform public._require_clean(t.name, 'torneo', 'El nombre del torneo');
  perform public._require_clean(t.club, 'club', 'El nombre del club');
  perform public._require_clean(t.prizes, 'texto', 'La entrega de premios');
  perform public._require_clean(t.notes, 'texto', 'Las notas');
end $$;

create or replace function public.update_tournament(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tournaments;
begin
  perform public._require_staff(p_id);
  select * into t from public.tournaments where id = p_id for update;
  if t.status not in ('draft', 'pending_approval', 'registration') then raise exception 'El torneo ya empezó; ya no se puede editar.'; end if;
  if t.status = 'registration' and (p ? 'format' or p ? 'category' or p ? 'deck_policy' or p ? 'restrictions') then
    raise exception 'Con la inscripción abierta ya no se cambian formato, categoría ni reglas de mazo.';
  end if;
  t := public._apply_tournament_fields(t, p);
  perform public._check_tournament(t);
  update public.tournaments x set
    name = t.name, club = t.club, category = t.category, format = t.format, swiss_rounds = t.swiss_rounds,
    top_cut = t.top_cut, swiss_best_of = t.swiss_best_of, top_best_of = t.top_best_of, pace = t.pace,
    deck_policy = t.deck_policy, restrictions = t.restrictions, capacity = t.capacity, starts_at = t.starts_at,
    checkin_minutes = t.checkin_minutes, round_minutes = t.round_minutes, confirm_minutes = t.confirm_minutes,
    min_rank = t.min_rank, prizes = t.prizes, notes = t.notes,
    prize_list = t.prize_list, prize_hours = t.prize_hours, invite_only = t.invite_only
  where x.id = p_id;
  perform public._audit(p_id, 'Editó el torneo', p);
end $$;

-- ───────── Entregas de premios ─────────

create table if not exists public.prize_awards (
  id bigint generated always as identity (start with 1000) primary key,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  prize_idx int not null,
  registration_id uuid not null references public.registrations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  placement int not null,
  kind text not null,
  detail text not null,
  choice_mode text not null default 'none' check (choice_mode in ('none', 'lista', 'libre')),
  options text[] not null default '{}',
  choice text check (char_length(choice) <= 60),
  chosen_at timestamptz,
  chosen_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz,
  delivered_at timestamptz,
  received_at timestamptz,
  problem_at timestamptz,
  overdue_at timestamptz,
  case_id bigint references public.cases (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tournament_id, prize_idx, registration_id)
);
create index if not exists prize_awards_user on public.prize_awards (user_id);
alter table public.prize_awards enable row level security;
drop policy if exists premios_ver on public.prize_awards;
create policy premios_ver on public.prize_awards for select
  using (user_id = (select auth.uid()) or public.is_staff(tournament_id));
grant select on public.prize_awards to authenticated;

alter table public.cases drop constraint if exists cases_kind_check;
alter table public.cases add constraint cases_kind_check
  check (kind in ('marcador', 'ausente', 'desconexion', 'conducta', 'juez', 'plazo', 'premio'));

/** Crea una entrega por cada ganador de cada premio. Se llama al terminar el torneo. */
create or replace function public._create_prize_awards(p_tournament uuid, p_notify boolean default true)
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; x jsonb; idx int; n int := 0; k int; w record;
begin
  select * into t from public.tournaments where id = p_tournament;
  for x, idx in select e, i::int - 1 from jsonb_array_elements(t.prize_list) with ordinality as a(e, i) loop
    if x->>'place' = 'mencion' then continue; end if;
    insert into public.prize_awards (tournament_id, prize_idx, registration_id, user_id, placement, kind, detail, choice_mode, options)
    select t.id, idx, r.registration_id, r.user_id, r.placement, x->>'kind', trim(x->>'detail'),
           coalesce(x->>'choice', 'none'),
           case when x->>'choice' = 'lista' then array(select trim(o) from jsonb_array_elements_text(x->'options') o) else '{}'::text[] end
    from public.results r
    where r.tournament_id = t.id and case x->>'place'
      when '1' then r.placement = 1 when '2' then r.placement = 2 when '3' then r.placement = 3
      when 'top4' then r.placement <= 4 when 'top8' then r.placement <= 8 when 'todos' then true else false end
    on conflict (tournament_id, prize_idx, registration_id) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  if p_notify and n > 0 then
    for w in select distinct on (user_id) user_id, choice_mode from public.prize_awards
             where tournament_id = t.id and user_id is not null order by user_id, (choice_mode <> 'none') desc loop
      perform public._notify(w.user_id, 'premio', 'Ganaste premio en ' || t.name,
        case when w.choice_mode <> 'none' then 'Tienes 24 horas para elegir tu premio. Después lo elige el organizador.'
             else 'El organizador te lo entrega en las próximas ' || t.prize_hours || ' horas. Aquí ves cómo va.' end,
        '/premios');
    end loop;
    perform public._notify_staff(t.id, 'Premios por entregar en ' || t.name,
      n || case when n = 1 then ' premio' else ' premios' end || ' por entregar en ' || t.prize_hours || ' horas. Ahí tienes el nombre en Pocket y el ID de amigo de cada ganador.',
      '/staff/torneo/' || t.id || '/premios');
  end if;
  return n;
end $$;
revoke execute on function public._create_prize_awards(uuid, boolean) from public, anon, authenticated;

create or replace function public._prizes_on_finish()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public._create_prize_awards(new.id);
  exception when others then
    raise warning 'premios al terminar falló: %', sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public._prizes_on_finish() from public, anon, authenticated;
drop trigger if exists prizes_on_finish on public.tournaments;
create trigger prizes_on_finish after update of status on public.tournaments
  for each row when (new.status = 'finished' and old.status is distinct from 'finished')
  execute function public._prizes_on_finish();

create or replace function public._award_label(a public.prize_awards)
returns text language sql immutable set search_path = '' as $$
  select a.detail || coalesce(': ' || a.choice, '')
$$;

/** El ganador elige su premio. Después de 24 h (o si es invitado sin cuenta) puede elegir el staff. */
create or replace function public.choose_prize(p_award bigint, p_choice text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); a public.prize_awards; t public.tournaments; c text := btrim(coalesce(p_choice, '')); who text;
begin
  select * into a from public.prize_awards where id = p_award for update;
  if not found then raise exception 'Ese premio no existe.'; end if;
  if a.user_id is distinct from uid then
    perform public._require_staff(a.tournament_id);
    if a.user_id is not null and now() < a.created_at + interval '24 hours' then
      raise exception 'El ganador tiene 24 horas para elegir; después puedes elegir tú.';
    end if;
  end if;
  if a.choice_mode = 'none' then raise exception 'Este premio no se elige.'; end if;
  if a.chosen_at is not null then raise exception 'Ya se eligió: %.', a.choice; end if;
  if a.choice_mode = 'lista' and not (c = any (a.options)) then raise exception 'Elige una de las opciones.'; end if;
  if a.choice_mode = 'libre' then
    if length(c) not between 2 and 60 then raise exception 'Escribe el nombre de la carta (de 2 a 60 caracteres).'; end if;
    perform public._require_clean(c, 'texto', 'Tu elección');
  end if;
  update public.prize_awards set choice = c, chosen_at = now(), chosen_by = uid where id = a.id;
  select * into t from public.tournaments where id = a.tournament_id;
  if a.user_id = uid then
    select username into who from public.profiles where id = uid;
    perform public._notify_staff(t.id, 'Premio elegido en ' || t.name, who || ' eligió ' || a.detail || ': ' || c || '.',
      '/staff/torneo/' || t.id || '/premios', uid);
  elsif a.user_id is not null then
    perform public._notify(a.user_id, 'premio', 'Se eligió tu premio de ' || t.name,
      'Pasaron 24 horas sin elección, así que el organizador eligió: ' || c || '.', '/premios');
  end if;
end $$;

/** El staff pone o cambia las opciones de un premio que todavía no se elige. */
create or replace function public.set_prize_options(p_award bigint, p_options text[])
returns void language plpgsql security definer set search_path = '' as $$
declare a public.prize_awards; t public.tournaments; o text; opts text[];
begin
  select * into a from public.prize_awards where id = p_award for update;
  if not found then raise exception 'Ese premio no existe.'; end if;
  perform public._require_staff(a.tournament_id);
  if a.chosen_at is not null then raise exception 'El premio ya se eligió.'; end if;
  if a.delivered_at is not null then raise exception 'El premio ya se entregó.'; end if;
  opts := array(select btrim(x) from unnest(coalesce(p_options, '{}')) x where btrim(x) <> '');
  if cardinality(opts) not between 2 and 12 then raise exception 'Pon de 2 a 12 opciones.'; end if;
  foreach o in array opts loop
    if length(o) > 60 then raise exception 'Cada opción puede tener hasta 60 caracteres.'; end if;
    perform public._require_clean(o, 'texto', 'Una opción de premio');
  end loop;
  update public.prize_awards set choice_mode = 'lista', options = opts, created_at = case when a.choice_mode = 'none' then now() else a.created_at end
  where id = a.id;
  select * into t from public.tournaments where id = a.tournament_id;
  if a.user_id is not null then
    perform public._notify(a.user_id, 'premio', 'Elige tu premio de ' || t.name,
      'Ya están las opciones de ' || a.detail || '. Tienes 24 horas para elegir.', '/premios');
  end if;
end $$;

/** Avance de la entrega por el staff: 'enviado' (solicitud de amistad en Pocket) o 'entregado'. */
create or replace function public.prize_step(p_award bigint, p_step text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); a public.prize_awards; t public.tournaments; pocket text;
begin
  select * into a from public.prize_awards where id = p_award for update;
  if not found then raise exception 'Ese premio no existe.'; end if;
  perform public._require_staff(a.tournament_id);
  select * into t from public.tournaments where id = a.tournament_id;
  if a.delivered_at is not null then raise exception 'Ya está marcado como entregado.'; end if;
  if p_step = 'enviado' then
    update public.prize_awards set sent_at = now() where id = a.id;
    select pocket_name into pocket from public.profile_private where user_id = uid;
    if a.user_id is not null then
      perform public._notify(a.user_id, 'premio', 'Acepta la solicitud de amistad en Pocket',
        'El organizador de ' || t.name || ' te envió solicitud desde la cuenta ' || coalesce(pocket, 'del organizador')
        || ' para entregarte ' || public._award_label(a) || '.', '/premios');
    end if;
  elsif p_step = 'entregado' then
    if a.choice_mode <> 'none' and a.chosen_at is null then raise exception 'Primero hay que elegir el premio.'; end if;
    update public.prize_awards set delivered_at = now(), sent_at = coalesce(sent_at, now()) where id = a.id;
    if a.user_id is not null then
      perform public._notify(a.user_id, 'premio', '¿Recibiste tu premio de ' || t.name || '?',
        'El organizador marcó como entregado ' || public._award_label(a) || '. Confírmalo o avisa si no te llegó.', '/premios');
    end if;
  else
    raise exception 'Paso no válido.';
  end if;
  perform public._audit(t.id, 'Premio ' || p_step, jsonb_build_object('premio', a.id));
end $$;

/** El ganador confirma que recibió, o avisa que no le llegó (abre un caso con el juez). */
create or replace function public.confirm_prize(p_award bigint, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); a public.prize_awards; t public.tournaments; cid bigint; who text;
begin
  select * into a from public.prize_awards where id = p_award for update;
  if not found or a.user_id is distinct from uid then raise exception 'Ese premio no es tuyo.'; end if;
  if a.received_at is not null then raise exception 'Ya confirmaste que lo recibiste.'; end if;
  select * into t from public.tournaments where id = a.tournament_id;
  if p_ok then
    if a.delivered_at is null then raise exception 'El organizador todavía no lo marca como entregado.'; end if;
    update public.prize_awards set received_at = now() where id = a.id;
    return;
  end if;
  if a.delivered_at is null and a.overdue_at is null then
    raise exception 'Todavía corre el plazo de entrega. Si no llega a tiempo, aquí mismo podrás avisar.';
  end if;
  if a.case_id is not null then raise exception 'Ya avisaste; el juez lo está revisando.'; end if;
  insert into public.cases (tournament_id, kind, opened_by) values (t.id, 'premio', uid) returning id into cid;
  update public.prize_awards set problem_at = now(), case_id = cid where id = a.id;
  select username into who from public.profiles where id = uid;
  perform public._notify_staff(t.id, 'Premio no recibido en ' || t.name,
    who || ' dice que no le llegó ' || public._award_label(a) || '. Caso #' || cid || '.',
    '/staff/torneo/' || t.id || '/casos/' || cid, uid);
end $$;

/** Staff: entregas con los datos para entregar (nombre en Pocket e ID de amigo). */
create or replace function public.staff_prize_awards(p_tournament uuid)
returns table (id bigint, placement int, kind text, detail text, choice_mode text, options text[], choice text,
               chosen_at timestamptz, chosen_by_winner boolean, sent_at timestamptz, delivered_at timestamptz,
               received_at timestamptz, problem_at timestamptz, overdue_at timestamptz, case_id bigint, created_at timestamptz,
               username text, pocket_name text, friend_id text, is_guest boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_staff(p_tournament);
  return query
    select a.id, a.placement, a.kind, a.detail, a.choice_mode, a.options, a.choice, a.chosen_at,
           a.chosen_by is not distinct from a.user_id, a.sent_at, a.delivered_at, a.received_at, a.problem_at, a.overdue_at,
           a.case_id, a.created_at, coalesce(p.username::text, g.guest_name), x.pocket_name, x.friend_id, a.user_id is null
    from public.prize_awards a
    join public.registrations g on g.id = a.registration_id
    left join public.profiles p on p.id = a.user_id
    left join public.profile_private x on x.user_id = a.user_id
    where a.tournament_id = p_tournament
    order by a.placement, a.prize_idx;
end $$;

revoke execute on function public.choose_prize(bigint, text) from public, anon;
revoke execute on function public.set_prize_options(bigint, text[]) from public, anon;
revoke execute on function public.prize_step(bigint, text) from public, anon;
revoke execute on function public.confirm_prize(bigint, boolean) from public, anon;
revoke execute on function public.staff_prize_awards(uuid) from public, anon;
grant execute on function public.choose_prize(bigint, text), public.set_prize_options(bigint, text[]), public.prize_step(bigint, text),
  public.confirm_prize(bigint, boolean), public.staff_prize_awards(uuid) to authenticated;

/** Plazo vencido sin entrega: avisa al staff y al ganador, una vez. */
create or replace function public._prize_overdue(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare a record; n int := 0;
begin
  for a in
    update public.prize_awards pa set overdue_at = p_now
    from public.tournaments t
    where t.id = pa.tournament_id and pa.delivered_at is null and pa.overdue_at is null
      and pa.created_at + make_interval(hours => t.prize_hours) <= p_now
    returning pa.*, t.name as tname
  loop
    perform public._notify_staff(a.tournament_id, 'Venció el plazo de un premio en ' || a.tname,
      'No se ha marcado como entregado: ' || a.detail || coalesce(': ' || a.choice, '') || '.', '/staff/torneo/' || a.tournament_id || '/premios');
    if a.user_id is not null then
      perform public._notify(a.user_id, 'premio', 'Venció el plazo de tu premio de ' || a.tname,
        'Si no te llegó, avísalo desde Mis premios y lo revisa el juez.', '/premios');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public._prize_overdue(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-premios', '*/10 * * * *', 'select public._prize_overdue()');
  end if;
end $$;
