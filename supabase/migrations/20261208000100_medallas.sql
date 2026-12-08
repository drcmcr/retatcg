-- Sistema de medallas (diciembre 2026): cada torneo da su medalla. La base dice la categoría, la gema el torneo
-- y el acabado el lugar. Reglas en packages/torneo/src/medallas.ts; aquí se aplican las mismas.
-- Las medallas de logros (Geoda, Savia...) dejan de entregarse: lo ganado queda en player_seasons y titles como historial.

alter table public.tournaments add column if not exists medal jsonb;
alter table public.tournaments add column if not exists req_medals int check (req_medals is null or req_medals between 1 and 10);
alter table public.tournaments add column if not exists req_medals_category text not null default 'comunitario'
  check (req_medals_category in ('casual', 'comunitario', 'clasificatorio', 'mayor'));

create table if not exists public.medals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('torneo', 'temporada', 'reclutador')),
  tournament_id uuid references public.tournaments (id) on delete set null,
  season_id int references public.seasons (id),
  badge text,
  tier text not null check (tier in ('campeon', 'top', 'participante')),
  name text not null,
  subtitle text,
  placement int,
  edition int,
  total int,
  spec jsonb not null,
  earned_at timestamptz not null default now(),
  seen_at timestamptz
);
create unique index if not exists medals_torneo_uq on public.medals (user_id, tournament_id) where kind = 'torneo';
create unique index if not exists medals_temporada_uq on public.medals (user_id, season_id) where kind = 'temporada';
create unique index if not exists medals_reclutador_uq on public.medals (user_id, badge) where kind = 'reclutador';
create index if not exists medals_user_idx on public.medals (user_id, earned_at desc);
alter table public.medals enable row level security;
drop policy if exists "medallas públicas" on public.medals;
create policy "medallas públicas" on public.medals for select using (true);
grant select on public.medals to anon, authenticated;

-- Vitrina (hasta 3 medallas) y título armado con una medalla.
alter table public.profiles add column if not exists showcase uuid[] not null default '{}';
alter table public.profiles add column if not exists title_medal_id uuid references public.medals (id) on delete set null;

