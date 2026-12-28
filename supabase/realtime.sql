-- Ejecutar una vez después de barber-access.sql. No publicar bookings.
begin;

drop policy if exists sublime_personal_alerts on realtime.messages;
create policy sublime_personal_alerts on realtime.messages
  for select to authenticated
  using (
    extension='broadcast' and topic=(select realtime.topic())
    and (select realtime.topic()) = 'agenda:' || (select auth.uid())::text
    and exists (
      select 1 from public.user_roles r
      where r.user_id=(select auth.uid()) and r.role in ('ADMIN','BARBER')
    )
  );

-- Enviar únicamente a los usuarios autorizados al momento de cada cambio.
-- El canal de un usuario revocado deja de recibir eventos aunque siga conectado.
create or replace function public.broadcast_booking_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text;
  current_barber uuid;
  previous_barber uuid;
  current_date_value date;
  current_time_value text;
  recipient record;
  removed boolean;
begin
  if tg_op='DELETE' then
    kind := 'deleted';
    current_barber := old.barber_id;
    current_date_value := old.date;
    current_time_value := old.time;
  else
    current_barber := new.barber_id;
    current_date_value := new.date;
    current_time_value := new.time;
    if tg_op='INSERT' then
      kind := case when new.status='confirmed' then 'created' else 'cancelled' end;
    else
      previous_barber := old.barber_id;
      kind := case
        when new.status='cancelled' and old.status<>'cancelled' then 'cancelled'
        when old.barber_id is distinct from new.barber_id then 'assigned'
        when old.status<>new.status then 'confirmed'
        when (old.date,old.time) is distinct from (new.date,new.time) then 'rescheduled'
        else 'refresh' end;
    end if;
  end if;

  for recipient in
    select r.user_id,r.role,r.barber_id
    from public.user_roles r left join public.barbers b on b.id=r.barber_id
    where r.role='ADMIN' or (r.role='BARBER' and b.active
      and r.barber_id in (current_barber,previous_barber))
  loop
    removed := recipient.role='BARBER' and recipient.barber_id is distinct from current_barber;
    perform realtime.send(
      jsonb_build_object(
        'kind',case when removed then 'removed' else kind end,
        'date',case when removed then old.date else current_date_value end,
        'time',case when removed then old.time else current_time_value end
      ), 'booking', 'agenda:' || recipient.user_id::text, true
    );
  end loop;
  return null;
exception when others then
  -- Una indisponibilidad de Realtime no debe revertir la reserva.
  raise warning 'Error al emitir cambio de turno (%)',sqlstate;
  return null;
end
$$;
revoke all on function public.broadcast_booking_change() from public,anon,authenticated;
drop trigger if exists broadcast_booking_change on public.bookings;
create trigger broadcast_booking_change after insert or update or delete on public.bookings
  for each row execute function public.broadcast_booking_change();

commit;
