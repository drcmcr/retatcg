-- Editar un torneo también guarda la inscripción prioritaria y la insignia exclusiva (antes solo se guardaban al crearlo).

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
  perform public._audit(p_id, 'Editó el torneo', p);
end $$;
