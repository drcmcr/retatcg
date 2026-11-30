-- Fotos de los premios: el organizador puede subir hasta 3 por premio (p. ej. la captura de las cartas a elegir).
-- Almacenamiento privado "premios": cada quien sube en su carpeta (<usuario>/…); las ven solo usuarios con sesión
-- (la app genera enlaces temporales). Mismo trato que las capturas de mazo: no son públicas ni van en tarjetas para compartir.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('premios', 'premios', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "subir fotos de premios" on storage.objects;
create policy "subir fotos de premios" on storage.objects for insert to authenticated
  with check (bucket_id = 'premios' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (public.is_organizer() or exists (select 1 from public.tournament_staff s where s.user_id = (select auth.uid()))));
drop policy if exists "ver fotos de premios" on storage.objects;
create policy "ver fotos de premios" on storage.objects for select to authenticated
  using (bucket_id = 'premios');
drop policy if exists "borrar mis fotos de premios" on storage.objects;
create policy "borrar mis fotos de premios" on storage.objects for delete to authenticated
  using (bucket_id = 'premios' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function public._check_tournament(t public.tournaments)
returns void language plpgsql stable set search_path = '' as $$
declare x jsonb; o text; n int; arch jsonb;
begin
  if t.pace->>'kind' not in ('en_vivo', 'jornadas', 'ventana') then raise exception 'Elige un ritmo válido.'; end if;
  if t.pace->>'kind' = 'ventana' and coalesce((t.pace->>'windowHours')::int, 0) not in (24, 48) then
    raise exception 'El plazo por ronda es de 24 o 48 horas.';
  end if;
  if t.pace->>'kind' = 'jornadas' and jsonb_array_length(coalesce(t.pace->'sessions', '[]')) = 0 then
    raise exception 'Agrega al menos una jornada.';
  end if;
  perform public._check_sessions(t.pace);
  if t.format in ('swiss_topcut', 'swiss') and t.swiss_rounds < 1 then raise exception 'Elige cuántas rondas suizas.'; end if;
  if t.format = 'swiss_topcut' and t.top_cut < 2 then raise exception 'Elige el tamaño del top cut.'; end if;
  if t.format = 'groups' then
    if t.group_count not between 2 and 8 then raise exception 'Elige de 2 a 8 grupos.'; end if;
    if t.group_advance not between 1 and 4 then raise exception 'Pasan de 1 a 4 por grupo.'; end if;
    if t.capacity < t.group_count * 3 then raise exception 'Con % grupos el cupo debe ser de al menos % jugadores.', t.group_count, t.group_count * 3; end if;
  end if;
  -- Premios: lista corta y cerrada; el detalle es texto libre corto.
  if jsonb_typeof(t.prize_list) <> 'array' or jsonb_array_length(t.prize_list) > 12 then
    raise exception 'Puedes poner hasta 12 premios.';
  end if;
  for x in select * from jsonb_array_elements(t.prize_list) loop
    if coalesce(x->>'place', '') not in ('1', '2', '3', 'top4', 'top8', 'todos', 'mencion') then raise exception 'Elige para qué lugar es cada premio.'; end if;
    if coalesce(x->>'kind', '') not in ('carta', 'pase', 'dinero', 'fisico', 'otro') then raise exception 'Elige el tipo de cada premio.'; end if;
    if length(trim(coalesce(x->>'detail', ''))) not between 1 and 80 then raise exception 'Describe cada premio en 80 caracteres o menos.'; end if;
    perform public._require_clean(x->>'detail', 'texto', 'El detalle de un premio');
    if coalesce(x->>'choice', 'none') not in ('none', 'lista', 'libre') then raise exception 'Elige cómo se escoge cada premio.'; end if;
    -- Fotos del premio (opcional): hasta 3, subidas al almacenamiento "premios" (<usuario>/<archivo>).
    if x ? 'images' then
      if jsonb_typeof(x->'images') <> 'array' or jsonb_array_length(x->'images') > 3 then raise exception 'Cada premio admite hasta 3 fotos.'; end if;
      for o in select * from jsonb_array_elements_text(x->'images') loop
        if o !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' then raise exception 'Una foto de premio no es válida; vuelve a subirla.'; end if;
      end loop;
    end if;
    if x->>'choice' = 'lista' then
      n := jsonb_array_length(coalesce(x->'options', '[]'));
      if n not between 2 and 12 then raise exception 'Un premio "a elegir de una lista" necesita de 2 a 12 opciones.'; end if;
      for o in select * from jsonb_array_elements_text(x->'options') loop
        if length(trim(o)) not between 1 and 60 then raise exception 'Cada opción de premio debe tener de 1 a 60 caracteres.'; end if;
        perform public._require_clean(o, 'texto', 'Una opción de premio');
      end loop;
    end if;
  end loop;
  -- Mazos permitidos.
  arch := coalesce(t.restrictions->'allowedArchetypes', '[]');
  if jsonb_typeof(arch) <> 'array' then raise exception 'La lista de mazos permitidos no es válida.'; end if;
  n := jsonb_array_length(arch);
  if n = 1 then raise exception 'Una lista de mazos permitidos necesita al menos 2 mazos.'; end if;
  if n > 40 then raise exception 'La lista de mazos permitidos admite hasta 40.'; end if;
  for o in select * from jsonb_array_elements_text(arch) loop
    if length(public._norm_archetype(o)) < 2 or length(trim(o)) > 40 then raise exception 'Cada mazo de la lista debe tener de 2 a 40 caracteres.'; end if;
    perform public._require_clean(o, 'texto', 'La lista de mazos permitidos');
  end loop;
  if (select count(distinct public._norm_archetype(v)) from jsonb_array_elements_text(arch) v) <> n then
    raise exception 'Hay mazos repetidos en la lista de permitidos.';
  end if;
  -- Nombres y textos públicos.
  perform public._require_clean(t.name, 'torneo', 'El nombre del torneo');
  perform public._require_clean(t.club, 'club', 'El nombre del club');
  perform public._require_clean(t.prizes, 'texto', 'La entrega de premios');
  perform public._require_clean(t.notes, 'texto', 'Las notas');
end $$;
