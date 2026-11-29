-- Reta · avisos al staff de lo que pasa en la inscripción: alguien entra, pide lugar, libera su lugar o sube su mazo.
-- Nunca bloquean la acción del jugador: si el aviso falla, la inscripción sigue.

create or replace function public._notify_staff(p_tournament uuid, p_title text, p_body text, p_link text, p_except uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  for s in select user_id from public.tournament_staff where tournament_id = p_tournament loop
    if p_except is null or s.user_id <> p_except then
      perform public._notify(s.user_id, 'staff', p_title, p_body, p_link);
    end if;
  end loop;
end $$;
revoke execute on function public._notify_staff(uuid, text, text, text, uuid) from public, anon, authenticated;

-- Inscripciones: solo lo que hace el propio jugador antes de empezar (lo que hace el staff ya lo sabe el staff).
create or replace function public._staff_on_registration()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; who text; was_active boolean; is_active boolean; taken int;
begin
  begin
    if new.user_id is null or new.user_id is distinct from (select auth.uid()) then return new; end if;
    select * into t from public.tournaments where id = new.tournament_id;
    if t.status <> 'registration' then return new; end if;
    was_active := tg_op = 'UPDATE' and old.status in ('registered', 'checked_in', 'waitlist');
    is_active := new.status in ('registered', 'waitlist');
    select username into who from public.profiles where id = new.user_id;
    if is_active and not was_active then
      taken := public._seats_taken(t.id);
      if new.status = 'waitlist' then
        perform public._notify_staff(t.id, 'Solicitud de lugar en ' || t.name,
          who || ' pidió lugar y está en lista de espera. Dale lugar en Inscritos antes del check-in.',
          '/staff/torneo/' || t.id || '/inscritos', new.user_id);
      else
        perform public._notify_staff(t.id, 'Nuevo inscrito en ' || t.name,
          who || ' ya tiene lugar (' || taken || ' de ' || t.capacity || ').',
          '/staff/torneo/' || t.id || '/inscritos', new.user_id);
      end if;
    elsif was_active and new.status = 'removed' then
      perform public._notify_staff(t.id, 'Baja en ' || t.name,
        who || ' liberó su lugar' || case when old.status = 'waitlist' then ' en la lista de espera.' else '.' end,
        '/staff/torneo/' || t.id || '/inscritos', new.user_id);
    end if;
  exception when others then
    raise warning 'aviso al staff (inscripción) falló: %', sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public._staff_on_registration() from public, anon, authenticated;

drop trigger if exists avisar_staff_inscripcion on public.registrations;
create trigger avisar_staff_inscripcion after insert or update of status on public.registrations
  for each row execute function public._staff_on_registration();

-- Mazos: cada vez que un jugador sube o cambia su mazo, queda por revisar.
create or replace function public._staff_on_deck()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; who text; uid uuid;
begin
  begin
    select g.user_id into uid from public.registrations g where g.id = new.registration_id;
    select * into t from public.tournaments where id = new.tournament_id;
    select username into who from public.profiles where id = uid;
    perform public._notify_staff(t.id, 'Mazo por revisar en ' || t.name,
      coalesce(who, 'Un jugador') || case when tg_op = 'UPDATE' then ' cambió su mazo: ' else ' subió su mazo: ' end || new.archetype || '.',
      '/staff/torneo/' || t.id || '/mazos?estado=unreviewed', uid);
  exception when others then
    raise warning 'aviso al staff (mazo) falló: %', sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public._staff_on_deck() from public, anon, authenticated;

drop trigger if exists avisar_staff_mazo on public.deck_declarations;
create trigger avisar_staff_mazo after insert or update of screenshot, archetype on public.deck_declarations
  for each row execute function public._staff_on_deck();
