-- Reta · Flujo de ronda (retroalimentación del primer torneo):
-- 1) Avance automático: 60 s después de que confirma la última mesa se empareja sola la siguiente ronda,
--    salvo casos abiertos, pausa o freno del staff. Misma regla que autoAdvanceDue (packages/torneo).
-- 2) Ausencias: avisos al que no llega (3 y 7 min), aviso al ausente cuando llaman al juez, un solo caso por motivo,
--    y victoria por ausencia que reclama quien sí llegó pasado el tiempo del torneo. Regla canClaimNoShow.
-- 3) Premios: paso "contactado" para dinero y premios físicos, con aviso contra suplantación.
-- 4) Quita el aviso viejo de "Ronda lista" en _confirm (ya lo manda el trigger de 20261129000400).

alter table public.tournaments add column if not exists auto_advance boolean not null default true;
alter table public.tournaments add column if not exists noshow_minutes int default 10 check (noshow_minutes is null or noshow_minutes between 5 and 30);
alter table public.rounds add column if not exists auto_hold boolean not null default false;
alter table public.matches add column if not exists nudges smallint not null default 0;
alter table public.matches drop constraint if exists matches_confirmed_how_check;
alter table public.matches add constraint matches_confirmed_how_check
  check (confirmed_how in ('rival', 'ambos', 'auto', 'juez', 'plazo', 'bye', 'ausencia'));

-- ───────── Campos del torneo ─────────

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
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  return t;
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
    prize_list = t.prize_list, prize_hours = t.prize_hours, invite_only = t.invite_only,
    auto_advance = t.auto_advance, noshow_minutes = t.noshow_minutes
  where x.id = p_id;
  perform public._audit(p_id, 'Editó el torneo', p);
end $$;

-- ───────── Confirmación sin aviso duplicado ─────────

create or replace function public._confirm(p_match uuid, p_how text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.matches set status = 'confirmed', confirmed_at = now(), confirmed_how = p_how,
    winner = case when double_loss then null when games_a > games_b then a when games_b > games_a then b end
  where id = p_match;
end $$;

-- ───────── Avance automático ─────────

/** La siguiente ronda va en la misma jornada que la actual (solo aplica al ritmo por jornadas). */
create or replace function public._next_in_same_session(p_pace jsonb, p_round int)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_pace->>'kind', 'en_vivo') <> 'jornadas' or exists (
    select 1 from jsonb_array_elements(coalesce(p_pace->'sessions', '[]')) s
    where s->'rounds' @> to_jsonb(p_round) and s->'rounds' @> to_jsonb(p_round + 1))
$$;

/** Torneos cuya siguiente ronda ya toca emparejar sola. */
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
    and public._next_in_same_session(t.pace, r.number)
$$;
revoke execute on function public._auto_advance_due(timestamptz) from public, anon, authenticated;

