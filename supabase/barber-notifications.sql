-- Ejecutar después de barber-access.sql, antes de publicar el panel.
begin;
alter table public.barbers add column if not exists notification_email text
  check (length(notification_email) between 3 and 254);

-- El navegador no puede consultar la dirección de destino.
create or replace function public.booking_recipient(p_booking uuid, p_barber uuid, p_date date, p_time text)
returns text language sql stable security definer set search_path = '' as $$
  select case when r.user_id is null then b.notification_email else u.email::text end
  from public.bookings t
  join public.barbers b on b.id=t.barber_id and b.active
  left join public.user_roles r on r.barber_id=b.id and r.role='BARBER'
  left join auth.users u on u.id=r.user_id and u.email_confirmed_at is not null
    and u.deleted_at is null and not u.is_anonymous
  where t.id=p_booking and t.status='confirmed' and t.barber_id=p_barber
    and t.date=p_date and t.time=p_time
$$;
revoke all on function public.booking_recipient(uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.booking_recipient(uuid,uuid,date,text) to service_role;
notify pgrst, 'reload schema';
commit;
