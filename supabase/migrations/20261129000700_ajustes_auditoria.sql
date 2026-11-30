-- Reta · Ajustes de la auditoría:
-- 1) Con la inscripción abierta se pueden ajustar rondas suizas y top cut (se avisa a los inscritos);
--    tipo de torneo, partidas, categoría y reglas de mazo siguen bloqueados.
-- 2) La pausa de la ronda ya no cuenta para la llegada a la mesa: avisos y victoria por ausencia
--    se miden desde el inicio más el tiempo en pausa (regla canClaimNoShow con pausedMs).

alter table public.rounds add column if not exists paused_at timestamptz;
alter table public.rounds add column if not exists paused_total interval not null default interval '0';

create or replace function public.staff_round_clock(p_round uuid, p_action text, p_minutes int default 5)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.rounds;
begin
  select * into r from public.rounds where id = p_round for update;
  perform public._require_staff(r.tournament_id);
  if r.status = 'closed' then raise exception 'La ronda ya cerró.'; end if;
  case p_action
    when 'pausar' then
      if r.status = 'paused' then return; end if;
      update public.rounds set status = 'paused', paused_remaining = greatest(ends_at - now(), interval '0'), paused_at = now() where id = r.id;
    when 'reanudar' then
      if r.status <> 'paused' then return; end if;
      update public.rounds set status = 'active', ends_at = now() + paused_remaining, paused_remaining = null,
        paused_total = paused_total + greatest(now() - coalesce(paused_at, now()), interval '0'), paused_at = null where id = r.id;
    when 'agregar' then
      if r.status = 'paused' then update public.rounds set paused_remaining = paused_remaining + make_interval(mins => p_minutes) where id = r.id;
      else update public.rounds set ends_at = ends_at + make_interval(mins => p_minutes) where id = r.id; end if;
    else raise exception 'Acción desconocida.';
  end case;
  perform public._audit(r.tournament_id, 'Reloj de ronda: ' || p_action, jsonb_build_object('ronda', r.number, 'minutos', p_minutes));
end $$;

create or replace function public.update_tournament(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; old public.tournaments; r record;
begin
  perform public._require_staff(p_id);
  select * into t from public.tournaments where id = p_id for update;
  if t.status not in ('draft', 'pending_approval', 'registration') then raise exception 'El torneo ya empezó; ya no se puede editar.'; end if;
  -- Con la inscripción abierta se bloquea lo que cambia el plan del jugador (tipo, partidas, categoría, mazos);
  -- rondas y top cut sí se ajustan a cuántos llegan, y se avisa a los inscritos.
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
    auto_advance = t.auto_advance, noshow_minutes = t.noshow_minutes
  where x.id = p_id;
  if old.status = 'registration' and (old.swiss_rounds <> t.swiss_rounds or old.top_cut <> t.top_cut) then
    for r in select user_id from public.registrations where tournament_id = p_id and status in ('registered', 'checked_in', 'waitlist') and user_id is not null loop
      perform public._notify(r.user_id, 'torneo', 'Cambió el formato de ' || t.name,
        'Ahora: ' || case when t.format = 'single_elim' then 'eliminación directa' else t.swiss_rounds || ' rondas suizas' end
        || case when t.format = 'swiss_topcut' then ' y top ' || t.top_cut else '' end || '. Revisa las reglas del torneo.',
        '/torneo/' || t.code);
    end loop;
  end if;
  perform public._audit(p_id, 'Editó el torneo', p);
end $$;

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
  if now() < r.started_at + r.paused_total + make_interval(mins => t.noshow_minutes) then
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

create or replace function public._absent_nudges(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare m record; n int := 0; u uuid; other_in boolean; side text;
begin
  for m in
    select mm.id, mm.table_no, mm.a, mm.b, mm.a_checkin_at, mm.b_checkin_at, mm.nudges, r.number, r.started_at + r.paused_total as started_at, t.name, t.noshow_minutes
    from public.matches mm
    join public.rounds r on r.id = mm.round_id and r.status = 'active'
    join public.tournaments t on t.id = mm.tournament_id and t.status = 'running' and coalesce(t.pace->>'kind', 'en_vivo') in ('en_vivo', 'jornadas')
    where mm.b is not null and mm.status in ('pending', 'playing') and mm.nudges < 2
      and (mm.a_checkin_at is null or mm.b_checkin_at is null)
      and p_now >= r.started_at + r.paused_total + case when mm.nudges = 0 then interval '3 minutes' else interval '7 minutes' end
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
