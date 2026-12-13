-- Reta · Horarios por mesa (torneos por ventana con hora base, pace.playAt = "HH:MM"):
-- 1) Cada jugador marca una vez en qué horas puede jugar el torneo (tournament_availability).
-- 2) Al emparejar (función core), el suizo prefiere rivales con horario en común y cada mesa sale con hora:
--    la primera común o la hora base. La hora sale en grande en la mesa y llega como invitación de calendario.
-- 3) "Estoy en la mesa" cuenta para la hora fijada desde 30 minutos antes; la victoria por ausencia se reclama
--    a los noshow_minutes de la hora fijada (motor: canClaimNoShow con scheduledAt).
-- 4) Cambiar la hora (proponer y aceptar) sube cal_seq y manda la invitación actualizada (mismo evento).

-- ───────── 1. Disponibilidad por torneo ─────────
create table if not exists public.tournament_availability (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  slots timestamptz[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);
alter table public.tournament_availability enable row level security;
revoke all on public.tournament_availability from anon, authenticated;
grant select on public.tournament_availability to authenticated;
drop policy if exists "ver mi disponibilidad" on public.tournament_availability;
create policy "ver mi disponibilidad" on public.tournament_availability for select to authenticated using (user_id = auth.uid());

/** Guarda en qué horas puedo jugar el torneo (bloques de una hora). Devuelve cuántos bloques quedaron. */
create or replace function public.set_tournament_availability(p_tournament uuid, p_slots timestamptz[])
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; clean timestamptz[];
begin
  select * into t from public.tournaments where id = p_tournament;
  if not found then raise exception 'Ese torneo no existe.'; end if;
  if t.status not in ('registration', 'running') then raise exception 'Este torneo ya terminó.'; end if;
  if not exists (select 1 from public.registrations g where g.tournament_id = t.id and g.user_id = auth.uid()
                 and g.status in ('registered', 'checked_in', 'waitlist', 'pending')) then
    raise exception 'Primero inscríbete al torneo.';
  end if;
  select coalesce(array_agg(distinct date_trunc('hour', s) order by date_trunc('hour', s)), '{}') into clean
  from unnest(coalesce(p_slots, '{}')) s where s >= now() - interval '1 hour' and s < now() + interval '30 days';
  if coalesce(array_length(clean, 1), 0) > 24 * 14 then raise exception 'Demasiados horarios: marca como máximo 14 días.'; end if;
  insert into public.tournament_availability (tournament_id, user_id, slots, updated_at) values (t.id, auth.uid(), clean, now())
  on conflict (tournament_id, user_id) do update set slots = excluded.slots, updated_at = now();
  return coalesce(array_length(clean, 1), 0);
end $$;
revoke execute on function public.set_tournament_availability(uuid, timestamptz[]) from public, anon;
grant execute on function public.set_tournament_availability(uuid, timestamptz[]) to authenticated;

-- ───────── 2. Invitaciones de calendario ─────────
alter table public.matches add column if not exists cal_seq int not null default 0;

alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin', 'checkin', 'anuncio', 'mesa', 'formato', 'novedad', 'partida'));

/** Encola la invitación de calendario de una mesa para los dos jugadores (ref = mesa:secuencia). */
create or replace function public._queue_match_invites(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; u record;
begin
  select * into m from public.matches where id = p_match;
  if m.scheduled_at is null or m.b is null then return; end if;
  for u in select user_id from public.registrations where id in (m.a, m.b) and user_id is not null loop
    insert into public.email_outbox (user_id, kind, ref) values (u.user_id, 'partida', m.id || ':' || m.cal_seq)
    on conflict (user_id, kind, ref) do nothing;
  end loop;
end $$;
revoke execute on function public._queue_match_invites(uuid) from public, anon, authenticated;

-- ───────── 3. Cambiar la hora: misma invitación, actualizada ─────────
create or replace function public.accept_time(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; hora text;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if m.proposed_at is null then raise exception 'No hay una propuesta pendiente.'; end if;
  if m.proposed_by = (case when side = 'a' then m.a else m.b end) then raise exception 'Tu rival es quien acepta tu propuesta.'; end if;
  update public.matches set scheduled_at = proposed_at, proposed_at = null, proposed_by = null, status = 'scheduled',
    time_reminded_at = null, cal_seq = cal_seq + case when scheduled_at is null then 0 else 1 end
  where id = m.id;
  perform public._event(m.id, 'acordada', jsonb_build_object('hora', m.proposed_at));
  hora := to_char(m.proposed_at at time zone 'America/Mexico_City', 'DD/MM HH24:MI');
  perform public._notify(public._rival_user(m, side), 'mesa', 'Partida agendada: ' || hora, 'Te llega la invitación a tu calendario por correo.', '/mesa/' || m.id);
  perform public._notify(auth.uid(), 'mesa', 'Partida agendada: ' || hora, 'Te llega la invitación a tu calendario por correo.', '/mesa/' || m.id);
  perform public._queue_match_invites(m.id);
end $$;

-- ───────── 4. "Estoy en la mesa" con hora fijada ─────────
-- Una llegada de horas antes no cuenta para la hora fijada: si se vuelve a tocar cerca de la hora, se actualiza.
create or replace function public.table_checkin(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; early timestamptz;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  early := m.scheduled_at - interval '30 minutes';
  if side = 'a' then
    update public.matches set a_checkin_at = case when a_checkin_at is null or (early is not null and a_checkin_at < early and now() >= early) then now() else a_checkin_at end where id = m.id;
  else
    update public.matches set b_checkin_at = case when b_checkin_at is null or (early is not null and b_checkin_at < early and now() >= early) then now() else b_checkin_at end where id = m.id;
  end if;
  update public.matches set status = 'playing'
  where id = m.id and status in ('pending', 'scheduled') and a_checkin_at is not null and b_checkin_at is not null
    and (scheduled_at is null or (a_checkin_at >= scheduled_at - interval '30 minutes' and b_checkin_at >= scheduled_at - interval '30 minutes')
         or least(a_checkin_at, b_checkin_at) >= greatest(a_checkin_at, b_checkin_at) - interval '30 minutes');
  perform public._event(m.id, 'checkin');
  perform public._notify(public._rival_user(m, side), 'mesa', 'Tu rival ya está en la mesa', 'Mesa ' || m.table_no, '/mesa/' || m.id);
end $$;

-- ───────── 5. Victoria por ausencia desde la hora fijada ─────────
create or replace function public.claim_no_show(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; t public.tournaments; r public.rounds; win int; absent uuid; mine timestamptz; theirs timestamptz; early timestamptz;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if m.b is null then raise exception 'Esta mesa es un bye.'; end if;
  select * into t from public.tournaments where id = m.tournament_id;
  select * into r from public.rounds where id = m.round_id;
  if t.noshow_minutes is null then raise exception 'En este torneo las ausencias las decide el juez. Llámalo desde la mesa.'; end if;
  if m.status not in ('pending', 'scheduled', 'playing') then raise exception 'Esta mesa ya tiene resultado o está con el juez.'; end if;
  if r.status <> 'active' then raise exception 'La ronda está en pausa.'; end if;
  mine := case when side = 'a' then m.a_checkin_at else m.b_checkin_at end;
  theirs := case when side = 'a' then m.b_checkin_at else m.a_checkin_at end;
  if m.scheduled_at is not null then
    -- Con hora fijada (motor: canClaimNoShow con scheduledAt): solo cuentan llegadas desde 30 min antes.
    early := m.scheduled_at - interval '30 minutes';
    if mine is null or mine < early then raise exception 'Primero toca "Estoy en la mesa" (cuenta desde 30 minutos antes de tu partida).'; end if;
    if theirs is not null and theirs >= early then raise exception 'Tu rival ya está en la mesa.'; end if;
    if now() < m.scheduled_at + make_interval(mins => t.noshow_minutes) then
      raise exception 'Todavía no: podrás reclamar a las %.', to_char((m.scheduled_at + make_interval(mins => t.noshow_minutes)) at time zone 'America/Mexico_City', 'HH24:MI');
    end if;
  else
    if mine is null then raise exception 'Primero toca "Estoy en la mesa".'; end if;
    if theirs is not null then raise exception 'Tu rival ya está en la mesa.'; end if;
    if now() < r.started_at + r.paused_total + make_interval(mins => t.noshow_minutes) then
      raise exception 'Todavía no: podrás reclamar a los % minutos de empezar la ronda.', t.noshow_minutes;
    end if;
  end if;
  absent := case when side = 'a' then m.b else m.a end;
  win := ceil(r.best_of / 2.0);
  update public.matches set games_a = case when side = 'a' then win else 0 end, games_b = case when side = 'b' then win else 0 end,
    game_draws = 0, double_loss = false, reported_by = case when side = 'a' then m.a else m.b end, reported_at = now()
  where id = m.id;
  perform public._confirm(m.id, 'ausencia');
  perform public._event(m.id, 'ausencia', jsonb_build_object('minutos', t.noshow_minutes));
  perform public._drop_absent(absent, r.number);
  perform public._close_match_cases(m.id, 'Victoria por ausencia: el rival no llegó a tiempo.');
  perform public._notify_staff(t.id, 'Victoria por ausencia · Mesa ' || m.table_no,
    'El rival no llegó en ' || t.noshow_minutes || ' minutos. Ronda ' || r.number || ' de ' || t.name || '.', '/staff/torneo/' || t.id);
  perform public._audit(t.id, 'Victoria por ausencia en la mesa ' || m.table_no,
    jsonb_build_object('ausente', (select coalesce(p.username::text, g.guest_name) from public.registrations g left join public.profiles p on p.id = g.user_id where g.id = absent)));
end $$;

-- ───────── 6. Hora base válida ─────────
alter table public.tournaments drop constraint if exists tournaments_play_at_check;
alter table public.tournaments add constraint tournaments_play_at_check
  check (pace->>'playAt' is null or (pace->>'kind' = 'ventana' and pace->>'playAt' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));
