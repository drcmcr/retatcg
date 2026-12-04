-- Recordatorio al staff para empezar el torneo (los torneos no arrancan solos). Para todos los torneos:
--   · 15 minutos antes: "En 15 minutos empieza…"
--   · A la hora de inicio: "Es hora de empezar…", con cuántos inscritos hay.
--   · Si a los 30 minutos sigue sin empezar: un último aviso.
-- Llega al organizador y a todo su staff (aviso en la app y notificación al teléfono). Corre cada minuto.

alter table public.tournaments add column if not exists start_soon_at timestamptz;
alter table public.tournaments add column if not exists start_reminded_at timestamptz;
alter table public.tournaments add column if not exists start_late_at timestamptz;

create or replace function public._start_reminders()
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; n int := 0; players int; hora text; link text;
begin
  -- Solo torneos con inscripción abierta cuya hora de inicio es reciente (no se avisa de torneos viejos).
  for t in select * from public.tournaments
           where status = 'registration' and starts_at > now() - interval '12 hours' and starts_at <= now() + interval '15 minutes'
             and (start_soon_at is null or start_reminded_at is null or start_late_at is null)
           for update skip locked loop
    hora := to_char(t.starts_at at time zone 'America/Mexico_City', 'HH24:MI');
    link := '/staff/torneo/' || t.id;
    select count(*) into players from public.registrations where tournament_id = t.id and status in ('registered', 'checked_in');

    if now() >= t.starts_at + interval '30 minutes' then
      if t.start_late_at is null then
        perform public._notify_staff(t.id, t.name || ' sigue sin empezar',
          'Era a las ' || hora || ' y hay ' || players || ' inscritos esperando. Abre el panel y toca Empezar.', link);
        update public.tournaments set start_late_at = now(), start_reminded_at = coalesce(start_reminded_at, now()), start_soon_at = coalesce(start_soon_at, now()) where id = t.id;
        n := n + 1;
      end if;
    elsif now() >= t.starts_at then
      if t.start_reminded_at is null then
        perform public._notify_staff(t.id, 'Es hora de empezar ' || t.name,
          'Hay ' || players || ' inscritos. Abre el panel del torneo y toca Empezar para lanzar la ronda 1.', link);
        update public.tournaments set start_reminded_at = now(), start_soon_at = coalesce(start_soon_at, now()) where id = t.id;
        n := n + 1;
      end if;
    elsif t.start_soon_at is null then
      perform public._notify_staff(t.id, 'En 15 minutos empieza ' || t.name,
        'A las ' || hora || ' te toca tocar Empezar en el panel del torneo. Van ' || players || ' inscritos.', link);
      update public.tournaments set start_soon_at = now() where id = t.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Si el torneo cambia de hora, los recordatorios vuelven a salir para la hora nueva.
create or replace function public._reset_start_reminders()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.start_soon_at := null; new.start_reminded_at := null; new.start_late_at := null;
  end if;
  return new;
end $$;
drop trigger if exists reset_start_reminders on public.tournaments;
create trigger reset_start_reminders before update of starts_at on public.tournaments
  for each row execute function public._reset_start_reminders();

revoke execute on function public._start_reminders(), public._reset_start_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-empezar', '* * * * *', 'select public._start_reminders()');
  end if;
end $$;
