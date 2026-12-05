-- Ajustes que salieron de simular la Copa Pioneros (ritmo por ventana de 24 h y mazo sin registro):
-- 1. Recordatorio a los inscritos el día anterior también por ventana (antes no recibían nada).
-- 2. Por ventana el torneo empieza solo: el staff ya no recibe "toca Empezar"; solo un aviso si no pudo empezar.
-- 3. Por ventana no se manda "Ronda N lista" (la siguiente sale sola en ese minuto).
-- 4. Avisos de plazo por ventana: a las mesas sin jugar cuando faltan 6 h (WINDOW.deadlineReminderHours) y
--    15 min antes de la hora acordada (WINDOW.reminderBefore).
-- 5. Proponer horario solo entre ahora y el cierre de la ronda.
-- 6. Disponibilidad: el rival se entera la primera vez y los dos cuando hay un bloque en común.
-- 7. Llamar al juez con motivo "Carta prohibida".
-- 8. Expulsar del torneo en un paso (staff_expel): la mesa para el rival, sale del torneo, sanción
--    "expulsión" (sin PR ni medallas del torneo, regla del motor), avisos y caso resuelto.

alter table public.matches add column if not exists deadline_reminded_at timestamptz,
  add column if not exists time_reminded_at timestamptz;

alter table public.cases drop constraint if exists cases_kind_check;
alter table public.cases add constraint cases_kind_check
  check (kind in ('marcador', 'ausente', 'desconexion', 'conducta', 'juez', 'plazo', 'premio', 'carta_prohibida'));

-- 1 ─────────────
create or replace function public._tournament_reminders()
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; r record; n int := 0; hora text; cuando text;
begin
  for t in select * from public.tournaments
           where status = 'registration' and pace->>'kind' in ('en_vivo', 'jornadas', 'ventana')
             and reminded_24h_at is null and starts_at <= now() + interval '24 hours' and starts_at > now() + interval '2 hours'
           for update skip locked loop
    hora := to_char(t.starts_at at time zone 'America/Mexico_City', 'HH24:MI');
    cuando := case when (t.starts_at at time zone 'America/Mexico_City')::date = (now() at time zone 'America/Mexico_City')::date then 'Hoy a las ' else 'Mañana a las ' end || hora;
    for r in select user_id from public.registrations where tournament_id = t.id and status in ('registered', 'waitlist') and user_id is not null loop
      if t.pace->>'kind' = 'ventana' then
        perform public._notify(r.user_id, 'torneo', cuando || ' empieza ' || t.name,
          'A esa hora sale tu mesa de la ronda 1 y tienes ' || coalesce(t.pace->>'windowHours', '24') || ' h para jugarla. ¿Ya no puedes? Date de baja y liberas tu lugar.',
          '/torneo/' || t.code);
      else
        perform public._notify(r.user_id, 'torneo', cuando || ': ' || t.name,
          '¿Sigues dentro? Si ya no puedes, toca "Ya no puedo ir" para liberar tu lugar. Así no cuenta como falta.', '/torneo/' || t.code);
      end if;
      n := n + 1;
    end loop;
    update public.tournaments set reminded_24h_at = now() where id = t.id;
  end loop;

  for t in select * from public.tournaments
           where status = 'registration' and pace->>'kind' in ('en_vivo', 'jornadas') and reminded_checkin_at is null
             and now() >= starts_at - make_interval(mins => checkin_minutes) and now() < starts_at
           for update skip locked loop
    hora := to_char(t.starts_at at time zone 'America/Mexico_City', 'HH24:MI');
    for r in select user_id, status from public.registrations where tournament_id = t.id and status in ('registered', 'waitlist') and user_id is not null loop
      perform public._notify(r.user_id, 'torneo', 'Abrió el check-in de ' || t.name,
        case when r.status = 'waitlist' then 'Estás en lista de espera: haz check-in antes de las ' || hora || ' y si alguien falta, entras tú.'
             else 'Hazlo antes de las ' || hora || '. Si no, cuenta como falta. ¿Ya no puedes? Date de baja.' end,
        '/torneo/' || t.code || '/checkin');
      n := n + 1;
    end loop;
    update public.tournaments set reminded_checkin_at = now() where id = t.id;
  end loop;
  return n;
