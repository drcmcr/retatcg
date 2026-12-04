-- Invita amigos: código por usuario, amigos invitados, insignias (Pionero, Reclutador I-III) e inscripción prioritaria.
-- Mismas reglas que packages/torneo/src/referrals.ts:
--   · Un amigo cuenta como "activo" cuando termina su primer torneo (resultado y sin abandonar ni faltar).
--   · Reclutador I/II/III con 1, 3 y 5 amigos activos.
--   · Pionero: terminar un torneo antes del 1 de enero de 2027 (medianoche de Ciudad de México).
--   · Inscripción prioritaria (24 o 48 h) para quien tiene 2 o más amigos activos.
--   · El código de quien te invitó se pone en los primeros 7 días de la cuenta y antes de terminar un torneo.

-- ───────────── Códigos ─────────────
create table if not exists public.invite_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
drop policy if exists "mi código" on public.invite_codes;
create policy "mi código" on public.invite_codes for select to authenticated using (user_id = (select auth.uid()));
grant select on public.invite_codes to authenticated;

-- ───────────── Amigos invitados ─────────────
create table if not exists public.referrals (
  referred_id uuid primary key references public.profiles (id) on delete cascade,
  referrer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  qualified_tournament uuid references public.tournaments (id) on delete set null,
  check (referred_id <> referrer_id)
);
create index if not exists referrals_referrer on public.referrals (referrer_id, qualified_at);
alter table public.referrals enable row level security;
drop policy if exists "mis invitaciones" on public.referrals;
create policy "mis invitaciones" on public.referrals for select to authenticated
  using (referrer_id = (select auth.uid()) or referred_id = (select auth.uid()));
grant select on public.referrals to authenticated;

-- ───────────── Insignias ─────────────
create table if not exists public.badges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge text not null check (badge in ('pionero', 'reclutador1', 'reclutador3', 'reclutador5')),
  earned_at timestamptz not null default now(),
  primary key (user_id, badge)
);
alter table public.badges enable row level security;
drop policy if exists "insignias públicas" on public.badges;
create policy "insignias públicas" on public.badges for select using (true);
grant select on public.badges to anon, authenticated;

-- ───────────── Inscripción prioritaria ─────────────
alter table public.tournaments add column if not exists priority_hours int not null default 0 check (priority_hours in (0, 24, 48));
alter table public.tournaments add column if not exists registration_opened_at timestamptz;
update public.tournaments set registration_opened_at = created_at
  where registration_opened_at is null and status not in ('draft', 'pending_approval');

create or replace function public._mark_registration_open()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'registration' and new.registration_opened_at is null then new.registration_opened_at := now(); end if;
  return new;
end $$;
drop trigger if exists mark_registration_open on public.tournaments;
create trigger mark_registration_open before insert or update of status on public.tournaments
  for each row execute function public._mark_registration_open();

-- ───────────── Funciones internas ─────────────
create or replace function public._new_invite_code()
returns text language plpgsql volatile set search_path = '' as $$
declare alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from public.invite_codes where code = c);
  end loop;
  return c;
end $$;

