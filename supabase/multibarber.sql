-- Una vez, después de agenda.sql. Ejecutar como propietario de las tablas.
begin;
create extension if not exists btree_gist;
set local search_path = public, extensions, pg_catalog;
lock table public.services, public.days, public.bookings in access exclusive mode;

create table public.barbers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  active boolean not null default true,
  is_primary boolean not null default false check (not is_primary or active)
);
create unique index one_primary_barber on public.barbers(is_primary) where is_primary;
create unique index barber_names on public.barbers(lower(btrim(name)));
insert into public.barbers(name,is_primary) values ('Oziel',true);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and length(email) between 3 and 254),
  name text not null,
  whatsapp text not null
);
alter table public.barbers enable row level security;
alter table public.clients enable row level security;
revoke all on public.barbers, public.clients from public, anon, authenticated;
grant select, insert, update, delete on public.barbers to service_role;
revoke all on public.clients from service_role;
grant select, insert, update on public.clients to service_role;

-- Mantener el precio actual y las referencias a servicios anteriores.
alter table public.services add column is_haircut boolean not null default false;
update public.services set active=false;
update public.services set is_haircut=true,active=true,duration=45,name='Corte'
where id = coalesce(
  (select id from public.services where lower(btrim(name))='corte' order by id limit 1),
  '83428560-2522-41fc-8847-9df882451001'::uuid
);
do $$
begin
  if not exists (select from public.services where is_haircut) then
    raise exception 'Configurá el servicio Corte y su precio antes de migrar';
  end if;
end $$;
create unique index one_haircut on public.services(is_haircut) where is_haircut;
alter table public.services add constraint haircut_only
  check (active = is_haircut and (not is_haircut or (duration=45 and name='Corte')));
revoke insert, update, delete on public.services from service_role;
grant update(price) on public.services to service_role;

insert into public.clients(email,name,whatsapp)
select distinct on (lower(btrim(email))) lower(btrim(email)),name,whatsapp
from public.bookings order by lower(btrim(email)), date desc, time desc, id;

drop trigger check_booking on public.bookings;
alter table public.bookings
  add column barber_id uuid references public.barbers(id),
  add column client_id uuid references public.clients(id);
update public.bookings b set barber_id=(select id from public.barbers where is_primary),
  client_id=c.id from public.clients c where c.email=lower(btrim(b.email));
alter table public.bookings
  alter column barber_id set not null,
  alter column client_id set not null,
  drop constraint bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap exclude using gist (
  barber_id with =,
  tsrange(date + make_interval(mins => public.agenda_minutes(time)),
          date + make_interval(mins => public.agenda_minutes(time) + duration), '[)') with &&
) where (status='confirmed');
create index bookings_by_client on public.bookings(client_id);
create index bookings_by_barber_date on public.bookings(barber_id,date);

-- Los cierres deben respetar los turnos previos aunque tengan otra grilla.
create or replace function public.agenda_fits(d date, t text, minutes integer)
returns boolean language sql stable set search_path = pg_catalog as $$
  select not coalesce(x.closed, extract(isodow from d) not between 2 and 6)
     and public.agenda_minutes(t) >= public.agenda_minutes(coalesce(x.opens,'10:00'))
     and public.agenda_minutes(t) + minutes <= public.agenda_minutes(coalesce(x.closes,'20:00'))
  from (select 1) seed left join public.days x on x.date=d
$$;

create or replace function public.agenda_booking_guard()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  reschedule boolean := true;
  contact_changed boolean := true;
  opening integer;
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
    perform 1 from public.barbers where id=new.barber_id and active for share;
    if not found then
      raise exception 'Barbero no disponible' using errcode='PT404';
    end if;
    if new.status='confirmed' then
      perform pg_advisory_xact_lock(74501, new.date - date '2000-01-01');
      select public.agenda_minutes(opens) into opening from public.days where date=new.date;
      if new.date + new.time::time <= timezone('America/Argentina/Buenos_Aires', clock_timestamp())
         or (public.agenda_minutes(new.time)-coalesce(opening,600)) % 45 <> 0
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
create trigger check_booking before insert or update on public.bookings
for each row execute function public.agenda_booking_guard();

notify pgrst, 'reload schema';
commit;
