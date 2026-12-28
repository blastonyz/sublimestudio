-- Después de barber-access.sql y barber-directory.sql.
begin;

-- Lunes a domingo. null hereda el local, [] cierra el día.
create or replace function public.valid_barber_week(w jsonb)
returns boolean language plpgsql immutable strict set search_path = pg_catalog as $$
declare
  d jsonb;
  r jsonb;
  last_end integer;
  pattern constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if jsonb_typeof(w)<>'array' or jsonb_array_length(w)<>7 then return false; end if;
  for d in select jsonb_array_elements(w) loop
    continue when d='null'::jsonb;
    if jsonb_typeof(d)<>'array' or jsonb_array_length(d)>2 then return false; end if;
    last_end := 0;
    for r in select jsonb_array_elements(d) loop
      if jsonb_typeof(r)<>'object' or coalesce(r->>'from','') !~ pattern
         or coalesce(r->>'to','') !~ pattern then return false; end if;
      if r - 'from' - 'to' <> '{}'::jsonb or public.agenda_minutes(r->>'from') < last_end
         or public.agenda_minutes(r->>'to') - public.agenda_minutes(r->>'from') < 45
         then return false; end if;
      last_end := public.agenda_minutes(r->>'to');
    end loop;
  end loop;
  return true;
end
$$;

alter table public.barbers add column week jsonb not null
  default '[null,null,null,null,null,null,null]' check (public.valid_barber_week(week));

create or replace function public.barber_hours(p_actor uuid, p_week jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  assigned uuid;
  current_week jsonb;
begin
  select barber_id into assigned from public.user_roles
    where user_id=p_actor and role='BARBER' for share;
  if assigned is null then raise exception 'Acceso denegado' using errcode='PT403'; end if;
  if p_week is null then
    select week into current_week from public.barbers where id=assigned and active;
  else
    update public.barbers set week=p_week where id=assigned and active returning week into current_week;
  end if;
  if not found then raise exception 'Acceso denegado' using errcode='PT403'; end if;
  return current_week;
end
$$;
revoke all on function public.barber_hours(uuid,jsonb), public.valid_barber_week(jsonb)
  from public,anon,authenticated;
grant execute on function public.barber_hours(uuid,jsonb), public.valid_barber_week(jsonb) to service_role;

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
      perform pg_advisory_xact_lock(74501, new.date - date '2000-01-01');
      select public.agenda_minutes(opens) into opening from public.days where date=new.date;
      if new.date + new.time::time <= timezone('America/Argentina/Buenos_Aires', clock_timestamp())
         or not exists (
           select from jsonb_array_elements(
             case when ranges='null'::jsonb then '[{"from":"00:00","to":"23:59"}]'::jsonb else ranges end
           ) as r
           where public.agenda_minutes(new.time) >= public.agenda_minutes(r->>'from')
             and public.agenda_minutes(new.time) + new.duration <= public.agenda_minutes(r->>'to')
             and (public.agenda_minutes(new.time) -
               greatest(coalesce(opening,600),public.agenda_minutes(r->>'from'))) % 45 = 0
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