end $$;

-- 2 ─────────────
create or replace function public._start_reminders()
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; n int := 0; players int; hora text; link text;
begin
  -- Solo torneos con inscripción abierta cuya hora de inicio es reciente (no se avisa de torneos viejos).
  for t in select * from public.tournaments
           where status = 'registration' and starts_at > now() - interval '12 hours' and starts_at <= now() + interval '15 minutes'
             and (start_soon_at is null or start_reminded_at is null or start_late_at is null)
           for update skip locked loop
    hora := to_char(t.starts_at at time zone 'America/Mexico_City', 'HH24:MI');
    link := '/staff/torneo/' || t.id;
    select count(*) into players from public.registrations where tournament_id = t.id and status in ('registered', 'checked_in');

    if t.pace->>'kind' = 'ventana' then
      -- Por ventana empieza solo a la hora; si 5 minutos después sigue en inscripción, algo lo detuvo.
      if now() >= t.starts_at + interval '5 minutes' and t.start_late_at is null then
        perform public._notify_staff(t.id, t.name || ' no pudo empezar solo',
          'Era a las ' || hora || ' y hay ' || players || ' inscritos. Se necesitan al menos 2. Revisa el panel del torneo.', link);
        update public.tournaments set start_late_at = now(), start_reminded_at = coalesce(start_reminded_at, now()), start_soon_at = coalesce(start_soon_at, now()) where id = t.id;
        n := n + 1;
      end if;
      continue;
    end if;

    if now() >= t.starts_at + interval '30 minutes' then
      if t.start_late_at is null then
        perform public._notify_staff(t.id, t.name || ' sigue sin empezar',
          'Era a las ' || hora || ' y hay ' || players || ' inscritos esperando. Abre el panel y toca Empezar.', link);
        update public.tournaments set start_late_at = now(), start_reminded_at = coalesce(start_reminded_at, now()), start_soon_at = coalesce(start_soon_at, now()) where id = t.id;
        n := n + 1;
      end if;
    elsif now() >= t.starts_at then
      if t.start_reminded_at is null then
        perform public._notify_staff(t.id, 'Es hora de empezar ' || t.name,
          'Hay ' || players || ' inscritos. Abre el panel del torneo y toca Empezar para lanzar la ronda 1.', link);
        update public.tournaments set start_reminded_at = now(), start_soon_at = coalesce(start_soon_at, now()) where id = t.id;
        n := n + 1;
      end if;
    elsif t.start_soon_at is null then
      perform public._notify_staff(t.id, 'En 15 minutos empieza ' || t.name,
        'A las ' || hora || ' te toca tocar Empezar en el panel del torneo. Van ' || players || ' inscritos.', link);
      update public.tournaments set start_soon_at = now() where id = t.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- 3 ─────────────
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
  -- Por ventana la siguiente ronda sale sola en ese mismo minuto: no hace falta avisar al staff.
  if coalesce(t.pace->>'kind', 'en_vivo') = 'ventana' then return false; end if;
  final := public._is_final_round(t, r);
  nxt := case
    when final then 'el cierre del torneo'
    when r.stage = 'swiss' and r.number >= t.swiss_rounds then
      case when t.format = 'swiss_topcut' then 'el top cut' when t.format = 'groups' then 'los play offs' else 'el cierre del torneo' end
    else 'la ronda ' || (r.number + 1) end;
  auto := t.auto_advance and (public._next_in_same_session(t.pace, r.number) or final);
  body := case
    when auto and final then 'Todas las mesas confirmaron. En 1 minuto el torneo se cierra solo (si no hay casos abiertos). Puedes detenerlo en el Panel.'
    when auto then 'Todas las mesas confirmaron. En 1 minuto sale sola ' || nxt || ' (si no hay casos abiertos). Puedes detenerla en el Panel.'
    else 'Todas las mesas confirmaron. Sigue ' || nxt || ' desde el Panel; los jugadores están esperando.' end;
  perform public._notify_staff(t.id, 'Ronda ' || r.number || ' lista en ' || t.name, body, '/staff/torneo/' || t.id);
  return true;
