-- Ventana de recompensas: al terminar un torneo (o al ganar una insignia) la app muestra una vez lo que ganaste:
-- lugar, PR, medallas, insignias y premio. Cada insignia nueva siempre manda aviso.

alter table public.results add column if not exists seen_at timestamptz;
-- Resultados viejos no se vuelven a mostrar; los de la última semana sí.
update public.results set seen_at = now() where seen_at is null and created_at < now() - interval '7 days';

alter table public.badges add column if not exists tournament_id uuid references public.tournaments (id) on delete set null;
alter table public.badges add column if not exists seen_at timestamptz;

-- Da una insignia una sola vez y avisa siempre. p_tournament: el torneo donde se ganó (Pionero).
drop function if exists public._grant_badge(uuid, text, boolean);
create or replace function public._grant_badge(p_user uuid, p_badge text, p_notify boolean default true, p_tournament uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare k int;
begin
  insert into public.badges (user_id, badge, tournament_id) values (p_user, p_badge, p_tournament) on conflict do nothing;
  get diagnostics k = row_count;
  if k > 0 and p_notify then
    perform public._notify(p_user, 'insignia', 'Nueva insignia: ' || public._badge_name(p_badge),
      case when p_badge = 'pionero' then 'Terminaste un torneo en los primeros días de Reta. Esta insignia ya no se podrá ganar después del 31 de diciembre.'
           else 'Tus amigos invitados ya juegan en Reta. Gracias por traerlos.' end,
      '/invitar');
  end if;
  return k > 0;
end $$;

create or replace function public._referrals_for_tournament(p_tournament uuid, p_notify boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; ref public.referrals; n int; who text;
begin
  for r in
    select g.user_id from public.registrations g
    where g.tournament_id = p_tournament and g.user_id is not null and g.status in ('checked_in', 'registered')
      and exists (select 1 from public.results x where x.registration_id = g.id)
  loop
    if now() < timestamptz '2027-01-01 06:00:00+00' then perform public._grant_badge(r.user_id, 'pionero', p_notify, p_tournament); end if;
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

-- Insignias que ya se dieron sin aviso: se liga el torneo donde se ganaron y se avisa ahora.
update public.badges b set tournament_id = (
  select x.tournament_id from public.results x join public.registrations g on g.id = x.registration_id
  join public.tournaments t on t.id = x.tournament_id
  where g.user_id = b.user_id and g.status in ('checked_in', 'registered') and t.status = 'finished'
  order by x.created_at limit 1)
where b.badge = 'pionero' and b.tournament_id is null;
insert into public.notifications (user_id, kind, title, body, link)
select b.user_id, 'insignia', 'Nueva insignia: ' || public._badge_name(b.badge),
  case when b.badge = 'pionero' then 'Terminaste un torneo en los primeros días de Reta. Esta insignia ya no se podrá ganar después del 31 de diciembre.'
       else 'Tus amigos invitados ya juegan en Reta. Gracias por traerlos.' end, '/invitar'
from public.badges b
where not exists (select 1 from public.notifications n where n.user_id = b.user_id and n.title = 'Nueva insignia: ' || public._badge_name(b.badge));

-- Lo que la ventana debe mostrar: el resultado más reciente sin ver (última semana) y las insignias sin ver.
create or replace function public.my_unseen_rewards()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public._me(); res jsonb; b jsonb;
begin
  select jsonb_build_object(
      'tournament_id', t.id, 'name', t.name, 'code', t.code, 'placement', x.placement, 'pr_delta', x.pr_delta,
      'wins', x.wins, 'losses', x.losses, 'draws', x.draws, 'new_medals', coalesce(to_jsonb(x.new_medals), '[]'::jsonb),
      'players', (select count(*) from public.results y where y.tournament_id = t.id),
      'prize', exists (select 1 from public.prize_awards a where a.tournament_id = t.id and a.user_id = uid))
    into res
  from public.results x join public.tournaments t on t.id = x.tournament_id
  where x.user_id = uid and x.seen_at is null and x.created_at > now() - interval '7 days' and t.status = 'finished'
  order by x.created_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('badge', badge, 'tournament_id', tournament_id) order by earned_at), '[]'::jsonb)
    into b from public.badges where user_id = uid and seen_at is null;
  if res is null and jsonb_array_length(b) = 0 then return null; end if;
  return jsonb_build_object('result', res, 'badges', b);
end $$;

-- Cerrar la ventana: lo mostrado ya no vuelve a salir.
create or replace function public.mark_rewards_seen()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._me();
begin
  update public.results set seen_at = now() where user_id = uid and seen_at is null;
  update public.badges set seen_at = now() where user_id = uid and seen_at is null;
end $$;

-- Insignias ganadas en un torneo (para la pantalla de resultado).
create or replace function public.my_tournament_badges(p_tournament uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(badge order by earned_at), '{}') from public.badges where user_id = public._me() and tournament_id = p_tournament
$$;

revoke execute on function public._grant_badge(uuid, text, boolean, uuid) from public, anon, authenticated;
revoke execute on function public.my_unseen_rewards(), public.mark_rewards_seen(), public.my_tournament_badges(uuid) from public, anon;
grant execute on function public.my_unseen_rewards(), public.mark_rewards_seen(), public.my_tournament_badges(uuid) to authenticated;
