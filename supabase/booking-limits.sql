-- Aplicar después de multibarber.sql. Solo el servidor accede al origen.
begin;
create table if not exists public.booking_limits (
  ip inet not null,
  user_agent text not null check (octet_length(user_agent) between 1 and 2048),
  booking_id uuid not null unique,
  reserved_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '168 hours',
  blocked_at timestamptz,
  primary key(ip,user_agent)
);
create index if not exists booking_limits_expiry on public.booking_limits(expires_at);
alter table public.booking_limits enable row level security;
revoke all on public.booking_limits from public,anon,authenticated,service_role;
grant select,delete on public.booking_limits to service_role;

-- El índice único serializa solicitudes simultáneas de la misma combinación.
-- Si falla la escritura del turno se revierte también la toma del cupo.
create or replace function public.reserve_online(p_ip inet,p_agent text,p_booking jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  entry public.booking_limits%rowtype;
begin
  delete from public.booking_limits where expires_at <= now();
  insert into public.booking_limits as current_limit(ip,user_agent,booking_id)
  values (p_ip,p_agent,new_id)
  on conflict (ip,user_agent) do update set booking_id=current_limit.booking_id
  returning * into entry;

  if entry.booking_id <> new_id then
    -- Un doble clic o reenvío del mismo formulario no agrega un bloqueo.
    if exists (
      select from public.bookings b where b.id=entry.booking_id and b.status='confirmed'
        and b.barber_id=(p_booking->>'barber_id')::uuid and b.date=(p_booking->>'date')::date
        and b.time=p_booking->>'time' and b.service_id=(p_booking->>'service_id')::uuid
        and b.email=p_booking->>'email' and b.whatsapp=p_booking->>'whatsapp'
        and b.name=p_booking->>'name'
    ) then
      return jsonb_build_object('duplicate',true);
    end if;
    if entry.blocked_at is null then
      update public.booking_limits set blocked_at=now() where booking_id=entry.booking_id;
    end if;
    return jsonb_build_object('retry_after',greatest(1,ceil(extract(epoch from entry.expires_at-now()))));
  end if;

  insert into public.bookings(id,service_id,barber_id,date,time,name,email,whatsapp,status)
    values (new_id,(p_booking->>'service_id')::uuid,(p_booking->>'barber_id')::uuid,
      (p_booking->>'date')::date,p_booking->>'time',p_booking->>'name',p_booking->>'email',
      p_booking->>'whatsapp','confirmed');
  return jsonb_build_object('id',new_id);
end
$$;

create or replace function public.list_booking_limits()
returns table(booking_id uuid,ip text,user_agent text,reserved_at timestamptz,
  expires_at timestamptz,blocked_at timestamptz,name text,date date,"time" text)
language sql stable security invoker set search_path = '' as $$
  select l.booking_id,host(l.ip),l.user_agent,l.reserved_at,l.expires_at,l.blocked_at,b.name,b.date,b.time
  from public.booking_limits l left join public.bookings b on b.id=l.booking_id
  where l.expires_at>now() order by l.blocked_at desc nulls last,l.reserved_at desc
$$;
revoke all on function public.reserve_online(inet,text,jsonb),public.list_booking_limits() from public,anon,authenticated;
grant execute on function public.reserve_online(inet,text,jsonb),public.list_booking_limits() to service_role;
notify pgrst, 'reload schema';
commit;
