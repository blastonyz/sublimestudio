create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  description text not null default '',
  category text not null check (category in ('remera','perfume')),
  image_url text not null default '',
  price numeric(12,2) not null check (price >= 0),
  active boolean not null default true
);
alter table public.products enable row level security;
revoke all on public.products from public, anon, authenticated;
grant select, insert, update, delete on public.products to service_role;
