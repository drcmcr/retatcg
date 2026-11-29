-- Reta · correo cuando abre el check-in, a quien tiene lugar y todavía no lo hace.
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin', 'checkin'));

create or replace function public._checkin_mails(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.email_outbox (user_id, kind, ref)
  select g.user_id, 'checkin', t.id::text
  from public.tournaments t
  join public.registrations g on g.tournament_id = t.id and g.status = 'registered' and g.user_id is not null
  where t.status = 'registration' and coalesce(t.pace->>'kind', 'en_vivo') <> 'ventana'
    and p_now >= t.starts_at - make_interval(mins => t.checkin_minutes)
    and p_now < t.starts_at - interval '5 minutes'
  on conflict (user_id, kind, ref) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public._checkin_mails(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-checkin-correo', '* * * * *', 'select public._checkin_mails()');
  end if;
end $$;
