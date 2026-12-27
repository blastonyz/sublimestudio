-- Una vez, después de roles.sql y multibarber.sql.
begin;

alter table public.user_roles
  drop constraint user_roles_role_check,
  add column barber_id uuid unique references public.barbers(id) on delete restrict,
  add constraint user_roles_role_check check (role in ('ADMIN','BARBER','CUSTOMER')),
  add constraint barber_link_required check ((role='BARBER') = (barber_id is not null));

-- Solo las rutas del servidor pueden invocar estas funciones.
-- p_actor siempre proviene de la sesión NextAuth verificada.
create function public.barber_access_list(p_actor uuid)
returns table(id uuid, name text, active boolean, user_id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, b.active, r.user_id, u.email::text
  from public.barbers b
  left join public.user_roles r on r.barber_id=b.id
  left join auth.users u on u.id=r.user_id
  where exists (select 1 from public.user_roles where user_id=p_actor and role='ADMIN')
  order by b.is_primary desc,b.name,b.id
$$;

create function public.grant_barber_access(p_actor uuid, p_barber uuid, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  if not exists (select from public.user_roles where user_id=p_actor and role='ADMIN') then
    raise exception 'Acceso denegado' using errcode='PT403';
  end if;
  perform 1 from public.barbers where id=p_barber and active for share;
  if not found then
    raise exception 'Barbero inactivo o inexistente' using errcode='PT409';
  end if;
  select id into target from auth.users
    where lower(email)=lower(btrim(p_email)) and email_confirmed_at is not null
      and deleted_at is null and not is_anonymous for share;
  if target is null then
    raise exception 'Cuenta sin verificar o inexistente' using errcode='PT404';
  end if;
  update public.user_roles set role='BARBER', barber_id=p_barber
    where user_id=target and role='CUSTOMER';
  if not found then
    raise exception 'La cuenta ya tiene permisos' using errcode='PT409';
  end if;
end
$$;

create function public.revoke_barber_access(p_actor uuid, p_barber uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.user_roles where user_id=p_actor and role='ADMIN') then
    raise exception 'Acceso denegado' using errcode='PT403';
  end if;
  update public.user_roles set role='CUSTOMER', barber_id=null
    where user_id=p_user and barber_id=p_barber and role='BARBER';
  if not found then
    raise exception 'La asignación cambió' using errcode='PT409';
  end if;
end
$$;

create function public.barber_schedule(p_actor uuid)
returns table(id uuid, name text, date date, "time" text, duration integer, status text)
language plpgsql stable security definer set search_path = '' as $$
declare
  assigned uuid;
begin
  select b.id into assigned from public.user_roles r
    join public.barbers b on b.id=r.barber_id
    where r.user_id=p_actor and r.role='BARBER' and b.active;
  if assigned is null then
    raise exception 'Acceso denegado' using errcode='PT403';
  end if;
  return query select t.id,t.name,t.date,t.time,t.duration,t.status
    from public.bookings t where t.barber_id=assigned order by t.date,t.time,t.id;
end
$$;

revoke all on function public.barber_access_list(uuid),
  public.grant_barber_access(uuid,uuid,text), public.revoke_barber_access(uuid,uuid,uuid),
  public.barber_schedule(uuid) from public,anon,authenticated;
grant execute on function public.barber_access_list(uuid),
  public.grant_barber_access(uuid,uuid,text), public.revoke_barber_access(uuid,uuid,uuid),
  public.barber_schedule(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
