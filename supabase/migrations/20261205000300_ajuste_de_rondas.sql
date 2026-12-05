-- Ajuste automático de rondas al empezar (motor: adjustForPlayers): si el torneo lo tiene activado y llegan pocos,
-- las rondas suizas bajan a las recomendadas y el top cut al tamaño que se pueda armar. Lo aplica la función "core"
-- al empezar y avisa a jugadores (aviso y correo) y staff.

alter table public.tournaments add column if not exists auto_rounds boolean not null default false;

alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin', 'checkin', 'anuncio', 'mesa', 'formato'));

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
  -- Inscripción prioritaria para quien invitó amigos: 0, 24 o 48 horas. No aplica en torneos con invitación.
  if p ? 'priority_hours' then t.priority_hours := coalesce(nullif(p->>'priority_hours', '')::int, 0); end if;
  t.priority_hours := coalesce(t.priority_hours, 0);
  if t.invite_only then t.priority_hours := 0; end if;
  -- Insignia exclusiva del torneo: {"name", "subtitle"} o null para no dar.
  if p ? 'event_badge' then
    t.event_badge := case when jsonb_typeof(p->'event_badge') = 'object'
      then jsonb_build_object('name', trim(p->'event_badge'->>'name'), 'subtitle', nullif(trim(coalesce(p->'event_badge'->>'subtitle', '')), ''), 'design', p->'event_badge'->>'design',
        'premium_top', coalesce(nullif(p->'event_badge'->>'premium_top', '')::int, 4))
      else null end;
  end if;
  -- Ajustar rondas y top cut a los inscritos al empezar (motor: adjustForPlayers).
  if p ? 'auto_rounds' then t.auto_rounds := coalesce((p->>'auto_rounds')::boolean, false); end if;
  t.auto_rounds := coalesce(t.auto_rounds, false);
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  -- En grupos, las rondas de la fase salen de cuántos llegan: se fijan al empezar.
  if t.format = 'groups' then t.top_cut := 0; t.swiss_rounds := 0; end if;
  t.pace := public._complete_sessions(t.pace, public._planned_rounds(t));
  return t;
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
    priority_hours = t.priority_hours, event_badge = t.event_badge, auto_rounds = t.auto_rounds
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
