-- Modo mantenimiento: la app muestra "Estamos haciendo mejoras" mientras se aplican cambios.
-- Mientras dura, se pausan la automatización de torneos (rondas, plazos y confirmaciones automáticas)
-- y, al terminar, los relojes de las rondas abiertas se recorren lo que duró, para que nadie pierda tiempo.

create table if not exists public.platform_status (
  id int primary key default 1 check (id = 1),
  maintenance boolean not null default false,
  message text,
  until timestamptz,
  started_at timestamptz,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.platform_status (id) values (1) on conflict do nothing;
alter table public.platform_status enable row level security;
revoke all on public.platform_status from anon, authenticated;

create or replace function public._in_maintenance()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select maintenance from public.platform_status where id = 1), false)
$$;

-- Lo que ve cualquiera (también sin cuenta): si está en mantenimiento, el mensaje y la hora estimada.
create or replace function public.maintenance_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', s.maintenance, 'message', s.message, 'until', s.until)
  from public.platform_status s where s.id = 1
$$;
grant execute on function public.maintenance_status() to anon, authenticated;

-- Encender o apagar (el equipo desde la base o un superadmin desde Plataforma).
create or replace function public._set_maintenance(p_on boolean, p_message text, p_minutes int, p_by uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.platform_status; lost interval; n int := 0;
begin
  select * into s from public.platform_status where id = 1 for update;
  if p_on then
    if p_minutes is not null and p_minutes not between 5 and 240 then raise exception 'El mantenimiento dura de 5 a 240 minutos.'; end if;
    update public.platform_status set maintenance = true, message = nullif(trim(coalesce(p_message, '')), ''),
      until = case when p_minutes is null then null else now() + make_interval(mins => p_minutes) end,
      started_at = case when s.maintenance then s.started_at else now() end, updated_by = p_by, updated_at = now()
    where id = 1;
  else
    if not s.maintenance then return jsonb_build_object('on', false, 'shifted', 0); end if;
    lost := now() - coalesce(s.started_at, now());
    -- Los relojes de rondas abiertas, las respuestas pendientes y las confirmaciones automáticas se recorren lo que duró.
    update public.rounds r set ends_at = r.ends_at + lost
    from public.tournaments t where t.id = r.tournament_id and t.status = 'running' and r.status <> 'closed' and r.ends_at is not null;
    get diagnostics n = row_count;
    update public.matches m set answers_due_at = m.answers_due_at + lost
    where m.status = 'disputed' and m.answers_due_at is not null;
    update public.matches m set reported_at = m.reported_at + lost where m.status = 'reported' and m.reported_at is not null;
    update public.platform_status set maintenance = false, until = null, started_at = null, updated_by = p_by, updated_at = now() where id = 1;
  end if;
  insert into public.audit_log (tournament_id, actor, action, detail)
  values (null, p_by, case when p_on then 'Activó el mantenimiento' else 'Terminó el mantenimiento' end,
          jsonb_build_object('mensaje', p_message, 'minutos', p_minutes, 'rondas_recorridas', n, 'duracion', lost::text));
  return jsonb_build_object('on', p_on, 'shifted', n);
end $$;
revoke execute on function public._set_maintenance(boolean, text, int, uuid) from public, anon, authenticated;

create or replace function public.set_maintenance(p_on boolean, p_message text default null, p_minutes int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public._set_maintenance(p_on, p_message, p_minutes, public._require_superadmin());
end $$;
revoke execute on function public.set_maintenance(boolean, text, int) from public, anon;
grant execute on function public.set_maintenance(boolean, text, int) to authenticated;

-- Pausa de la automatización mientras dura.
CREATE OR REPLACE FUNCTION public._call_core(p_body jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare url text;
begin
  -- En mantenimiento no avanzan rondas ni vencen plazos.
  if p_body->>'action' = 'tick' and public._in_maintenance() then return; end if;
  select value into url from private.config where key = 'functions_url';
  if url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 20000)'
    using url || '/core', p_body, '{"Content-Type":"application/json"}'::jsonb;
end $function$;

CREATE OR REPLACE FUNCTION public._auto_confirm()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m record; n int := 0;
begin
  -- En mantenimiento el rival no puede revisar el marcador: no se confirma solo.
  if public._in_maintenance() then return 0; end if;
  for m in
    select mm.id, mm.tournament_id, mm.reported_by from public.matches mm
    join public.tournaments t on t.id = mm.tournament_id
    where mm.status = 'reported'
      and mm.reported_at + make_interval(mins => coalesce(t.confirm_minutes, case when t.pace->>'kind' = 'ventana' then 60 else 5 end)) < now()
    for update of mm skip locked
  loop
    insert into public.match_events (match_id, kind, data) values (m.id, 'confirmación automática', '{}');
    perform public._confirm(m.id, 'auto');
    n := n + 1;
  end loop;
  return n;
end $function$;
