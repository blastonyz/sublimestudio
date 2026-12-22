begin;

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'CUSTOMER' check (role in ('ADMIN', 'CUSTOMER'))
);

alter table public.user_roles enable row level security;
revoke all on public.user_roles from public, anon, authenticated;
grant select on public.user_roles to authenticated;
drop policy if exists read_own_role on public.user_roles;
create policy read_own_role on public.user_roles
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.create_customer_role()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.user_roles (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.create_customer_role() from public, anon, authenticated;
drop trigger if exists create_customer_role on auth.users;
create trigger create_customer_role after insert on auth.users
  for each row execute function public.create_customer_role();

insert into public.user_roles (user_id)
select id from auth.users on conflict (user_id) do nothing;

commit;

-- Desde el editor SQL, reemplazá el UUID por el de la cuenta verificada.
-- update public.user_roles set role = 'ADMIN' where user_id = '<uuid>';
