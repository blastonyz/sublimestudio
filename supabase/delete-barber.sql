-- Aplicar después de barber-hours.sql.
begin;

alter table public.bookings
  alter column barber_id drop not null,
  add column former_barber_name text,
  add constraint unassigned_booking_has_history
    check (barber_id is not null or former_barber_name is not null);

-- Desvincular durante la baja no es una reprogramación. Las escrituras
-- directas, incluso con barber_id nulo, siguen pasando por el control habitual.
drop trigger check_booking on public.bookings;
create trigger check_booking before insert on public.bookings
  for each row execute function public.agenda_booking_guard();
create trigger check_booking_update before update on public.bookings
  for each row when (not (
    pg_trigger_depth() > 0 and old.barber_id is not null and new.barber_id is null
  )) execute function public.agenda_booking_guard();

create function public.detach_deleted_barber()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.is_primary then
    raise exception 'No se puede eliminar al barbero principal' using errcode='23514';
  end if;
  update public.user_roles set role='CUSTOMER', barber_id=null
    where barber_id=old.id and role='BARBER';
  update public.bookings set barber_id=null, former_barber_name=old.name
    where barber_id=old.id;
  return old;
end
$$;

revoke all on function public.detach_deleted_barber() from public,anon,authenticated;
create trigger detach_deleted_barber before delete on public.barbers
  for each row execute function public.detach_deleted_barber();

notify pgrst, 'reload schema';
commit;
