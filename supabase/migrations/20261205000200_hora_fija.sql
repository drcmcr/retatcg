-- Ronda diaria a hora fija y mesas sin resultado al cierre (simulación de la Copa Pioneros):
-- · pace.fixed (motor: fixedRoundDeadline / canReleaseNextRound): cada ronda sale a la hora de inicio y cierra a esa
--   hora del día siguiente; nada se adelanta. Lo aplica la función "core".
-- · Mesa sin resultado con los dos activos: los dos reciben aviso y correo y tienen 1 h (WINDOW.answerMinutes) para
--   responder Gané / Perdí / No jugamos (answer_unplayed). Lo resuelve la función "core" con resolveUnplayed del motor:
--   coinciden o responde uno → eso; nadie dice quién ganó → empate en suizo, mejor sembrado en top; se contradicen →
--   provisional y el caso queda en revisión del juez.
-- · Avisar a los inscritos si cambia el calendario con la inscripción abierta.

alter table public.matches
  add column if not exists answer_a text check (answer_a in ('gane', 'perdi', 'no_jugamos')),
  add column if not exists answer_b text check (answer_b in ('gane', 'perdi', 'no_jugamos')),
  add column if not exists answers_due_at timestamptz;

alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin', 'checkin', 'anuncio', 'mesa'));

create or replace function public.answer_unplayed(p_match uuid, p_answer text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; side text; mine text; theirs text;
begin
  m := public._load_my_match(p_match); side := public._my_side(m);
  if p_answer not in ('gane', 'perdi', 'no_jugamos') then raise exception 'Elige Gané, Perdí o No jugamos.'; end if;
  if m.status <> 'disputed' or m.answers_due_at is null then raise exception 'Esta mesa no está esperando tu respuesta.'; end if;
  if now() > m.answers_due_at then raise exception 'Ya pasó la hora para responder: la mesa se resuelve sola.'; end if;
  mine := case when side = 'a' then m.answer_a else m.answer_b end;
  theirs := case when side = 'a' then m.answer_b else m.answer_a end;
  if mine is not null then raise exception 'Ya respondiste.'; end if;
  if side = 'a' then update public.matches set answer_a = p_answer where id = m.id;
  else update public.matches set answer_b = p_answer where id = m.id; end if;
  perform public._event(m.id, 'respuesta', jsonb_build_object('respuesta', p_answer));
  if theirs is null then
    perform public._notify(public._rival_user(m, side), 'mesa', 'Tu rival ya respondió qué pasó en la mesa ' || m.table_no,
      'Responde tú también antes de las ' || to_char(m.answers_due_at at time zone 'America/Mexico_City', 'HH24:MI') || '. Si no, cuenta lo que dijo tu rival.',
      '/mesa/' || m.id);
  end if;
end $$;
revoke execute on function public.answer_unplayed(uuid, text) from public, anon;
grant execute on function public.answer_unplayed(uuid, text) to authenticated;

create or replace function public._notify_staff_new_case()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; mesa text; what text;
begin
  select ' · Mesa ' || m.table_no into mesa from public.matches m where m.id = new.match_id;
  what := case new.kind when 'marcador' then 'disputa de marcador' when 'desconexion' then 'desconexión'
                        when 'plazo' then 'plazo vencido' else new.kind end;
  for s in select user_id from public.tournament_staff where tournament_id = new.tournament_id loop
    perform public._notify(s.user_id, 'staff', 'Caso #' || new.id || coalesce(mesa, '') || ': ' || what,
      case new.kind when 'marcador' then 'Los jugadores no están de acuerdo con el resultado.'
                    when 'desconexion' then 'Hubo una desconexión que necesita revisión.'
                    when 'plazo' then 'Los dos estuvieron activos y no hay resultado. Tienen 1 h para responder; si no, se resuelve solo. Solo te avisamos si se contradicen.'
                    else 'Revisa el caso para decidir.' end,
      '/staff/torneo/' || new.tournament_id || '/casos/' || new.id);
  end loop;
  return new;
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
end $$;