-- ── Validación de la medalla del torneo ──
create or replace function public._check_medal(t public.tournaments)
returns void language plpgsql stable set search_path = '' as $$
declare m jsonb := t.medal; special boolean := t.event_badge is not null; base text; start text;
begin
  if t.req_medals is not null and t.req_medals not between 1 and 10 then raise exception 'Pide de 1 a 10 medallas Top.'; end if;
  if m is null then return; end if;
  if jsonb_typeof(m) <> 'object' then raise exception 'La medalla del torneo no es válida.'; end if;
  if coalesce(m->>'gradient', '') not in ('lc', 'cv', 'iso') then raise exception 'Elige el degradado de campeón.'; end if;
  if special then
    if jsonb_typeof(m->'ribbon') <> 'array' or jsonb_array_length(m->'ribbon') <> 2
       or (m->'ribbon'->>0) not in ('lima', 'cian', 'violeta', 'blanco') or (m->'ribbon'->>1) not in ('lima', 'cian', 'violeta', 'blanco')
       or (m->'ribbon'->>0) = (m->'ribbon'->>1) then
      raise exception 'Elige dos colores distintos para el listón.';
    end if;
    return;
  end if;
  if coalesce(m->>'gem', '') not in ('circulo', 'triangulo', 'rombo', 'hexagono', 'cuadrado') then raise exception 'Elige la forma de la gema.'; end if;
  if coalesce(m->>'color', '') not in ('lima', 'cian', 'violeta', 'blanco') then raise exception 'Elige el color de la gema.'; end if;
  base := case t.category when 'casual' then 'cuadrado' when 'comunitario' then 'rombo' when 'clasificatorio' then 'hexagono' else 'estrella4' end;
  if m->>'gem' = base then raise exception 'La gema no puede tener la misma forma que la base de la medalla.'; end if;
  start := case m->>'gradient' when 'cv' then 'cian' else 'lima' end;
  if m->>'color' = start then raise exception 'La gema no puede ser del color con el que empieza el degradado de campeón.'; end if;
  if exists (select 1 from public.tournaments o where o.id <> t.id and o.status <> 'cancelled' and o.event_badge is null
             and o.season_id is not distinct from coalesce(t.season_id, public._current_season()) and o.category = t.category
             and o.medal->>'gem' = m->>'gem' and o.medal->>'color' = m->>'color') then
    raise exception 'Esa gema ya la usa otro torneo de esta categoría en la temporada. Elige otra forma o color.';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public._apply_tournament_fields(t tournaments, p jsonb)
 RETURNS tournaments
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
      then jsonb_build_object('name', trim(p->'event_badge'->>'name'), 'subtitle', nullif(trim(coalesce(p->'event_badge'->>'subtitle', '')), ''), 'design', nullif(p->'event_badge'->>'design', ''),
        'premium_top', coalesce(nullif(p->'event_badge'->>'premium_top', '')::int, 4))
      else null end;
  end if;
  -- Medalla del torneo (gema, color, degradado de campeón y, en especiales, listón) y requisito de medallas.
  if p ? 'medal' then
    t.medal := case when jsonb_typeof(p->'medal') = 'object' then jsonb_strip_nulls(jsonb_build_object(
      'gem', p->'medal'->>'gem', 'color', p->'medal'->>'color', 'gradient', p->'medal'->>'gradient',
      'ribbon', case when jsonb_typeof(p->'medal'->'ribbon') = 'array' then p->'medal'->'ribbon' end)) else null end;
  end if;
  if p ? 'req_medals' then t.req_medals := nullif(nullif(p->>'req_medals', '')::int, 0); end if;
  if p ? 'req_medals_category' then t.req_medals_category := coalesce(nullif(p->>'req_medals_category', ''), 'comunitario'); end if;
  t.req_medals_category := coalesce(t.req_medals_category, 'comunitario');
  -- Ajustar rondas y top cut a los inscritos al empezar (motor: adjustForPlayers).
  if p ? 'auto_rounds' then t.auto_rounds := coalesce((p->>'auto_rounds')::boolean, false); end if;
  t.auto_rounds := coalesce(t.auto_rounds, false);
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  -- En grupos, las rondas de la fase salen de cuántos llegan: se fijan al empezar.
  if t.format = 'groups' then t.top_cut := 0; t.swiss_rounds := 0; end if;
  t.pace := public._complete_sessions(t.pace, public._planned_rounds(t));
  return t;
end $function$;

CREATE OR REPLACE FUNCTION public._check_tournament(t tournaments)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
    if coalesce((t.event_badge->>'premium_top')::int, 4) not between 1 and 16 then raise exception 'El top de una medalla especial va del 1.º al 16.º lugar como máximo.'; end if;
  end if;
  -- Medalla del torneo y requisito de medallas: misma regla que packages/torneo (validateMedalConfig).
  perform public._check_medal(t);
  -- Nombres y textos públicos.
  perform public._require_clean(t.name, 'torneo', 'El nombre del torneo');
  perform public._require_clean(t.club, 'club', 'El nombre del club');
  perform public._require_clean(t.prizes, 'texto', 'La entrega de premios');
  perform public._require_clean(t.notes, 'texto', 'Las notas');
end $function$;