create or replace function public._active_referrals(p_user uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.referrals where referrer_id = p_user and qualified_at is not null
$$;

create or replace function public._badge_name(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'pionero' then 'Pionero' when 'reclutador1' then 'Reclutador I'
                when 'reclutador3' then 'Reclutador II' when 'reclutador5' then 'Reclutador III' else p end
$$;

-- Da una insignia (una sola vez). Devuelve true si es nueva.
create or replace function public._grant_badge(p_user uuid, p_badge text, p_notify boolean default true)
returns boolean language plpgsql security definer set search_path = '' as $$
declare k int;
begin
  insert into public.badges (user_id, badge) values (p_user, p_badge) on conflict do nothing;
  get diagnostics k = row_count;
  if k > 0 and p_notify then
    perform public._notify(p_user, 'insignia', 'Nueva insignia: ' || public._badge_name(p_badge),
      case when p_badge = 'pionero' then 'Terminaste un torneo en los primeros días de Reta. Esta insignia ya no se podrá ganar después del 31 de diciembre.'
           else 'Tus amigos invitados ya juegan en Reta. Gracias por traerlos.' end,
      '/invitar');
  end if;
  return k > 0;
end $$;

-- Al terminar un torneo: Pionero para quien lo terminó y, si alguien lo invitó, ese amigo cuenta como activo.
create or replace function public._referrals_for_tournament(p_tournament uuid, p_notify boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; ref public.referrals; n int; who text;
begin
  for r in
    select g.user_id from public.registrations g
    where g.tournament_id = p_tournament and g.user_id is not null and g.status in ('checked_in', 'registered')
      and exists (select 1 from public.results x where x.registration_id = g.id)
  loop
    if now() < timestamptz '2027-01-01 06:00:00+00' then perform public._grant_badge(r.user_id, 'pionero', p_notify); end if;
    update public.referrals set qualified_at = now(), qualified_tournament = p_tournament
      where referred_id = r.user_id and qualified_at is null
      returning * into ref;
    if found then
      n := public._active_referrals(ref.referrer_id);
      select username::text into who from public.profiles where id = r.user_id;
      if p_notify then
        perform public._notify(ref.referrer_id, 'insignia', who || ' terminó su primer torneo',
          'Ya cuenta como amigo activo. Llevas ' || n || case when n = 1 then ' amigo activo.' else ' amigos activos.' end, '/invitar');
      end if;
      if n >= 1 then perform public._grant_badge(ref.referrer_id, 'reclutador1', p_notify); end if;
      if n >= 3 then perform public._grant_badge(ref.referrer_id, 'reclutador3', p_notify); end if;
      if n >= 5 then perform public._grant_badge(ref.referrer_id, 'reclutador5', p_notify); end if;
    end if;
  end loop;
end $$;

create or replace function public._referrals_on_finish()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public._referrals_for_tournament(new.id);
  exception when others then
    raise warning 'invitaciones al terminar falló: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists referrals_on_finish on public.tournaments;
create trigger referrals_on_finish after update of status on public.tournaments
  for each row when (new.status = 'finished' and old.status is distinct from 'finished')
  execute function public._referrals_on_finish();

-- ───────────── Inscripción: prioridad ─────────────
create or replace function public._check_can_register(p_uid uuid, t public.tournaments)
returns void language plpgsql stable security definer set search_path = '' as $$
declare until timestamptz;
begin
  if t.status <> 'registration' then raise exception 'La inscripción no está abierta.'; end if;
  if t.starts_at <= now() and t.pace->>'kind' = 'en_vivo' then raise exception 'El torneo ya empezó.'; end if;
  if exists (select 1 from public.sanctions where user_id = p_uid and suspended_until > now()) then
    raise exception 'Tu cuenta está suspendida para torneos hasta el %.',
      to_char((select max(suspended_until) from public.sanctions where user_id = p_uid), 'DD/MM');
  end if;
  if public._rank_index(public._user_pr(p_uid)) < t.min_rank then raise exception 'Este torneo pide un rango más alto.'; end if;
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
end $$;

-- ───────────── Campos del torneo: prioridad ─────────────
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
  if t.format = 'swiss' then t.top_cut := 0; end if;
  if t.format = 'single_elim' then t.swiss_rounds := 0; t.top_cut := 0; end if;
  -- En grupos, las rondas de la fase salen de cuántos llegan: se fijan al empezar.
  if t.format = 'groups' then t.top_cut := 0; t.swiss_rounds := 0; end if;
  t.pace := public._complete_sessions(t.pace, public._planned_rounds(t));
  return t;
end $$;

-- ───────────── Acciones del jugador ─────────────

-- Mi código (se crea la primera vez).
create or replace function public.my_invite_code()
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); c text;
begin
  select code into c from public.invite_codes where user_id = uid;
  if c is null then
    c := public._new_invite_code();
    insert into public.invite_codes (user_id, code) values (uid, c) on conflict (user_id) do nothing;
    select code into c from public.invite_codes where user_id = uid;
  end if;
  return c;
end $$;

-- Poner el código de quien me invitó. Devuelve su usuario.
create or replace function public.claim_referral(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); v_code text; inviter uuid; who text; joined timestamptz;
begin
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  if v_code !~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$' then raise exception 'Ese código no es válido. Son 6 letras y números.'; end if;
  if exists (select 1 from public.referrals where referred_id = uid) then raise exception 'Ya tienes registrado quién te invitó.'; end if;
  select created_at into joined from public.profiles where id = uid;
  if joined < now() - interval '7 days' then raise exception 'El código de invitación se pone en los primeros 7 días de tu cuenta.'; end if;
  if exists (select 1 from public.results x join public.registrations g on g.id = x.registration_id
             where g.user_id = uid and g.status in ('checked_in', 'registered')) then
    raise exception 'El código se pone antes de terminar tu primer torneo.';
  end if;
  select i.user_id, p.username::text into inviter, who from public.invite_codes i join public.profiles p on p.id = i.user_id
    where i.code = v_code and p.deleting_at is null;
  if inviter is null then raise exception 'No encontramos ese código. Revísalo con quien te invitó.'; end if;
  if inviter = uid then raise exception 'Ese es tu propio código.'; end if;
  if exists (select 1 from public.referrals where referrer_id = uid and referred_id = inviter) then
    raise exception 'No pueden invitarse el uno al otro.';
  end if;
  insert into public.referrals (referred_id, referrer_id) values (uid, inviter);
  perform public._notify(inviter, 'insignia', (select username::text from public.profiles where id = uid) || ' se unió con tu invitación',
    'Cuenta como amigo activo cuando termine su primer torneo.', '/invitar');
  return who;
end $$;

-- Todo lo de la pantalla "Invita amigos".
create or replace function public.my_referrals()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me(); joined timestamptz; played boolean;
begin
  select created_at into joined from public.profiles where id = uid;
  played := exists (select 1 from public.results x join public.registrations g on g.id = x.registration_id
                    where g.user_id = uid and g.status in ('checked_in', 'registered'));
  return jsonb_build_object(
    'code', public.my_invite_code(),
    'active', public._active_referrals(uid),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('username', p.username::text, 'joined', r.created_at, 'active', r.qualified_at is not null)
                                  order by r.qualified_at desc nulls last, r.created_at desc)
                         from public.referrals r join public.profiles p on p.id = r.referred_id
                         where r.referrer_id = uid and p.deleting_at is null), '[]'::jsonb),
    'badges', coalesce((select jsonb_agg(badge order by earned_at) from public.badges where user_id = uid), '[]'::jsonb),
    'invited_by', (select p.username::text from public.referrals r join public.profiles p on p.id = r.referrer_id where r.referred_id = uid),
    'can_claim', not exists (select 1 from public.referrals where referred_id = uid) and joined >= now() - interval '7 days' and not played
  );
