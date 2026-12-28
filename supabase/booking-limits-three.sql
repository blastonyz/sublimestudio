-- Aplicar una sola vez después de booking-limits.sql. Se conservan los cupos vigentes.
begin;
alter table public.booking_limits
  add column slot smallint not null default 1 check (slot between 1 and 3),
  drop constraint booking_limits_pkey,
  add primary key (ip,user_agent,slot);

-- Los intentos bloqueados con el umbral anterior ya no agotan el nuevo límite.
update public.booking_limits set blocked_at=null where blocked_at is not null;

create or replace function public.reserve_online(p_ip inet,p_agent text,p_booking jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  available_slot smallint;
  first_limit public.booking_limits%rowtype;
begin
  -- Se serializa la comprobación y la escritura para el mismo origen.
  perform pg_advisory_xact_lock(74502,hashtext(host(p_ip) || '/' || p_agent));
  delete from public.booking_limits where expires_at <= now();

  if exists (
    select from public.booking_limits l join public.bookings b on b.id=l.booking_id
    where l.ip=p_ip and l.user_agent=p_agent and b.status='confirmed'
      and b.barber_id=(p_booking->>'barber_id')::uuid and b.date=(p_booking->>'date')::date
      and b.time=p_booking->>'time' and b.service_id=(p_booking->>'service_id')::uuid
      and b.email=p_booking->>'email' and b.whatsapp=p_booking->>'whatsapp'
      and b.name=p_booking->>'name'
  ) then
    return jsonb_build_object('duplicate',true);
  end if;

  select n into available_slot from generate_series(1,3) n
  where not exists (
    select from public.booking_limits where ip=p_ip and user_agent=p_agent and slot=n
  ) order by n limit 1;

  if available_slot is null then
    select * into first_limit from public.booking_limits where ip=p_ip and user_agent=p_agent
      order by expires_at,slot limit 1;
    if first_limit.blocked_at is null then
      update public.booking_limits set blocked_at=now() where booking_id=first_limit.booking_id;
    end if;
    return jsonb_build_object('retry_after',greatest(1,ceil(extract(epoch from first_limit.expires_at-now()))));
  end if;

  insert into public.booking_limits(ip,user_agent,booking_id,slot)
    values (p_ip,p_agent,new_id,available_slot);

  insert into public.bookings(id,service_id,barber_id,date,time,name,email,whatsapp,status)
    values (new_id,(p_booking->>'service_id')::uuid,(p_booking->>'barber_id')::uuid,
      (p_booking->>'date')::date,p_booking->>'time',p_booking->>'name',p_booking->>'email',
      p_booking->>'whatsapp','confirmed');
  return jsonb_build_object('id',new_id);
end
$$;
commit;
