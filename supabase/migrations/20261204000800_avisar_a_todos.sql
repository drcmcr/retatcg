-- "Avisar a todos": un superadmin anuncia un torneo con inscripción abierta a todas las cuentas que no están en él.
-- Una sola vez por torneo. Llega como aviso en la app (y al teléfono) y por correo, que respeta la baja de correos.

alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('bienvenida', 'mazo', 'hoy', 'boletin', 'checkin', 'anuncio'));

create table if not exists public.tournament_broadcasts (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now(),
  notified int not null,
  emailed int not null
);
alter table public.tournament_broadcasts enable row level security;  -- se lee solo con las funciones de abajo
revoke all on public.tournament_broadcasts from anon, authenticated;

-- A quién le llega: cuentas activas que no están inscritas ni son staff del torneo.
create or replace function public._broadcast_audience(p_tournament uuid)
returns table (user_id uuid, wants_mail boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, public._wants_tournament_mail(p.id)
  from public.profiles p
  where p.deleting_at is null
    and not exists (select 1 from public.registrations g where g.tournament_id = p_tournament and g.user_id = p.id
                    and g.status in ('registered', 'checked_in', 'waitlist', 'pending'))
    and not exists (select 1 from public.tournament_staff s where s.tournament_id = p_tournament and s.user_id = p.id)
$$;

-- Vista previa para el botón: a cuántos les llegaría y si ya se mandó.
create or replace function public.broadcast_preview(p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.tournament_broadcasts;
begin
  if not public.is_superadmin() then raise exception 'Solo un superadmin puede avisar a todos.'; end if;
  select * into b from public.tournament_broadcasts where tournament_id = p_tournament;
  return jsonb_build_object(
    'notify', (select count(*) from public._broadcast_audience(p_tournament)),
    'email', (select count(*) from public._broadcast_audience(p_tournament) a where a.wants_mail),
    'sent_at', b.sent_at, 'sent_notified', b.notified, 'sent_emailed', b.emailed);
end $$;

-- Mandar el anuncio (una vez por torneo).
create or replace function public.broadcast_tournament(p_tournament uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; a record; n int := 0; m int := 0; dia text;
begin
  if not public.is_superadmin() then raise exception 'Solo un superadmin puede avisar a todos.'; end if;
  select * into t from public.tournaments where id = p_tournament for update;
  if not found then raise exception 'Ese torneo no existe.'; end if;
  if t.status <> 'registration' then raise exception 'Solo se avisa de torneos con la inscripción abierta.'; end if;
  if t.invite_only then raise exception 'Este torneo es con invitación: no se anuncia a todos.'; end if;
  if exists (select 1 from public.tournament_broadcasts where tournament_id = t.id) then raise exception 'Ya se avisó de este torneo.'; end if;
  dia := to_char(t.starts_at at time zone 'America/Mexico_City', 'DD/MM') || ' a las ' || to_char(t.starts_at at time zone 'America/Mexico_City', 'HH24:MI');
  for a in select * from public._broadcast_audience(t.id) loop
    perform public._notify(a.user_id, 'torneo', 'Nuevo torneo: ' || t.name,
      'Empieza el ' || dia || '. La inscripción ya está abierta: apártate tu lugar.', '/torneo/' || t.code);
    n := n + 1;
    if a.wants_mail then
      insert into public.email_outbox (user_id, kind, ref) values (a.user_id, 'anuncio', t.id::text) on conflict (user_id, kind, ref) do nothing;
      m := m + 1;
    end if;
  end loop;
  insert into public.tournament_broadcasts (tournament_id, sent_by, notified, emailed) values (t.id, public._me(), n, m);
  perform public._audit(t.id, 'Avisó a todos del torneo', jsonb_build_object('avisos', n, 'correos', m));
  return jsonb_build_object('notified', n, 'emailed', m);
end $$;

revoke execute on function public._broadcast_audience(uuid) from public, anon, authenticated;
revoke execute on function public.broadcast_preview(uuid), public.broadcast_tournament(uuid) from public, anon;
grant execute on function public.broadcast_preview(uuid), public.broadcast_tournament(uuid) to authenticated;