CREATE OR REPLACE FUNCTION public.update_tournament(p_id uuid, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.tournaments; old public.tournaments; r record;
begin
  perform public._require_staff(p_id);
  select * into t from public.tournaments where id = p_id for update;
  if t.status not in ('draft', 'pending_approval', 'registration') then raise exception 'El torneo ya empezó; ya no se puede editar.'; end if;
  -- Con la inscripción abierta se bloquea lo que cambia el plan del jugador (tipo, partidas, categoría, mazos);
  -- rondas, top cut y grupos sí se ajustan a cuántos llegan, y se avisa a los inscritos.
  if t.status = 'registration' and (p ? 'format' or p ? 'category' or p ? 'swiss_best_of' or p ? 'top_best_of') then
    raise exception 'Con la inscripción abierta ya no se cambian tipo de torneo, partidas ni categoría.';
  end if;
  -- Las reglas de mazo se pueden ajustar con la inscripción abierta mientras nadie haya registrado mazo.
  if t.status = 'registration' and (p ? 'deck_policy' or p ? 'restrictions')
     and ((p ? 'deck_policy' and p->>'deck_policy' is distinct from t.deck_policy) or (p ? 'restrictions' and coalesce(p->'restrictions', '{}'::jsonb) <> t.restrictions))
     and exists (select 1 from public.deck_declarations d where d.tournament_id = t.id) then
    raise exception 'Ya hay mazos registrados: las reglas de mazo ya no se pueden cambiar.';
  end if;
  old := t;
  t := public._apply_tournament_fields(t, p);
  perform public._check_tournament(t);
  update public.tournaments x set
    name = t.name, club = t.club, category = t.category, format = t.format, swiss_rounds = t.swiss_rounds,
    top_cut = t.top_cut, swiss_best_of = t.swiss_best_of, top_best_of = t.top_best_of, pace = t.pace,
    deck_policy = t.deck_policy, restrictions = t.restrictions, capacity = t.capacity, starts_at = t.starts_at,
    checkin_minutes = t.checkin_minutes, round_minutes = t.round_minutes, confirm_minutes = t.confirm_minutes,
    min_rank = t.min_rank, prizes = t.prizes, notes = t.notes,
    prize_list = t.prize_list, prize_hours = t.prize_hours, invite_only = t.invite_only,
    auto_advance = t.auto_advance, noshow_minutes = t.noshow_minutes,
    group_count = t.group_count, group_advance = t.group_advance,
    priority_hours = t.priority_hours, event_badge = t.event_badge, auto_rounds = t.auto_rounds,
    medal = t.medal, req_medals = t.req_medals, req_medals_category = t.req_medals_category
  where x.id = p_id;
  if old.status = 'registration' and (old.swiss_rounds <> t.swiss_rounds or old.top_cut <> t.top_cut
                                      or old.group_count <> t.group_count or old.group_advance <> t.group_advance) then
    for r in select user_id from public.registrations where tournament_id = p_id and status in ('registered', 'checked_in', 'waitlist') and user_id is not null loop
      perform public._notify(r.user_id, 'torneo', 'Cambió el formato de ' || t.name,
        'Ahora: ' || case when t.format = 'single_elim' then 'eliminación directa'
                          when t.format = 'groups' then t.group_count || ' grupos, pasan ' || t.group_advance || ' de cada uno a play offs'
                          else t.swiss_rounds || ' rondas suizas' end
        || case when t.format = 'swiss_topcut' then ' y top ' || t.top_cut else '' end || '. Revisa las reglas del torneo.',
        '/torneo/' || t.code);
    end loop;
  end if;
  -- Si cambió el calendario (ritmo o plazo) con gente inscrita, se les avisa.
  if old.status = 'registration' and old.pace is distinct from t.pace then
    for r in select user_id from public.registrations where tournament_id = p_id and status in ('registered', 'checked_in', 'waitlist') and user_id is not null loop
      perform public._notify(r.user_id, 'torneo', 'Cambió el calendario de ' || t.name,
        case when t.pace->>'kind' = 'ventana' and coalesce((t.pace->>'fixed')::boolean, false)
             then 'Ahora cada ronda sale a las ' || to_char(t.starts_at at time zone 'America/Mexico_City', 'HH24:MI') || ' y cierra a esa hora del día siguiente.'
             else 'Revisa las reglas del torneo.' end,
        '/torneo/' || t.code);
    end loop;
  end if;
  -- Si cambiaron las reglas de mazo con gente inscrita, se les avisa.
  if old.status = 'registration' and (old.deck_policy is distinct from t.deck_policy or old.restrictions is distinct from t.restrictions) then
    for r in select user_id from public.registrations where tournament_id = p_id and status in ('registered', 'checked_in', 'waitlist') and user_id is not null loop
      perform public._notify(r.user_id, 'torneo', 'Cambiaron las reglas de mazo de ' || t.name, 'Revisa las reglas del torneo antes de jugar.', '/torneo/' || t.code);
    end loop;
  end if;
  perform public._audit(p_id, 'Editó el torneo', p);
end $function$;

-- ── Requisitos de entrada: rango mínimo o medallas Top (basta uno) ──
create or replace function public._top_medals(p_uid uuid, p_season int, p_min_category text)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.medals m join public.tournaments t on t.id = m.tournament_id
  where m.user_id = p_uid and m.kind = 'torneo' and m.tier in ('campeon', 'top') and t.season_id is not distinct from p_season
    and array_position(array['casual', 'comunitario', 'clasificatorio', 'mayor'], t.category)
        >= array_position(array['casual', 'comunitario', 'clasificatorio', 'mayor'], p_min_category)
$$;

create or replace function public._meets_requirement(p_uid uuid, t public.tournaments)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare by_rank boolean; by_medals boolean;
begin
  by_rank := case when coalesce(t.min_rank, 0) > 0 then public._rank_index(public._user_pr(p_uid)) >= t.min_rank end;
  by_medals := case when coalesce(t.req_medals, 0) > 0 then public._top_medals(p_uid, t.season_id, t.req_medals_category) >= t.req_medals end;
  if by_rank is null and by_medals is null then return true; end if;
  return coalesce(by_rank, false) or coalesce(by_medals, false);
end $$;

create or replace function public._requirement_text(t public.tournaments)
returns text language sql immutable set search_path = '' as $$
  select concat_ws(' o ',
    case when coalesce(t.min_rank, 0) > 0 then 'rango ' || (array['Explorador', 'Rastreador', 'Trampero', 'Cazador', 'Cazador Experto', 'Maestro Cazador'])[t.min_rank + 1] || ' o superior' end,
    case when coalesce(t.req_medals, 0) > 0 then t.req_medals || ' ' || case when t.req_medals = 1 then 'medalla Top' else 'medallas Top' end
      || ' de ' || case t.req_medals_category when 'casual' then 'cualquier torneo' when 'comunitario' then 'torneos comunitarios o superiores'
         when 'clasificatorio' then 'torneos clasificatorios o mayores' else 'torneos mayores' end || ' en la temporada' end)
$$;

CREATE OR REPLACE FUNCTION public._check_can_register(p_uid uuid, t tournaments)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare until timestamptz;
begin
  if t.status <> 'registration' then raise exception 'La inscripción no está abierta.'; end if;
  if t.starts_at <= now() and t.pace->>'kind' = 'en_vivo' then raise exception 'El torneo ya empezó.'; end if;
  if exists (select 1 from public.sanctions where user_id = p_uid and suspended_until > now()) then
    raise exception 'Tu cuenta está suspendida para torneos hasta el %.',
      to_char((select max(suspended_until) from public.sanctions where user_id = p_uid), 'DD/MM');
  end if;
  -- Requisitos de entrada: rango mínimo o medallas Top; basta cumplir uno (motor: meetsRequirement).
  if not public._meets_requirement(p_uid, t) then
    raise exception 'Este torneo pide %.', public._requirement_text(t);
  end if;
  if (select friend_id from public.profile_private where user_id = p_uid) is null then
    raise exception 'Agrega tu ID de amigo antes de inscribirte.';
  end if;
  -- Inscripción prioritaria: las primeras horas solo para quien tiene 2 o más amigos activos (o el staff).
  until := t.registration_opened_at + make_interval(hours => t.priority_hours);
  if t.priority_hours > 0 and not t.invite_only and t.registration_opened_at is not null and now() < until
     and public._active_referrals(p_uid) < 2 and not public.is_staff(t.id, p_uid) then
    raise exception 'Por ahora la inscripción es prioritaria para quien invitó a 2 amigos que ya jugaron. Abre para todos el % a las % (hora del centro).',
      to_char(until at time zone 'America/Mexico_City', 'DD/MM'), to_char(until at time zone 'America/Mexico_City', 'HH24:MI');
  end if;
end $function$;

-- Lo que cada quien lleva hacia el requisito de un torneo (para "Próxima meta" en el perfil).
create or replace function public.my_requirement_progress(p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public._me(); t public.tournaments;
begin
  select * into t from public.tournaments where id = p_tournament;
  if not found then return null; end if;
  return jsonb_build_object('rank', public._rank_index(public._user_pr(uid)), 'pr', public._user_pr(uid),
    'top_medals', public._top_medals(uid, t.season_id, t.req_medals_category), 'meets', public._meets_requirement(uid, t),
    'text', public._requirement_text(t));
end $$;
grant execute on function public.my_requirement_progress(uuid) to authenticated;

-- ── Las insignias exclusivas pasan a ser medallas especiales: el servidor las entrega al cerrar ──
create or replace function public._event_badges_for_tournament(p_tournament uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Sustituida por las medallas de torneo (core: finalizeInTx). Se deja para no romper el disparador.
  return;
end $$;

-- Medallas de Reclutador: cada insignia de invitar amigos es también una medalla especial.
create or replace function public._recruiter_medal_spec(p_badge text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('kind', 'reclutador', 'category', null, 'special', true, 'base', 'estrelladoble', 'gems', 'una',
    'gem', 'hexagono', 'color', 'lima', 'gradient', 'cv', 'ribbon', jsonb_build_array('lima', 'blanco'),
    'tier', case p_badge when 'reclutador5' then 'campeon' when 'reclutador3' then 'top' else 'participante' end, 'top', 0)
$$;
create or replace function public._badge_to_medal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.badge in ('reclutador1', 'reclutador3', 'reclutador5') then
    insert into public.medals (user_id, kind, badge, tier, name, subtitle, spec, earned_at, seen_at)
    values (new.user_id, 'reclutador', new.badge, public._recruiter_medal_spec(new.badge)->>'tier',
      case new.badge when 'reclutador5' then 'Reclutador III' when 'reclutador3' then 'Reclutador II' else 'Reclutador I' end,
      case new.badge when 'reclutador5' then '5 amigos terminaron su primer torneo' when 'reclutador3' then '3 amigos terminaron su primer torneo' else '1 amigo terminó su primer torneo' end,
      public._recruiter_medal_spec(new.badge), new.earned_at, new.seen_at)
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists badge_to_medal on public.badges;
create trigger badge_to_medal after insert on public.badges for each row execute function public._badge_to_medal();
insert into public.medals (user_id, kind, badge, tier, name, subtitle, spec, earned_at, seen_at)
select b.user_id, 'reclutador', b.badge, public._recruiter_medal_spec(b.badge)->>'tier',
  case b.badge when 'reclutador5' then 'Reclutador III' when 'reclutador3' then 'Reclutador II' else 'Reclutador I' end,
  case b.badge when 'reclutador5' then '5 amigos terminaron su primer torneo' when 'reclutador3' then '3 amigos terminaron su primer torneo' else '1 amigo terminó su primer torneo' end,
  public._recruiter_medal_spec(b.badge), b.earned_at, b.seen_at
from public.badges b where b.badge in ('reclutador1', 'reclutador3', 'reclutador5')
on conflict do nothing;

-- Insignias exclusivas ya entregadas (Fundador) → medallas especiales con su mismo número de edición.
insert into public.medals (user_id, kind, tournament_id, season_id, tier, name, subtitle, placement, edition, total, spec, earned_at, seen_at)
select e.user_id, 'torneo', e.tournament_id, t.season_id,
  case when e.edition = 1 then 'campeon' when e.tier = 'premium' then 'top' else 'participante' end,
  e.name, e.subtitle, x.placement, e.edition, e.total,
  jsonb_build_object('kind', 'torneo', 'category', t.category, 'special', true, 'base', 'estrelladoble', 'gems', 'constelacion',
    'gem', 'circulo', 'color', 'blanco', 'gradient', 'iso',
    'ribbon', case when e.design = 'fundador' then jsonb_build_array('violeta', 'blanco') else jsonb_build_array('lima', 'cian') end,
    'tier', case when e.edition = 1 then 'campeon' when e.tier = 'premium' then 'top' else 'participante' end,
    'top', coalesce((t.event_badge->>'premium_top')::int, 4), 'holoTop', true),
  e.earned_at, e.seen_at
from public.event_badges e join public.tournaments t on t.id = e.tournament_id
left join public.registrations g on g.tournament_id = e.tournament_id and g.user_id = e.user_id
left join public.results x on x.registration_id = g.id
on conflict do nothing;

-- ── Recompensas sin ver: ahora con las medallas ──
create or replace function public.my_unseen_rewards()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public._me(); res jsonb; md jsonb;
begin
  select jsonb_build_object(
      'tournament_id', t.id, 'name', t.name, 'code', t.code, 'placement', x.placement, 'pr_delta', x.pr_delta,
      'wins', x.wins, 'losses', x.losses, 'draws', x.draws,
      'players', (select count(*) from public.results y where y.tournament_id = t.id),
      'prize', exists (select 1 from public.prize_awards a where a.tournament_id = t.id and a.user_id = uid))
    into res
  from public.results x join public.tournaments t on t.id = x.tournament_id
  where x.user_id = uid and x.seen_at is null and x.created_at > now() - interval '7 days' and t.status = 'finished'
  order by x.created_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'subtitle', subtitle, 'tier', tier,
      'edition', edition, 'total', total, 'placement', placement, 'spec', spec, 'tournament_id', tournament_id) order by earned_at), '[]'::jsonb)
    into md from public.medals where user_id = uid and seen_at is null;
  if res is null and jsonb_array_length(md) = 0 then return null; end if;
  return jsonb_build_object('result', res, 'medals', md);
end $$;

create or replace function public.mark_rewards_seen()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me();
begin
  update public.results set seen_at = now() where user_id = uid and seen_at is null;
  update public.badges set seen_at = now() where user_id = uid and seen_at is null;
  update public.event_badges set seen_at = now() where user_id = uid and seen_at is null;
  update public.medals set seen_at = now() where user_id = uid and seen_at is null;
end $$;

-- ── Vitrina y título ──
create or replace function public.set_showcase(p_medals uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); ids uuid[] := array(select distinct unnest(coalesce(p_medals, '{}')));
begin
  if cardinality(ids) > 3 then raise exception 'La vitrina lleva hasta 3 medallas.'; end if;
  if exists (select 1 from unnest(ids) i where not exists (select 1 from public.medals m where m.id = i and m.user_id = uid)) then
    raise exception 'Solo puedes poner tus propias medallas en la vitrina.';
  end if;
  -- Conserva el orden en que llegaron.
  update public.profiles set showcase = array(select x from unnest(p_medals) with ordinality u(x, n) where x = any(ids) group by x order by min(n)) where id = uid;
end $$;
grant execute on function public.set_showcase(uuid[]) to authenticated;

create or replace function public.set_title_medal(p_medal uuid, p_form text default 'a')
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me();
begin
  if p_medal is not null and not exists (select 1 from public.medals where id = p_medal and user_id = uid and tier in ('campeon', 'top')) then
    raise exception 'Solo las medallas de campeón y top dan título.';
  end if;
  update public.profiles set title_medal_id = p_medal, title_medal = case when p_medal is null then title_medal else null end,
    title_form = case when coalesce(p_form, 'a') in ('a', 'b') then coalesce(p_form, 'a') else 'a' end where id = uid;
end $$;
grant execute on function public.set_title_medal(uuid, text) to authenticated;

-- El título de antes (de las medallas de logros) sigue disponible; elegirlo quita el de medalla.
create or replace function public.set_title(p_medal text, p_form text default 'a')
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me();
begin
  if p_medal is not null and not exists (select 1 from public.titles where user_id = uid and medal = p_medal) then
    raise exception 'Todavía no desbloqueas ese título.';
  end if;
  update public.profiles set title_medal = p_medal, title_medal_id = case when p_medal is null then title_medal_id else null end,
    title_form = coalesce(p_form, 'a') where id = uid;
end $$;

-- ── Cierre de temporada: medalla por el rango más alto (motor: seasonMedalTier) ──
create or replace function public.close_season(p_season int)
returns int language plpgsql security definer set search_path = '' as $$
declare s public.seasons; r record; n int := 0; tier text; k int;
begin
  perform public._require_superadmin();
  select * into s from public.seasons where id = p_season for update;
  if not found then raise exception 'No encontramos esa temporada.'; end if;
  if s.closed_at is not null then raise exception 'Esa temporada ya está cerrada.'; end if;
  if exists (select 1 from public.tournaments where season_id = p_season and status = 'running') then
    raise exception 'Hay torneos en curso en esta temporada: ciérralos antes.';
  end if;
  for r in
    select ps.user_id, ps.highest_rank from public.player_seasons ps
    where ps.season_id = p_season and exists (
      select 1 from public.results x join public.tournaments t on t.id = x.tournament_id where x.user_id = ps.user_id and t.season_id = p_season)
  loop
    tier := case when r.highest_rank >= 5 then 'campeon' when r.highest_rank >= 3 then 'top' else 'participante' end;
    insert into public.medals (user_id, kind, season_id, tier, name, subtitle, spec)
    values (r.user_id, 'temporada', p_season, tier, s.name, 'Rango más alto: ' ||
        (array['Explorador', 'Rastreador', 'Trampero', 'Cazador', 'Cazador Experto', 'Maestro Cazador'])[least(r.highest_rank, 5) + 1],
      jsonb_build_object('kind', 'temporada', 'category', null, 'special', true, 'base', 'estrelladoble', 'gems', 'una',
        'gem', 'circulo', 'color', 'blanco', 'gradient', 'iso', 'ribbon', jsonb_build_array('cian', 'violeta'), 'tier', tier, 'top', 0))
    on conflict do nothing;
    get diagnostics k = row_count;
    if k > 0 then
      n := n + 1;
      perform public._notify(r.user_id, 'insignia', 'Medalla de ' || s.name,
        case tier when 'campeon' then 'Llegaste a lo más alto de la temporada.' when 'top' then 'Cerraste la temporada en la élite.' else 'Gracias por jugar la temporada.' end, '/perfil/medallas');
    end if;
  end loop;
  update public.seasons set closed_at = now() where id = p_season;
  insert into public.audit_log (tournament_id, actor, action, detail) values (null, public._me(), 'Cerró la temporada', jsonb_build_object('temporada', p_season, 'medallas', n));
  return n;
end $$;
grant execute on function public.close_season(int) to authenticated;

-- Copa Pioneros (Reta Uno): especial con listón lima y cian e isotipo de campeón; su top 4 lleva el holográfico anunciado.
update public.tournaments set medal = jsonb_build_object('gradient', 'iso', 'ribbon', jsonb_build_array('lima', 'cian'))
where code = 'RETA-63' and medal is null and event_badge is not null;
