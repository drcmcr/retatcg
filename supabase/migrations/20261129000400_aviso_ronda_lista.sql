-- Aviso al staff cuando todas las mesas de la ronda activa quedan confirmadas:
-- en vivo y por jornadas la siguiente ronda la abre el organizador, así que tiene que enterarse.
-- Sale una sola vez por ronda. El trigger avisa al instante; el cron cubre confirmaciones simultáneas.

alter table public.rounds add column if not exists ready_notified_at timestamptz;

create or replace function public._notify_round_ready(p_round uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.rounds; t public.tournaments; tables int; nxt text; body text;
begin
  update public.rounds set ready_notified_at = now()
   where id = p_round and status in ('active', 'paused') and ready_notified_at is null
     and not exists (select 1 from public.matches m where m.round_id = p_round and m.status <> 'confirmed')
  returning * into r;
  if not found then return false; end if;
  select * into t from public.tournaments where id = r.tournament_id;
  if t.status <> 'running' then return false; end if;
  select count(*) into tables from public.matches m where m.round_id = r.id and m.b is not null;
  nxt := case
    when r.stage = 'swiss' and r.number >= t.swiss_rounds then
      case when t.format = 'swiss_topcut' then 'Empieza el top cut' else 'Termina el torneo' end
    when r.stage = 'top' and tables <= 1 then 'Termina el torneo'
    else 'Empareja la ronda ' || (r.number + 1) end;
  body := case when coalesce(t.pace->>'kind', 'en_vivo') = 'ventana'
    then 'Todas las mesas confirmaron. ' || nxt || ' desde el Panel o espera a que venza el plazo.'
    else 'Todas las mesas confirmaron. ' || nxt || ' desde el Panel; los jugadores están esperando.' end;
  perform public._notify_staff(t.id, 'Ronda ' || r.number || ' lista en ' || t.name, body, '/staff/torneo/' || t.id);
  return true;
end $$;
revoke execute on function public._notify_round_ready(uuid) from public, anon, authenticated;

create or replace function public._staff_on_match_confirmed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public._notify_round_ready(new.round_id);
  exception when others then
    raise warning 'aviso al staff (ronda lista) falló: %', sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public._staff_on_match_confirmed() from public, anon, authenticated;

drop trigger if exists staff_on_match_confirmed on public.matches;
create trigger staff_on_match_confirmed after update of status on public.matches
  for each row when (new.status = 'confirmed' and old.status is distinct from 'confirmed')
  execute function public._staff_on_match_confirmed();

-- Red de seguridad: revisa cada minuto las rondas activas sin aviso.
create or replace function public._round_ready_notices()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select ro.id from public.rounds ro join public.tournaments t on t.id = ro.tournament_id
           where ro.status in ('active', 'paused') and ro.ready_notified_at is null and t.status = 'running' loop
    if public._notify_round_ready(r.id) then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public._round_ready_notices() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('reta-ronda-lista', '* * * * *', 'select public._round_ready_notices()');
  end if;
end $$;