create or replace function public._notify_round_ready(p_round uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.rounds; t public.tournaments; tables int; nxt text; body text; auto boolean;
begin
  update public.rounds set ready_notified_at = now()
   where id = p_round and status in ('active', 'paused') and ready_notified_at is null
     and not exists (select 1 from public.matches m where m.round_id = p_round and m.status <> 'confirmed')
  returning * into r;
  if not found then return false; end if;
  select * into t from public.tournaments where id = r.tournament_id;
  if t.status <> 'running' then return false; end if;
  select count(*) into tables from public.matches m where m.round_id = r.id and m.b is not null;
  nxt := case
    when r.stage = 'swiss' and r.number >= t.swiss_rounds then
      case when t.format = 'swiss_topcut' then 'el top cut' else 'el cierre del torneo' end
    when r.stage = 'top' and tables <= 1 then 'el cierre del torneo'
    else 'la ronda ' || (r.number + 1) end;
  auto := t.auto_advance and coalesce(t.pace->>'kind', 'en_vivo') <> 'ventana' and public._next_in_same_session(t.pace, r.number);
  body := case
    when coalesce(t.pace->>'kind', 'en_vivo') = 'ventana' then 'Todas las mesas confirmaron. Sigue ' || nxt || ' desde el Panel o espera a que venza el plazo.'
    when auto then 'Todas las mesas confirmaron. En 1 minuto sale sola ' || nxt || ' (si no hay casos abiertos). Puedes detenerla en el Panel.'
    else 'Todas las mesas confirmaron. Sigue ' || nxt || ' desde el Panel; los jugadores están esperando.' end;
  perform public._notify_staff(t.id, 'Ronda ' || r.number || ' lista en ' || t.name, body, '/staff/torneo/' || t.id);
  return true;
end $$;

/** El staff detiene o reanuda el avance automático de la ronda en curso. */
create or replace function public.set_round_hold(p_tournament uuid, p_hold boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tournaments;
begin
  perform public._require_staff(p_tournament);
  select * into t from public.tournaments where id = p_tournament;
  update public.rounds set auto_hold = coalesce(p_hold, false) where tournament_id = t.id and number = t.current_round;
  perform public._audit(t.id, case when p_hold then 'Detuvo el avance automático' else 'Reanudó el avance automático' end, jsonb_build_object('ronda', t.current_round));
end $$;
revoke execute on function public.set_round_hold(uuid, boolean) from public, anon;
grant execute on function public.set_round_hold(uuid, boolean) to authenticated;

-- ───────── Ausencias ─────────

/** Avisos al que no ha llegado a su mesa: a los 3 y a los 7 minutos de empezar la ronda. */
create or replace function public._absent_nudges(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare m record; n int := 0; u uuid; other_in boolean; side text;
begin
  for m in
    select mm.id, mm.table_no, mm.a, mm.b, mm.a_checkin_at, mm.b_checkin_at, mm.nudges, r.number, r.started_at, t.name, t.noshow_minutes
    from public.matches mm
    join public.rounds r on r.id = mm.round_id and r.status = 'active'
    join public.tournaments t on t.id = mm.tournament_id and t.status = 'running' and coalesce(t.pace->>'kind', 'en_vivo') in ('en_vivo', 'jornadas')
    where mm.b is not null and mm.status in ('pending', 'playing') and mm.nudges < 2
      and (mm.a_checkin_at is null or mm.b_checkin_at is null)
      and p_now >= r.started_at + case when mm.nudges = 0 then interval '3 minutes' else interval '7 minutes' end
    for update of mm skip locked
  loop
    foreach side in array array['a', 'b'] loop
      if (side = 'a' and m.a_checkin_at is null) or (side = 'b' and m.b_checkin_at is null) then
        select user_id into u from public.registrations where id = case when side = 'a' then m.a else m.b end;
        other_in := case when side = 'a' then m.b_checkin_at is not null else m.a_checkin_at is not null end;
        if u is not null then
          perform public._notify(u, 'ronda',
            case when other_in then 'Tu rival te espera en la mesa ' || m.table_no else 'Tu mesa ' || m.table_no || ' ya empezó' end,
            'Ronda ' || m.number || ' de ' || m.name || '. Entra y toca "Estoy en la mesa".'
              || case when m.nudges = 1 and m.noshow_minutes is not null
                      then ' A los ' || m.noshow_minutes || ' minutos sin llegar, tu rival puede quedarse con la victoria.' else '' end,
            '/mesa/' || m.id);
          n := n + 1;
        end if;
      end if;
    end loop;
    update public.matches set nudges = m.nudges + 1 where id = m.id;
  end loop;
  return n;
end $$;
revoke execute on function public._absent_nudges(timestamptz) from public, anon, authenticated;

/** Llamar al juez: un solo caso abierto por mesa y motivo; si es por ausencia, también se avisa al ausente. */
create or replace function public.call_judge(p_match uuid, p_kind text default 'juez')
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; c bigint; absent uuid;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if p_kind not in ('ausente', 'conducta', 'juez') then p_kind := 'juez'; end if;
  select id into c from public.cases where match_id = m.id and kind = p_kind and status <> 'resolved' order by id limit 1;
  if c is not null then return c; end if;
  insert into public.cases (tournament_id, match_id, kind, opened_by) values (m.tournament_id, m.id, p_kind, auth.uid()) returning id into c;
  perform public._event(m.id, 'juez', jsonb_build_object('caso', c, 'motivo', p_kind));
  perform public._notify_staff(m.tournament_id, 'Caso #' || c || ' · Mesa ' || m.table_no,
    case p_kind when 'ausente' then 'Rival ausente: un jugador dice que su rival no llega.'
                when 'conducta' then 'Problema de conducta en la mesa.' else 'Un jugador llamó al juez.' end,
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

/** Quien sí llegó reclama la victoria cuando el rival no llega en el tiempo del torneo. */
create or replace function public.claim_no_show(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; t public.tournaments; r public.rounds; win int; absent uuid; mine timestamptz; theirs timestamptz;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if m.b is null then raise exception 'Esta mesa es un bye.'; end if;
  select * into t from public.tournaments where id = m.tournament_id;
  select * into r from public.rounds where id = m.round_id;
  if t.noshow_minutes is null then raise exception 'En este torneo las ausencias las decide el juez. Llámalo desde la mesa.'; end if;
  if m.status not in ('pending', 'playing') then raise exception 'Esta mesa ya tiene resultado o está con el juez.'; end if;
  if r.status <> 'active' then raise exception 'La ronda está en pausa.'; end if;
  mine := case when side = 'a' then m.a_checkin_at else m.b_checkin_at end;
  theirs := case when side = 'a' then m.b_checkin_at else m.a_checkin_at end;
  if mine is null then raise exception 'Primero toca "Estoy en la mesa".'; end if;
  if theirs is not null then raise exception 'Tu rival ya está en la mesa.'; end if;
  if now() < r.started_at + make_interval(mins => t.noshow_minutes) then
    raise exception 'Todavía no: podrás reclamar a los % minutos de empezar la ronda.', t.noshow_minutes;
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
revoke execute on function public.claim_no_show(uuid) from public, anon;
grant execute on function public.claim_no_show(uuid) to authenticated;

-- ───────── Premios: paso "contactado" ─────────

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
  elsif p_step = 'contactado' then
    update public.prize_awards set sent_at = now() where id = a.id;
    if a.user_id is not null then
      perform public._notify(a.user_id, 'premio', 'El organizador te contactará por tu premio',
        'El organizador de ' || t.name || ' te contactará por el canal del torneo para entregarte ' || public._award_label(a)
        || '. Nunca te pedirá NIP, contraseñas ni códigos: para una transferencia basta tu cuenta o CLABE.', '/premios');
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

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-mesa-avisos', '* * * * *', 'select public._absent_nudges()');
  end if;
end $$;
