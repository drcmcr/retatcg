-- Avisos de novedades de la plataforma a todas las cuentas (una sola vez por clave), con correo que respeta la baja.
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin', 'checkin', 'anuncio', 'mesa', 'formato', 'novedad'));

create table if not exists public.news_broadcasts (
  key text primary key,
  sent_at timestamptz not null default now(),
  notified int not null,
  emailed int not null
);
alter table public.news_broadcasts enable row level security;
revoke all on public.news_broadcasts from anon, authenticated;

-- Solo la corre el equipo desde la base (no hay botón): aviso en la app a todas las cuentas y correo a quien no se dio de baja.
create or replace function public._broadcast_news(p_key text, p_title text, p_body text, p_link text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a record; n int := 0; m int := 0;
begin
  if exists (select 1 from public.news_broadcasts where key = p_key) then raise exception 'Ese aviso ya se mandó.'; end if;
  for a in select p.id, public._wants_tournament_mail(p.id) as wants from public.profiles p where p.deleting_at is null loop
    perform public._notify(a.id, 'novedad', p_title, p_body, p_link);
    n := n + 1;
    if a.wants then
      insert into public.email_outbox (user_id, kind, ref) values (a.id, 'novedad', p_key) on conflict (user_id, kind, ref) do nothing;
      m := m + 1;
    end if;
  end loop;
  insert into public.news_broadcasts (key, notified, emailed) values (p_key, n, m);
  return jsonb_build_object('notified', n, 'emailed', m);
end $$;
revoke execute on function public._broadcast_news(text, text, text, text) from public, anon, authenticated;
