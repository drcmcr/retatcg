-- Ajustes tras la simulación de Interprimates:
-- 1. Con lista cerrada de mazos se declara eligiendo de la lista: sin captura y aprobado al instante.
-- 2. Los avisos de mazo al staff se agrupan en uno por torneo con el conteo de pendientes.
-- 3. Jornadas: las rondas que faltan al final (top cut, play offs) van a la última jornada; se revisa que no falten en medio.
-- 4. Después de la final el torneo se cierra solo, también por jornadas.
-- 7. Nuevo formato: grupos (todos contra todos) y play offs.
-- Las reglas viven en packages/torneo (declaresByPick, completeSessions, autoAdvanceDue con isFinal, groups.ts).

-- ───────── 1. Mazo elegido de la lista ─────────

alter table public.deck_declarations alter column screenshot drop not null;

/** ¿El torneo tiene lista cerrada de mazos? Entonces se declara con un botón (declaresByPick del motor). */
create or replace function public._declares_by_pick(r jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(coalesce(r->'allowedArchetypes', '[]')) = 'array' and jsonb_array_length(coalesce(r->'allowedArchetypes', '[]')) >= 2
$$;

create or replace function public.declare_deck(p_tournament uuid, p_round int, p_archetype text, p_screenshot text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); t public.tournaments; reg uuid; eff text; pick boolean; name text;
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
  pick := public._declares_by_pick(t.restrictions);
  if pick then
    -- Se guarda con el nombre tal cual está en la lista del torneo.
    select x into name from jsonb_array_elements_text(t.restrictions->'allowedArchetypes') x
     where public._norm_archetype(x) = public._norm_archetype(p_archetype) limit 1;
    insert into public.deck_declarations (tournament_id, registration_id, round, archetype, screenshot, status, reviewed_at)
    values (p_tournament, reg, greatest(p_round, 0), name, null, 'approved', now())
    on conflict (registration_id, round) do update set archetype = excluded.archetype, screenshot = null,
      status = 'approved', reviewed_by = null, reviewed_at = now(), note = null, created_at = now();
    return;
  end if;
  if p_screenshot is null or p_screenshot !~ ('^' || p_tournament || '/' || uid || '/') then raise exception 'Sube la captura de tu mazo.'; end if;
  insert into public.deck_declarations (tournament_id, registration_id, round, archetype, screenshot)
  values (p_tournament, reg, greatest(p_round, 0), trim(p_archetype), p_screenshot)
  on conflict (registration_id, round) do update set archetype = excluded.archetype, screenshot = excluded.screenshot,
    status = 'unreviewed', reviewed_by = null, reviewed_at = null, created_at = now();
end $$;

-- ───────── 2. Un solo aviso de mazos por torneo ─────────

create or replace function public._staff_on_deck()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; who text; uid uuid; pending int; s record; v_title text; v_body text; v_link text; last_id bigint;
begin
  -- Elegido de la lista: ya está aprobado, no hay nada que revisar.
  if new.screenshot is null or new.status <> 'unreviewed' then return new; end if;
  begin
    select g.user_id into uid from public.registrations g where g.id = new.registration_id;
    select * into t from public.tournaments where id = new.tournament_id;
    select username into who from public.profiles where id = uid;
    select count(*)::int into pending from public.deck_declarations where tournament_id = t.id and status = 'unreviewed';
    v_title := case when pending <= 1 then 'Mazo por revisar en ' || t.name else pending || ' mazos por revisar en ' || t.name end;
    v_body := 'Último: ' || coalesce(who, 'un jugador') || case when tg_op = 'UPDATE' then ' cambió su mazo a ' else ' subió ' end
              || new.archetype || '.';
    v_link := '/staff/torneo/' || t.id || '/mazos?estado=unreviewed';
    for s in select user_id from public.tournament_staff where tournament_id = t.id and user_id is distinct from uid loop
      -- Si ya tiene un aviso de mazos sin leer, se actualiza (sin volver a mandar push); si no, se crea uno.
      select max(id) into last_id from public.notifications
       where user_id = s.user_id and kind = 'staff' and link = v_link and read_at is null;
      if last_id is not null then
        update public.notifications set title = v_title, body = v_body, created_at = now() where id = last_id;
      else
        perform public._notify(s.user_id, 'staff', v_title, v_body, v_link);
      end if;
    end loop;
  exception when others then
    raise warning 'aviso al staff (mazo) falló: %', sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public._staff_on_deck() from public, anon, authenticated;

create or replace function public.review_deck(p_declaration uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deck_declarations; uid uuid;
begin
  select * into d from public.deck_declarations where id = p_declaration for update;
  perform public._require_staff(d.tournament_id);
  update public.deck_declarations set status = case when p_approve then 'approved' else 'infraction' end,
    reviewed_by = auth.uid(), reviewed_at = now(), note = p_note where id = d.id;
  if not p_approve then
    select user_id into uid from public.registrations where id = d.registration_id;
    perform public._notify(uid, 'mazo', 'Tu mazo no cumple las reglas del torneo', coalesce(p_note, 'Declara un mazo corregido para la siguiente ronda.'),
      '/torneo/' || (select code from public.tournaments where id = d.tournament_id) || '/mazo');
  end if;
  -- Sin mazos pendientes, el aviso agrupado del staff queda leído.
  if not exists (select 1 from public.deck_declarations where tournament_id = d.tournament_id and status = 'unreviewed') then
    update public.notifications set read_at = now()
     where kind = 'staff' and read_at is null and link = '/staff/torneo/' || d.tournament_id || '/mazos?estado=unreviewed';
  end if;
  perform public._audit(d.tournament_id, case when p_approve then 'Aprobó un mazo' else 'Marcó infracción de mazo' end,
    jsonb_build_object('declaracion', d.id, 'nota', p_note));
end $$;

-- ───────── 7. Grupos y play offs (columnas) ─────────

alter table public.tournaments drop constraint if exists tournaments_format_check;
alter table public.tournaments add constraint tournaments_format_check
  check (format in ('swiss_topcut', 'swiss', 'single_elim', 'groups'));
alter table public.tournaments add column if not exists group_count int not null default 4 check (group_count between 2 and 8);
alter table public.tournaments add column if not exists group_advance int not null default 2 check (group_advance between 1 and 4);
alter table public.registrations add column if not exists group_no int check (group_no between 0 and 7);

-- ───────── 3. Jornadas completas ─────────

/** Rondas planeadas (estimadas con el cupo para eliminación y grupos; al empezar se recalculan con los presentes). */
create or replace function public._planned_rounds(t public.tournaments)
returns int language sql immutable set search_path = '' as $$
  select case t.format
    when 'swiss' then t.swiss_rounds
    when 'swiss_topcut' then t.swiss_rounds + ceil(log(2::numeric, greatest(t.top_cut, 1)::numeric))::int
    when 'single_elim' then ceil(log(2::numeric, greatest(t.capacity, 2)::numeric))::int
    when 'groups' then
      (select case when g < 2 then 0 when g % 2 = 0 then g - 1 else g end from (select ceil(t.capacity::numeric / greatest(t.group_count, 1))::int as g) x)
      + ceil(log(2::numeric, greatest(least(t.capacity, t.group_count * t.group_advance), 2)::numeric))::int
    else t.swiss_rounds end
$$;

/** completeSessions del motor: las rondas que faltan al final van a la última jornada. */
create or replace function public._complete_sessions(p_pace jsonb, p_total int)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare n int; mx int; extra jsonb;
begin
  if coalesce(p_pace->>'kind', '') <> 'jornadas' then return p_pace; end if;
  n := jsonb_array_length(coalesce(p_pace->'sessions', '[]'));
  if n = 0 then return p_pace; end if;
  select coalesce(max(v::int), 0) into mx
    from jsonb_array_elements(p_pace->'sessions') s, jsonb_array_elements_text(coalesce(s->'rounds', '[]')) v;
  if mx >= p_total then return p_pace; end if;
  select jsonb_agg(g) into extra from generate_series(mx + 1, p_total) g;
  return jsonb_set(p_pace, array['sessions', (n - 1)::text, 'rounds'], coalesce(p_pace->'sessions'->(n - 1)->'rounds', '[]') || extra);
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
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  -- En grupos, las rondas de la fase salen de cuántos llegan: se fijan al empezar.
  if t.format = 'groups' then t.top_cut := 0; t.swiss_rounds := 0; end if;
  t.pace := public._complete_sessions(t.pace, public._planned_rounds(t));
  return t;
end $$;

create or replace function public._check_sessions(p_pace jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare cnt int; cntd int; mx int; missing int; unordered boolean;
begin
  if coalesce(p_pace->>'kind', '') <> 'jornadas' then return; end if;
  select count(*)::int, count(distinct v::int)::int, coalesce(max(v::int), 0) into cnt, cntd, mx
    from jsonb_array_elements(coalesce(p_pace->'sessions', '[]')) s, jsonb_array_elements_text(coalesce(s->'rounds', '[]')) v;
  if cnt = 0 then raise exception 'Cada jornada necesita al menos una ronda.'; end if;
  if cnt <> cntd then raise exception 'Una ronda está en dos jornadas.'; end if;
  select min(g) into missing from generate_series(1, mx) g
   where not exists (select 1 from jsonb_array_elements(p_pace->'sessions') s where s->'rounds' @> to_jsonb(g));
  if missing is not null then raise exception 'La ronda % no está en ninguna jornada.', missing; end if;
  select bool_or(nxt <= cur) into unordered from (
    select (s->>'startsAt')::timestamptz as cur, lead((s->>'startsAt')::timestamptz) over (order by i) as nxt
    from jsonb_array_elements(p_pace->'sessions') with ordinality a(s, i)) x where nxt is not null;
  if coalesce(unordered, false) then raise exception 'Las jornadas deben ir en orden de fecha.'; end if;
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
declare t public.tournaments; old public.tournaments; r record;
begin
  perform public._require_staff(p_id);
  select * into t from public.tournaments where id = p_id for update;
  if t.status not in ('draft', 'pending_approval', 'registration') then raise exception 'El torneo ya empezó; ya no se puede editar.'; end if;
  -- Con la inscripción abierta se bloquea lo que cambia el plan del jugador (tipo, partidas, categoría, mazos);
  -- rondas, top cut y grupos sí se ajustan a cuántos llegan, y se avisa a los inscritos.
  if t.status = 'registration' and (p ? 'format' or p ? 'category' or p ? 'deck_policy' or p ? 'restrictions'
                                    or p ? 'swiss_best_of' or p ? 'top_best_of') then
    raise exception 'Con la inscripción abierta ya no se cambian tipo de torneo, partidas, categoría ni reglas de mazo.';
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
    group_count = t.group_count, group_advance = t.group_advance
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
  perform public._audit(p_id, 'Editó el torneo', p);
end $$;

-- ───────── 4. La final cierra el torneo sola ─────────

/** ¿Después de esta ronda se termina el torneo? (la final del bracket o la última del suizo sin top cut). */
create or replace function public._is_final_round(t public.tournaments, r public.rounds)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when r.stage = 'top' then (select count(*) from public.matches m where m.round_id = r.id) <= 1
    when t.format = 'swiss' then r.number >= t.swiss_rounds
    when t.format = 'swiss_topcut' then r.number >= t.swiss_rounds and t.top_cut < 2
    else false end
$$;
revoke execute on function public._is_final_round(public.tournaments, public.rounds) from public, anon, authenticated;

create or replace function public._auto_advance_due(p_now timestamptz default now())
returns setof uuid language sql stable security definer set search_path = '' as $$
  select t.id
  from public.tournaments t
  join public.rounds r on r.tournament_id = t.id and r.number = t.current_round
  where t.status = 'running' and t.auto_advance and coalesce(t.pace->>'kind', 'en_vivo') in ('en_vivo', 'jornadas')
    and r.status = 'active' and not r.auto_hold
    and r.ready_notified_at is not null and r.ready_notified_at + interval '60 seconds' <= p_now
    and not exists (select 1 from public.matches m where m.round_id = r.id and m.status <> 'confirmed')
    and not exists (select 1 from public.cases c join public.matches m on m.id = c.match_id
                    where m.round_id = r.id and c.status <> 'resolved')
    and (public._next_in_same_session(t.pace, r.number) or public._is_final_round(t, r))
$$;

create or replace function public._notify_round_ready(p_round uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.rounds; t public.tournaments; nxt text; body text; auto boolean; final boolean;
begin
  update public.rounds set ready_notified_at = now()
   where id = p_round and status in ('active', 'paused') and ready_notified_at is null
     and not exists (select 1 from public.matches m where m.round_id = p_round and m.status <> 'confirmed')
  returning * into r;
  if not found then return false; end if;
  select * into t from public.tournaments where id = r.tournament_id;
  if t.status <> 'running' then return false; end if;
  final := public._is_final_round(t, r);
  nxt := case
    when final then 'el cierre del torneo'
    when r.stage = 'swiss' and r.number >= t.swiss_rounds then
      case when t.format = 'swiss_topcut' then 'el top cut' when t.format = 'groups' then 'los play offs' else 'el cierre del torneo' end
    else 'la ronda ' || (r.number + 1) end;
  auto := t.auto_advance and coalesce(t.pace->>'kind', 'en_vivo') <> 'ventana'
          and (public._next_in_same_session(t.pace, r.number) or final);
  body := case
    when coalesce(t.pace->>'kind', 'en_vivo') = 'ventana' then 'Todas las mesas confirmaron. Sigue ' || nxt || ' desde el Panel o espera a que venza el plazo.'
    when auto and final then 'Todas las mesas confirmaron. En 1 minuto el torneo se cierra solo (si no hay casos abiertos). Puedes detenerlo en el Panel.'
    when auto then 'Todas las mesas confirmaron. En 1 minuto sale sola ' || nxt || ' (si no hay casos abiertos). Puedes detenerla en el Panel.'
    else 'Todas las mesas confirmaron. Sigue ' || nxt || ' desde el Panel; los jugadores están esperando.' end;
  perform public._notify_staff(t.id, 'Ronda ' || r.number || ' lista en ' || t.name, body, '/staff/torneo/' || t.id);
  return true;
end $$;

revoke execute on function public._declares_by_pick(jsonb) from public, anon, authenticated;
revoke execute on function public._planned_rounds(public.tournaments) from public, anon, authenticated;
revoke execute on function public._complete_sessions(jsonb, int) from public, anon, authenticated;
revoke execute on function public._check_sessions(jsonb) from public, anon, authenticated;
