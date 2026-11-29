-- Reta · correos recurrentes: recordatorio de mazo, "hoy hay torneo" y boletín semanal, con baja en un toque.
-- La base decide a quién y cuándo (cola email_outbox); la función "mail" arma el correo con datos frescos al enviar.

-- Cola: un mismo tipo puede repetirse con distinta referencia (torneo y ventana, día, semana).
alter table public.email_outbox add column if not exists ref text not null default '';
alter table public.email_outbox drop constraint if exists email_outbox_user_id_kind_key;
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin'));
create unique index if not exists email_outbox_user_kind_ref on public.email_outbox (user_id, kind, ref);

-- El disparador de bienvenida usaba la restricción anterior.
create or replace function public._queue_welcome()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.email_outbox (user_id, kind, ref, send_after) values (new.id, 'bienvenida', '', now() + interval '3 minutes')
  on conflict (user_id, kind, ref) do nothing;
  return new;
end $$;

-- Baja de correos promocionales sin iniciar sesión: cada cuenta tiene su token.
alter table public.profile_private add column if not exists email_token uuid not null default gen_random_uuid();
create unique index if not exists profile_private_email_token on public.profile_private (email_token);

-- Correos de torneos (hoy y boletín): activados salvo que la persona los apague.
create or replace function public._wants_tournament_mail(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (pp.notify->>'correos')::boolean is distinct from false from public.profile_private pp where pp.user_id = p_user), true)
$$;
revoke execute on function public._wants_tournament_mail(uuid) from public, anon, authenticated;

create or replace function public.unsubscribe_email(p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.profile_private set notify = notify || '{"correos": false}'::jsonb where email_token = p_token;
  get diagnostics n = row_count;
  -- Lo que ya estaba formado y no ha salido, ya no sale.
  update public.email_outbox o set status = 'skipped', last_error = 'se dio de baja'
  from public.profile_private pp
  where pp.email_token = p_token and o.user_id = pp.user_id and o.kind in ('hoy', 'boletin') and o.status = 'pending';
  return n > 0;
end $$;
revoke all on function public.unsubscribe_email(uuid) from public;
grant execute on function public.unsubscribe_email(uuid) to anon, authenticated;

-- Misma regla que la app: "libre" con restricciones se vuelve "por ronda".
create or replace function public._has_restrictions(r jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_array_length(coalesce(r->'allowedSets', '[]')) > 0 or r ? 'upToReleaseOrder'
    or jsonb_array_length(coalesce(r->'bannedCards', '[]')) > 0 or jsonb_array_length(coalesce(r->'limitedCards', '[]')) > 0
    or coalesce(r->'ex'->>'kind', 'permitidos') <> 'permitidos'
    or coalesce((r->>'onlyDiamondRarity')::boolean, false) or coalesce((r->>'noPromos')::boolean, false)
    or coalesce(r->>'monotype', '') <> '' or btrim(coalesce(r->>'freeText', '')) <> '', false)
$$;

-- ───────── Recordatorio de mazo: 24 h y 3 h antes, a quien tiene lugar y no lo ha subido ─────────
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
      and (t.deck_policy in ('fijo', 'por_ronda') or (t.deck_policy = 'libre' and public._has_restrictions(t.restrictions)))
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
revoke execute on function public._deck_reminders(timestamptz) from public, anon, authenticated;

-- ───────── Hoy hay torneo: a las 10:00 (hora de México) del día, a quien no está inscrito ─────────
create or replace function public._today_mails(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare today date := (p_now at time zone 'America/Mexico_City')::date; n int;
begin
  if (p_now at time zone 'America/Mexico_City')::time < time '10:00' then return 0; end if;
  insert into public.email_outbox (user_id, kind, ref)
  select distinct p.id, 'hoy', today::text
  from public.profiles p
  join public.tournaments t on t.status = 'registration'
    and (t.starts_at at time zone 'America/Mexico_City')::date = today
    and p_now < t.starts_at - make_interval(mins => t.checkin_minutes)
  where p.deleting_at is null and public._wants_tournament_mail(p.id)
    and not exists (select 1 from public.registrations g where g.tournament_id = t.id and g.user_id = p.id)
    and not exists (select 1 from public.tournament_staff s where s.tournament_id = t.id and s.user_id = p.id)
  on conflict (user_id, kind, ref) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public._today_mails(timestamptz) from public, anon, authenticated;

-- ───────── Boletín semanal: lunes 10:00 (hora de México), solo si hay torneos abiertos en 7 días ─────────
create or replace function public._weekly_digest(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare week text := to_char(p_now at time zone 'America/Mexico_City', 'IYYY-"S"IW'); n int;
begin
  if not exists (select 1 from public.tournaments t where t.status = 'registration'
                 and t.starts_at > p_now and t.starts_at <= p_now + interval '7 days') then return 0; end if;
  insert into public.email_outbox (user_id, kind, ref)
  select p.id, 'boletin', week from public.profiles p
  where p.deleting_at is null and public._wants_tournament_mail(p.id)
  on conflict (user_id, kind, ref) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public._weekly_digest(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-mazos', '* * * * *', 'select public._deck_reminders()');
    perform cron.schedule('reta-hoy', '*/10 * * * *', 'select public._today_mails()');
    perform cron.schedule('reta-boletin', '0 16 * * 1', 'select public._weekly_digest()');  -- 16:00 UTC = 10:00 en CDMX
  end if;
end $$;
