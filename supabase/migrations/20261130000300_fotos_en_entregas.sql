-- Fotos en la entrega de premios: el staff puede subir la captura de las opciones al dar opciones a elegir
-- (por ejemplo, un premio que se definió después de terminar el torneo). Cada entrega guarda sus fotos;
-- al crearse copian las del premio del torneo.

create or replace function public._check_prize_images(p text[])
returns void language plpgsql immutable set search_path = '' as $$
declare o text;
begin
  if cardinality(p) > 3 then raise exception 'Cada premio admite hasta 3 fotos.'; end if;
  foreach o in array p loop
    if o !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' then raise exception 'Una foto de premio no es válida; vuelve a subirla.'; end if;
  end loop;
end $$;

alter table public.prize_awards add column if not exists images text[] not null default '{}';
alter table public.prize_awards drop constraint if exists prize_awards_images_max;
alter table public.prize_awards add constraint prize_awards_images_max check (cardinality(images) <= 3);

-- Entregas existentes: toman las fotos del premio del torneo.
update public.prize_awards a set images = array(select jsonb_array_elements_text(coalesce(t.prize_list->a.prize_idx->'images', '[]')))
from public.tournaments t where t.id = a.tournament_id and cardinality(a.images) = 0;

create or replace function public._create_prize_awards(p_tournament uuid, p_notify boolean default true)
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; x jsonb; idx int; n int := 0; k int; w record;
begin
  select * into t from public.tournaments where id = p_tournament;
  for x, idx in select e, i::int - 1 from jsonb_array_elements(t.prize_list) with ordinality as a(e, i) loop
    if x->>'place' = 'mencion' then continue; end if;
    insert into public.prize_awards (tournament_id, prize_idx, registration_id, user_id, placement, kind, detail, choice_mode, options, images)
    select t.id, idx, r.registration_id, r.user_id, r.placement, x->>'kind', trim(x->>'detail'),
           coalesce(x->>'choice', 'none'),
           case when x->>'choice' = 'lista' then array(select trim(o) from jsonb_array_elements_text(x->'options') o) else '{}'::text[] end,
           array(select jsonb_array_elements_text(coalesce(x->'images', '[]')))
    from public.results r
    where r.tournament_id = t.id and case x->>'place'
      when '1' then r.placement = 1 when '2' then r.placement = 2 when '3' then r.placement = 3
      when 'top4' then r.placement <= 4 when 'top8' then r.placement <= 8 when 'todos' then true else false end
    on conflict (tournament_id, prize_idx, registration_id) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  if p_notify and n > 0 then
    for w in select distinct on (user_id) user_id, choice_mode from public.prize_awards
             where tournament_id = t.id and user_id is not null order by user_id, (choice_mode <> 'none') desc loop
      perform public._notify(w.user_id, 'premio', 'Ganaste premio en ' || t.name,
        case when w.choice_mode <> 'none' then 'Tienes 24 horas para elegir tu premio. Después lo elige el organizador.'
             else 'El organizador te lo entrega en las próximas ' || t.prize_hours || ' horas. Aquí ves cómo va.' end,
        '/premios');
    end loop;
    perform public._notify_staff(t.id, 'Premios por entregar en ' || t.name,
      n || case when n = 1 then ' premio' else ' premios' end || ' por entregar en ' || t.prize_hours || ' horas. Ahí tienes el nombre en Pocket y el ID de amigo de cada ganador.',
      '/staff/torneo/' || t.id || '/premios');
  end if;
  return n;
end $$;

drop function if exists public.set_prize_options(bigint, text[]);
create or replace function public.set_prize_options(p_award bigint, p_options text[], p_images text[] default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.prize_awards; t public.tournaments; o text; opts text[];
begin
  select * into a from public.prize_awards where id = p_award for update;
  if not found then raise exception 'Ese premio no existe.'; end if;
  perform public._require_staff(a.tournament_id);
  if a.chosen_at is not null then raise exception 'El premio ya se eligió.'; end if;
  if a.delivered_at is not null then raise exception 'El premio ya se entregó.'; end if;
  opts := array(select btrim(x) from unnest(coalesce(p_options, '{}')) x where btrim(x) <> '');
  if cardinality(opts) not between 2 and 12 then raise exception 'Pon de 2 a 12 opciones.'; end if;
  foreach o in array opts loop
    if length(o) > 60 then raise exception 'Cada opción puede tener hasta 60 caracteres.'; end if;
    perform public._require_clean(o, 'texto', 'Una opción de premio');
  end loop;
  if p_images is not null then perform public._check_prize_images(p_images); end if;
  update public.prize_awards set choice_mode = 'lista', options = opts, images = coalesce(p_images, a.images), created_at = case when a.choice_mode = 'none' then now() else a.created_at end
  where id = a.id;
  select * into t from public.tournaments where id = a.tournament_id;
  if a.user_id is not null then
    perform public._notify(a.user_id, 'premio', 'Elige tu premio de ' || t.name,
      'Ya están las opciones de ' || a.detail || '. Tienes 24 horas para elegir.', '/premios');
  end if;
end $$;

drop function if exists public.staff_prize_awards(uuid);
create or replace function public.staff_prize_awards(p_tournament uuid)
returns table (id bigint, placement int, kind text, detail text, choice_mode text, options text[], choice text,
               chosen_at timestamptz, chosen_by_winner boolean, sent_at timestamptz, delivered_at timestamptz,
               received_at timestamptz, problem_at timestamptz, overdue_at timestamptz, case_id bigint, created_at timestamptz,
               username text, pocket_name text, friend_id text, is_guest boolean, images text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_staff(p_tournament);
  return query
    select a.id, a.placement, a.kind, a.detail, a.choice_mode, a.options, a.choice, a.chosen_at,
           a.chosen_by is not distinct from a.user_id, a.sent_at, a.delivered_at, a.received_at, a.problem_at, a.overdue_at,
           a.case_id, a.created_at, coalesce(p.username::text, g.guest_name), x.pocket_name, x.friend_id, a.user_id is null, a.images
    from public.prize_awards a
    join public.registrations g on g.id = a.registration_id
    left join public.profiles p on p.id = a.user_id
    left join public.profile_private x on x.user_id = a.user_id
    where a.tournament_id = p_tournament
    order by a.placement, a.prize_idx;
end $$;

revoke execute on function public._check_prize_images(text[]) from public, anon, authenticated;
revoke execute on function public.set_prize_options(bigint, text[], text[]) from public, anon;
revoke execute on function public.staff_prize_awards(uuid) from public, anon;
grant execute on function public.set_prize_options(bigint, text[], text[]), public.staff_prize_awards(uuid) to authenticated;