end $$;

-- 4 ─────────────
create or replace function public._window_reminders(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare m record; n int := 0; u record; deadline timestamptz;
begin
  -- Faltan 6 h para el cierre y la mesa sigue sin resultado (WINDOW.deadlineReminderHours del motor).
  for m in
    select mm.id, mm.table_no, mm.a, mm.b, r.ends_at + make_interval(hours => mm.extension_hours) as deadline, t.name
    from public.matches mm
    join public.rounds r on r.id = mm.round_id and r.status = 'active'
    join public.tournaments t on t.id = mm.tournament_id and t.status = 'running' and t.pace->>'kind' = 'ventana'
    where mm.b is not null and mm.status in ('pending', 'scheduled', 'playing') and mm.deadline_reminded_at is null
      and p_now >= r.ends_at + make_interval(hours => mm.extension_hours) - interval '6 hours'
      and p_now < r.ends_at + make_interval(hours => mm.extension_hours)
    for update of mm skip locked
  loop
    update public.matches set deadline_reminded_at = p_now where id = m.id;
    for u in select user_id from public.registrations where id in (m.a, m.b) and user_id is not null loop
      perform public._notify(u.user_id, 'mesa', 'Quedan menos de 6 h para jugar tu mesa ' || m.table_no,
        m.name || ' · Cierra a las ' || to_char(m.deadline at time zone 'America/Mexico_City', 'HH24:MI') || '. Si no juegas, pierdes la mesa y sales del torneo.',
        '/mesa/' || m.id);
    end loop;
    n := n + 1;
  end loop;
  -- 15 minutos antes de la hora acordada (WINDOW.reminderBefore).
  for m in
    select mm.id, mm.table_no, mm.a, mm.b, mm.scheduled_at, t.name
    from public.matches mm
    join public.tournaments t on t.id = mm.tournament_id and t.status = 'running' and t.pace->>'kind' = 'ventana'
    where mm.status = 'scheduled' and mm.scheduled_at is not null and mm.time_reminded_at is null
      and p_now >= mm.scheduled_at - interval '15 minutes' and p_now < mm.scheduled_at + interval '10 minutes'
    for update of mm skip locked
  loop
    update public.matches set time_reminded_at = p_now where id = m.id;
    for u in select user_id from public.registrations where id in (m.a, m.b) and user_id is not null loop
      perform public._notify(u.user_id, 'mesa', 'Tu partida es a las ' || to_char(m.scheduled_at at time zone 'America/Mexico_City', 'HH24:MI'),
        m.name || ' · Mesa ' || m.table_no || '. A la hora entra y toca "Estoy en la mesa".', '/mesa/' || m.id);
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public._window_reminders(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-ventana', '* * * * *', 'select public._window_reminders()');
  end if;
end $$;

-- 5 ─────────────
create or replace function public.propose_time(p_match uuid, p_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; deadline timestamptz;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if m.status not in ('pending', 'scheduled') then raise exception 'Esta mesa ya está jugando o reportada.'; end if;
  select ends_at + make_interval(hours => m.extension_hours) into deadline from public.rounds where id = m.round_id;
  if p_at < now() - interval '10 minutes' then raise exception 'Esa hora ya pasó. Elige una hora a partir de ahora.'; end if;
  if deadline is not null and p_at > deadline then
    raise exception 'La ronda cierra el % a las %. Elige una hora antes.',
      to_char(deadline at time zone 'America/Mexico_City', 'DD/MM'), to_char(deadline at time zone 'America/Mexico_City', 'HH24:MI');
  end if;
  update public.matches set proposed_at = p_at, proposed_by = case when side = 'a' then a else b end where id = m.id;
  perform public._event(m.id, 'propuesta', jsonb_build_object('hora', p_at));
  perform public._notify(public._rival_user(m, side), 'mesa', 'Tu rival propone jugar', to_char(p_at at time zone 'America/Mexico_City', 'DD/MM HH24:MI'), '/mesa/' || m.id);
end $$;

-- 6 ─────────────
create or replace function public.set_availability(p_match uuid, p_slots timestamptz[])
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; theirs timestamptz[]; common timestamptz; deadline timestamptz; first boolean; rival uuid;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  rival := public._rival_user(m, side);
  select ends_at + make_interval(hours => m.extension_hours) into deadline from public.rounds where id = m.round_id;
  first := not exists (select 1 from public.availability where match_id = m.id and user_id = auth.uid());
  insert into public.availability (match_id, user_id, slots, updated_at) values (m.id, auth.uid(), p_slots, now())
  on conflict (match_id, user_id) do update set slots = excluded.slots, updated_at = now();
  perform public._event(m.id, 'disponibilidad', jsonb_build_object('bloques', coalesce(array_length(p_slots, 1), 0)));
  select slots into theirs from public.availability where match_id = m.id and user_id = rival;
  select min(s) into common from unnest(p_slots) s where s = any (coalesce(theirs, '{}')) and s >= date_trunc('hour', now()) and s + interval '1 hour' <= deadline;
  if common is not null then
    perform public._notify(rival, 'mesa', 'Tienen un horario en común', 'Pueden jugar el ' || to_char(common at time zone 'America/Mexico_City', 'DD/MM a las HH24:MI') || '. Propónganlo en la mesa.', '/mesa/' || m.id);
    perform public._notify(auth.uid(), 'mesa', 'Tienen un horario en común', 'Pueden jugar el ' || to_char(common at time zone 'America/Mexico_City', 'DD/MM a las HH24:MI') || '. Propónganlo en la mesa.', '/mesa/' || m.id);
  elsif first and coalesce(array_length(p_slots, 1), 0) > 0 then
    perform public._notify(rival, 'mesa', 'Tu rival marcó cuándo puede jugar', 'Marca tus horarios en la mesa para encontrar uno en común.', '/mesa/' || m.id);
  end if;
  return common;
end $$;

-- 7 ─────────────
create or replace function public.call_judge(p_match uuid, p_kind text default 'juez')
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; c bigint; absent uuid;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if p_kind not in ('ausente', 'conducta', 'juez', 'carta_prohibida') then p_kind := 'juez'; end if;
  select id into c from public.cases where match_id = m.id and kind = p_kind and status <> 'resolved' order by id limit 1;
  if c is not null then return c; end if;
  insert into public.cases (tournament_id, match_id, kind, opened_by) values (m.tournament_id, m.id, p_kind, auth.uid()) returning id into c;
  perform public._event(m.id, 'juez', jsonb_build_object('caso', c, 'motivo', p_kind));
  perform public._notify_staff(m.tournament_id, 'Caso #' || c || ' · Mesa ' || m.table_no,
    case p_kind when 'ausente' then 'Rival ausente: un jugador dice que su rival no llega.'
                when 'conducta' then 'Problema de conducta en la mesa.'
                when 'carta_prohibida' then 'Carta prohibida: un jugador dice que su rival usó una carta prohibida.'
                else 'Un jugador llamó al juez.' end,
    '/staff/torneo/' || m.tournament_id || '/casos/' || c);
  if p_kind = 'ausente' then
    select user_id into absent from public.registrations where id = case when side = 'a' then m.b else m.a end;
    if absent is not null then
      perform public._notify(absent, 'ronda', 'Llamaron al juez: no llegas a la mesa ' || m.table_no,
        'Tu rival te está esperando. Entra ya y toca "Estoy en la mesa".', '/mesa/' || m.id);
    end if;
  end if;
  return c;
end $$;

-- 8 ─────────────
create or replace function public.staff_expel(p_registration uuid, p_case bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.registrations; t public.tournaments; m public.matches; r public.rounds; c public.cases; win int; who text; changed boolean := false;
begin
  select * into g from public.registrations where id = p_registration for update;
  if not found then raise exception 'No encontramos esa inscripción.'; end if;
  perform public._require_staff(g.tournament_id);
  if nullif(trim(p_reason), '') is null then raise exception 'Escribe el motivo de la expulsión.'; end if;
  select * into t from public.tournaments where id = g.tournament_id for update;
  if t.status not in ('registration', 'running') then raise exception 'El torneo ya terminó: aplica una sanción desde el caso.'; end if;
  if g.status in ('removed', 'no_show') then raise exception 'Ese jugador ya no está en el torneo.'; end if;
  if exists (select 1 from public.sanctions where tournament_id = t.id and user_id = g.user_id and kind = 'expulsion') then
    raise exception 'Ese jugador ya fue expulsado de este torneo.';
  end if;
  who := coalesce((select username::text from public.profiles where id = g.user_id), g.guest_name, 'Jugador');

  -- La mesa: la del caso o la que tenga en la ronda en curso.
  if p_case is not null then
    select * into c from public.cases where id = p_case and tournament_id = t.id for update;
    if not found then raise exception 'Ese caso no es de este torneo.'; end if;
    if c.match_id is not null then select * into m from public.matches where id = c.match_id and p_registration in (a, b) for update; end if;
  end if;
  if m.id is null and t.status = 'running' then
    select mm.* into m from public.matches mm join public.rounds rr on rr.id = mm.round_id
    where mm.tournament_id = t.id and rr.number = t.current_round and p_registration in (mm.a, mm.b) and mm.b is not null
    for update of mm;
  end if;
  -- La mesa es para el rival, si todavía se puede cambiar (la ronda siguiente no está emparejada).
  if m.id is not null and m.b is not null then
    select * into r from public.rounds where id = m.round_id;
    if not (r.status = 'closed' and exists (select 1 from public.rounds where tournament_id = t.id and number > r.number)) then
      win := ceil(r.best_of / 2.0);
      update public.matches set games_a = case when m.a = p_registration then 0 else win end,
        games_b = case when m.b = p_registration then 0 else win end, game_draws = 0, double_loss = false where id = m.id;
      perform public._confirm(m.id, 'juez');
      changed := true;
    end if;
  end if;

  -- Sale del torneo.
  if t.status = 'running' then
    update public.registrations set status = 'dropped', dropped_at = now() where id = g.id and status in ('checked_in', 'registered');
  else
    update public.registrations set status = 'removed' where id = g.id;
    perform public._promote_waitlist(t.id);
  end if;

  -- Sanción visible: sin PR ni medallas de este torneo (motor: tournamentPR con expelled).
  if g.user_id is not null then
    insert into public.sanctions (user_id, tournament_id, season_id, kind, pr_penalty, reason, is_public, created_by)
    values (g.user_id, t.id, public._current_season(), 'expulsion', 0, trim(p_reason), true, auth.uid());
    perform public._notify(g.user_id, 'sancion', 'Te expulsaron de ' || t.name, left(trim(p_reason), 140), '/torneo/' || t.code);
  end if;

  -- Casos de esa mesa (incluido el que se está atendiendo).
  if m.id is not null then
    perform public._close_match_cases(m.id, 'El juez expulsó a ' || who || ': ' || trim(p_reason));
    update public.cases set status = 'resolved', resolution = 'Expulsión de ' || who || ': ' || trim(p_reason), resolved_at = now(), judge_id = coalesce(judge_id, auth.uid())
    where match_id = m.id and status <> 'resolved';
  end if;
  if p_case is not null then
    update public.cases set status = 'resolved', resolution = 'Expulsión de ' || who || ': ' || trim(p_reason), resolved_at = now(), judge_id = coalesce(judge_id, auth.uid())
    where id = p_case and status <> 'resolved';
    insert into public.case_messages (case_id, author, role, body) values (p_case, auth.uid(), 'judge', 'Resuelto: expulsión de ' || who || '. ' || left(trim(p_reason), 400));
    if m.id is not null then
      perform public._notify(public._rival_user(m, case when m.a = p_registration then 'a' else 'b' end), 'caso', 'Tu caso #' || p_case || ' se resolvió',
        who || ' quedó expulsado' || case when changed then ' y la mesa es tuya.' else '.' end, '/caso/' || p_case);
    end if;
  end if;
  perform public._audit(t.id, 'Expulsó a un jugador', jsonb_build_object('jugador', who, 'motivo', trim(p_reason), 'caso', p_case, 'mesa_para_el_rival', changed));
end $$;
revoke execute on function public.staff_expel(uuid, bigint, text) from public, anon;
grant execute on function public.staff_expel(uuid, bigint, text) to authenticated;
