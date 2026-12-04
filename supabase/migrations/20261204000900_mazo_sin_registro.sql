-- Mazo libre "sin registro": las restricciones (p. ej. una carta prohibida) se respetan por honor y las faltas se
-- reportan al juez, que expulsa a quien no cumpla. No se sube captura ni hay revisión. Misma regla que
-- packages/torneo (effectiveDeckPolicy con reportOnly). Además, las reglas de mazo se pueden ajustar con la
-- inscripción abierta mientras nadie haya registrado mazo, y se avisa a los inscritos.

create or replace function public._report_only(r jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce((r->>'reportOnly')::boolean, false)
$$;

create or replace function public.declare_deck(p_tournament uuid, p_round int, p_archetype text, p_screenshot text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); t public.tournaments; reg uuid; eff text; pick boolean; name text;
begin
  select * into t from public.tournaments where id = p_tournament;
  select id into reg from public.registrations where tournament_id = p_tournament and user_id = uid and status in ('registered', 'checked_in', 'waitlist');
  if reg is null then raise exception 'No estás inscrito en este torneo.'; end if;
  eff := case when t.deck_policy = 'libre' and public._has_restrictions(t.restrictions) and not public._report_only(t.restrictions) then 'por_ronda' else t.deck_policy end;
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

create or replace function public._deck_reminders(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; queued bigint;
begin
  for r in
    select g.user_id, t.id as tid, t.name, t.code, t.starts_at,
           case when t.starts_at <= p_now + interval '3 hours' then '3h' else '24h' end as win,
           case when t.deck_policy = 'fijo' then 0 else 1 end as deck_round,
           t.deck_policy = 'fijo' as fixed
    from public.tournaments t
    join public.registrations g on g.tournament_id = t.id and g.status in ('registered', 'checked_in') and g.user_id is not null
    where t.status = 'registration'
      and t.starts_at > p_now and t.starts_at <= p_now + interval '24 hours'
      and (t.deck_policy in ('fijo', 'por_ronda') or (t.deck_policy = 'libre' and public._has_restrictions(t.restrictions) and not public._report_only(t.restrictions)))
      and not exists (select 1 from public.deck_declarations d where d.registration_id = g.id
                      and d.round = case when t.deck_policy = 'fijo' then 0 else 1 end)
  loop
    queued := null;
    insert into public.email_outbox (user_id, kind, ref) values (r.user_id, 'mazo', r.tid || ':' || r.win)
    on conflict (user_id, kind, ref) do nothing returning id into queued;
    if queued is not null then
      perform public._notify(r.user_id, 'torneo', 'Falta tu mazo para ' || r.name,
        case r.win when '3h' then 'El torneo empieza pronto: súbelo ahora.' else 'Súbelo antes de que empiece el torneo.' end,
        '/torneo/' || r.code || '/mazo');
      n := n + 1;
    end if;
  end loop;
  return n;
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
    priority_hours = t.priority_hours, event_badge = t.event_badge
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
  -- Si cambiaron las reglas de mazo con gente inscrita, se les avisa.
  if old.status = 'registration' and (old.deck_policy is distinct from t.deck_policy or old.restrictions is distinct from t.restrictions) then
    for r in select user_id from public.registrations where tournament_id = p_id and status in ('registered', 'checked_in', 'waitlist') and user_id is not null loop
      perform public._notify(r.user_id, 'torneo', 'Cambiaron las reglas de mazo de ' || t.name, 'Revisa las reglas del torneo antes de jugar.', '/torneo/' || t.code);
    end loop;
  end if;
  perform public._audit(p_id, 'Editó el torneo', p);
end $$;