end $$;

-- Ranking de reclutadores en un periodo (amigos que terminaron su primer torneo dentro del periodo). Solo usuarios públicos.
create or replace function public.recruiter_ranking(p_from timestamptz, p_to timestamptz, p_limit int default 10)
returns table (username text, active int)
language sql stable security definer set search_path = '' as $$
  select p.username::text, count(*)::int
  from public.referrals r join public.profiles p on p.id = r.referrer_id
  where r.qualified_at >= p_from and r.qualified_at < p_to and p.deleting_at is null and not p.is_private
  group by p.username order by count(*) desc, min(r.qualified_at) limit least(greatest(p_limit, 1), 50)
$$;

-- Quién es dueño de un código (para "Te invitó X" antes de tener cuenta). Solo el usuario.
create or replace function public.invite_owner(p_code text)
returns text language sql stable security definer set search_path = '' as $$
  select p.username::text from public.invite_codes i join public.profiles p on p.id = i.user_id
  where i.code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) and p.deleting_at is null
$$;

-- Insignias de cualquier perfil (para mostrarlas).
create or replace function public.user_badges(p_user uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(badge order by earned_at), '{}') from public.badges where user_id = p_user
$$;

revoke execute on function public._new_invite_code(), public._active_referrals(uuid), public._grant_badge(uuid, text, boolean),
  public._referrals_for_tournament(uuid, boolean), public._referrals_on_finish(), public._mark_registration_open() from public, anon, authenticated;
revoke execute on function public.my_invite_code(), public.claim_referral(text), public.my_referrals(),
  public.recruiter_ranking(timestamptz, timestamptz, int) from public, anon;
grant execute on function public.my_invite_code(), public.claim_referral(text), public.my_referrals(),
  public.recruiter_ranking(timestamptz, timestamptz, int) to authenticated;
grant execute on function public.user_badges(uuid), public.invite_owner(text) to anon, authenticated;

-- Torneos que ya terminaron: Pionero para quienes los terminaron (sin aviso).
do $$
declare t uuid;
begin
  for t in select id from public.tournaments where status = 'finished' loop
    perform public._referrals_for_tournament(t, false);
  end loop;
end $$;
