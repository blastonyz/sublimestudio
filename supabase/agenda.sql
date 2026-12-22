begin;

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  duration integer not null check (duration between 1 and 1440),
  price numeric(12,2) not null check (price >= 0 and price <> 'NaN'::numeric),
  active boolean not null default true
);

create table if not exists public.days (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,
  opens text not null default '10:00' check (opens ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  closes text not null default '20:00' check (closes ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  closed boolean not null default false,
  check (closed or opens < closes)
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id),
  date date not null,
  time text not null check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  duration integer not null check (duration between 1 and 1440),
  name text not null check (length(btrim(name)) between 1 and 100),
  email text not null check (length(email) between 3 and 254),
  whatsapp text not null check (length(whatsapp) between 7 and 32),
  status text not null default 'confirmed' check (status in ('confirmed','cancelled'))
);

alter table public.services enable row level security;
alter table public.days enable row level security;
alter table public.bookings enable row level security;
revoke all on public.services, public.days, public.bookings from anon, authenticated;
grant select, insert, update, delete on public.services, public.days, public.bookings to service_role;

-- El rango usa hora civil local. La conversión de texto a time no es inmutable.
create or replace function public.agenda_minutes(t text)
returns integer language sql immutable strict set search_path = pg_catalog as $$
  select left(t,2)::integer * 60 + right(t,2)::integer
$$;

alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap exclude using gist (
  tsrange(date + make_interval(mins => public.agenda_minutes(time)),
          date + make_interval(mins => public.agenda_minutes(time) + duration), '[)') with &&
) where (status = 'confirmed');
create index if not exists bookings_by_date on public.bookings(date, time, id);
create index if not exists bookings_by_service on public.bookings(service_id);

create or replace function public.agenda_fits(d date, t text, minutes integer)
returns boolean language sql stable set search_path = pg_catalog as $$
  select not coalesce(x.closed, extract(isodow from d) not between 2 and 6)
     and public.agenda_minutes(t) >= h.start_min
     and (public.agenda_minutes(t) - h.start_min) % 30 = 0
     and public.agenda_minutes(t) + minutes <= public.agenda_minutes(coalesce(x.closes,'20:00'))
  from (select 1) seed
  left join public.days x on x.date = d
  cross join lateral (select public.agenda_minutes(coalesce(x.opens,'10:00')) as start_min) h
$$;

-- En READ COMMITTED cada consulta posterior al bloqueo ve los cambios ya confirmados.
create or replace function public.agenda_booking_guard()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  enabled boolean;
  reschedule boolean := true;
begin
  if tg_op = 'UPDATE' then
    reschedule := (new.service_id,new.date,new.time,new.status)
      is distinct from (old.service_id,old.date,old.time,old.status);
    new.duration := old.duration;
    if not reschedule or new.status = 'cancelled' and new.service_id = old.service_id then
      return new;
    end if;
  end if;

  select s.duration, s.active into new.duration, enabled
    from public.services s where s.id = new.service_id for share;
  if not found or (not enabled and new.status = 'confirmed') then
    raise exception 'Servicio no disponible' using errcode = 'PT404';
  end if;
  if new.status = 'confirmed' then
    perform pg_advisory_xact_lock(74501, new.date - date '2000-01-01');
    if new.date + new.time::time <= timezone('America/Argentina/Buenos_Aires', clock_timestamp())
       or not public.agenda_fits(new.date,new.time,new.duration) then
      raise exception 'Horario no disponible' using errcode = 'PT409';
    end if;
  end if;
  return new;
end
$$;

create or replace function public.agenda_day_guard()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  d date;
  previous_date date;
  next_date date;
begin
  if tg_op <> 'INSERT' then previous_date := old.date; end if;
  if tg_op <> 'DELETE' then next_date := new.date; end if;
  -- Incluye la fecha que vuelve al horario por defecto al mover o borrar un día.
  for d in select distinct v from unnest(array[previous_date,next_date]) v
           where v is not null order by v loop
    perform pg_advisory_xact_lock(74501, d - date '2000-01-01');
    if exists (select from public.bookings b where b.date = d and b.status = 'confirmed'
               and not public.agenda_fits(d,b.time,b.duration)) then
      raise exception 'El horario dejaría turnos confirmados afuera' using errcode = 'PT409';
    end if;
  end loop;
  return null;
end
$$;

create or replace trigger check_booking before insert or update on public.bookings
for each row execute function public.agenda_booking_guard();
create or replace trigger check_day after insert or update or delete on public.days
for each row execute function public.agenda_day_guard();

insert into public.services(id,name,duration,price) values
  ('83428560-2522-41fc-8847-9df882451001','Corte',30,15000),
  ('83428560-2522-41fc-8847-9df882451002','Barba',30,9000),
  ('83428560-2522-41fc-8847-9df882451003','Corte y barba',60,21000)
on conflict (id) do nothing;

commit;
