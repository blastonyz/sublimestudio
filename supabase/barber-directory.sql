-- Aplicar después de barber-access.sql.
begin;

create or replace function public.barber_directory(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select from public.user_roles where user_id=p_actor and role='ADMIN') then
    raise exception 'Acceso denegado' using errcode='PT403';
  end if;
  return jsonb_build_object(
    'barbers', (select coalesce(jsonb_agg(b), '[]') from public.barber_access_list(p_actor) b),
    'accounts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', u.id, 'email', u.email, 'role', coalesce(r.role,'CUSTOMER'),
        'verified', u.email_confirmed_at is not null
      ) order by lower(u.email),u.id), '[]')
      from auth.users u left join public.user_roles r on r.user_id=u.id
      where u.deleted_at is null and not u.is_anonymous and nullif(u.email,'') is not null
        and r.barber_id is null
    )
  );
end
$$;

create or replace function public.link_barber_account(p_actor uuid, p_barber uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.user_roles where user_id=p_actor and role='ADMIN') then
    raise exception 'Acceso denegado' using errcode='PT403';
  end if;
  perform 1 from public.barbers where id=p_barber and active for share;
  if not found then
    raise exception 'Barbero inactivo o inexistente' using errcode='PT409';
  end if;
  perform 1 from auth.users where id=p_user and email_confirmed_at is not null
    and nullif(email,'') is not null and deleted_at is null and not is_anonymous for share;
  if not found then
    raise exception 'Cuenta sin verificar o inexistente' using errcode='PT404';
  end if;
  insert into public.user_roles as r (user_id,role,barber_id)
    values (p_user,'BARBER',p_barber)
    on conflict (user_id) do update set role='BARBER', barber_id=excluded.barber_id
    where r.role='CUSTOMER' and r.barber_id is null;
  if not found then
    raise exception 'La cuenta ya tiene permisos' using errcode='PT409';
  end if;
end
$$;

revoke all on function public.barber_directory(uuid), public.link_barber_account(uuid,uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.barber_directory(uuid), public.link_barber_account(uuid,uuid,uuid)
  to service_role;
notify pgrst, 'reload schema';
commit;
