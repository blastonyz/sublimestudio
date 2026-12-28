-- Después de booking-limits-three.sql
begin;
do $$
begin
  perform slot from public.booking_limits limit 0;
end $$;

create table if not exists public.booking_bans (
  id uuid primary key default gen_random_uuid(),
  ip inet not null,
  user_agent text not null,
  created_at timestamptz not null default now(),
  unique(ip,user_agent)
);
alter table public.booking_bans enable row level security;
revoke all on public.booking_bans from public,anon,authenticated,service_role;
grant select,delete on public.booking_bans to service_role;

create or replace function public.ban_booking_origin(p_booking uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  origin public.booking_limits%rowtype;
begin
  select * into origin from public.booking_limits where booking_id=p_booking and expires_at>now();
  if not found then raise exception 'Registro vencido' using errcode='PT404'; end if;
  perform pg_advisory_xact_lock(74502,hashtext(host(origin.ip) || '/' || origin.user_agent));
  insert into public.booking_bans(ip,user_agent) values (origin.ip,origin.user_agent)
    on conflict do nothing;
end
$$;
revoke all on function public.ban_booking_origin(uuid) from public,anon,authenticated;
grant execute on function public.ban_booking_origin(uuid) to service_role;

create or replace function public.reserve_online(p_ip inet,p_agent text,p_booking jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  available_slot smallint;
  first_limit public.booking_limits%rowtype;
begin
  -- Se serializa la comprobación y la escritura para el mismo origen.
  perform pg_advisory_xact_lock(74502,hashtext(host(p_ip) || '/' || p_agent));
  if exists (select from public.booking_bans where ip=p_ip and user_agent=p_agent) then
    return jsonb_build_object('banned',true);
  end if;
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
notify pgrst, 'reload schema';
commit;
