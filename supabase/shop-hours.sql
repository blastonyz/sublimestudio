-- Después de barber-hours.sql. Lunes = 1, domingo = 7.
begin;
create table if not exists public.shop_hours (
  weekday smallint primary key check (weekday between 1 and 7),
  opens text not null check (opens ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  closes text not null check (closes ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  closed boolean not null,
  check (closed or public.agenda_minutes(closes)-public.agenda_minutes(opens)>=45)
);
insert into public.shop_hours
  select n,'10:00','20:00',n in (1,7) from generate_series(1,7) n on conflict do nothing;
alter table public.shop_hours enable row level security;
revoke all on public.shop_hours from public,anon,authenticated,service_role;
grant select on public.shop_hours to service_role;

create or replace function public.shop_day(p_date date)
returns table(opens text, closes text, closed boolean)
language sql stable set search_path = '' as $$
  select coalesce(d.opens,h.opens),coalesce(d.closes,h.closes),coalesce(d.closed,h.closed)
  from public.shop_hours h left join public.days d on d.date=p_date
  where h.weekday=extract(isodow from p_date)
$$;

create or replace function public.agenda_fits(d date,t text,minutes integer)
returns boolean language sql stable set search_path = '' as $$
  select not h.closed and public.agenda_minutes(t)>=public.agenda_minutes(h.opens)
    and public.agenda_minutes(t)+minutes<=public.agenda_minutes(h.closes)
  from public.shop_day(d) h
$$;

create or replace function public.save_shop_hours(p_week jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  conflict_date date;
begin
  if jsonb_array_length(p_week) is distinct from 7 then
    raise exception 'Semana incompleta' using errcode='PT400';
  end if;
  perform pg_advisory_xact_lock(74503,1);
  update public.shop_hours h
    set opens=d.item->>'opens',closes=d.item->>'closes',closed=(d.item->>'closed')::boolean
    from jsonb_array_elements(p_week) with ordinality d(item,n)
    where h.weekday=d.n;
  select b.date into conflict_date from public.bookings b
    where b.status='confirmed'
      and b.date+b.time::time >= timezone('America/Argentina/Buenos_Aires',now())
      and not exists(select from public.days d where d.date=b.date)
      and not public.agenda_fits(b.date,b.time,b.duration)
    order by b.date limit 1;
  if found then
    raise exception '%' ,conflict_date using errcode='PT409';
  end if;
end
$$;

-- Los cambios de excepciones y las reservas deben ver una semana coherente.
create or replace function public.lock_shop_week()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock_shared(74503,1);
  return null;
end
$$;
create or replace trigger lock_shop_week before insert or update or delete on public.days
  for each statement execute function public.lock_shop_week();

revoke all on function public.shop_day(date),public.save_shop_hours(jsonb),public.lock_shop_week()
  from public,anon,authenticated;
grant execute on function public.shop_day(date),public.save_shop_hours(jsonb) to service_role;

create or replace function public.agenda_booking_guard()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  reschedule boolean := true;
  contact_changed boolean := true;
  opening integer;
  ranges jsonb;
begin
  if tg_op='UPDATE' then
    reschedule := (new.service_id,new.barber_id,new.date,new.time,new.status)
      is distinct from (old.service_id,old.barber_id,old.date,old.time,old.status);
    contact_changed := (new.email,new.name,new.whatsapp)
      is distinct from (old.email,old.name,old.whatsapp);
    new.duration := old.duration;
    new.client_id := old.client_id;
    if new.status='cancelled' and (new.service_id,new.barber_id,new.date,new.time)
        is not distinct from (old.service_id,old.barber_id,old.date,old.time) then
      reschedule := false;
    end if;
  end if;
  if reschedule then
    select s.duration into new.duration from public.services s
      where s.id=new.service_id and s.is_haircut and s.active for share;
    if not found then
      raise exception 'Corte no disponible' using errcode='PT404';
    end if;
    select week -> (extract(isodow from new.date)::int - 1) into ranges
      from public.barbers where id=new.barber_id and active for share;
    if not found then
      raise exception 'Barbero no disponible' using errcode='PT404';
    end if;
    if new.status='confirmed' then
      perform pg_advisory_xact_lock_shared(74503,1);
      perform pg_advisory_xact_lock(74501, new.date - date '2000-01-01');
      select public.agenda_minutes(opens) into opening from public.shop_day(new.date);
      if new.date + new.time::time <= timezone('America/Argentina/Buenos_Aires', clock_timestamp())
         or not exists (
           select from jsonb_array_elements(
             case when ranges='null'::jsonb then '[{"from":"00:00","to":"23:59"}]'::jsonb else ranges end
           ) as r
           where public.agenda_minutes(new.time) >= public.agenda_minutes(r->>'from')
             and public.agenda_minutes(new.time) + new.duration <= public.agenda_minutes(r->>'to')
             and (public.agenda_minutes(new.time) -
               greatest(opening,public.agenda_minutes(r->>'from'))) % 45 = 0
         )
         or not public.agenda_fits(new.date,new.time,new.duration) then
        raise exception 'Horario no disponible' using errcode='PT409';
      end if;
    end if;
  end if;
  if contact_changed then
    insert into public.clients(email,name,whatsapp)
    values (lower(btrim(new.email)),new.name,new.whatsapp)
    on conflict (email) do update set name=excluded.name, whatsapp=excluded.whatsapp
    returning id into new.client_id;
  end if;
  return new;
end
$$;


notify pgrst, 'reload schema';
commit;
