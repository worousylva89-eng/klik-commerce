-- KLIK database foundation (Supabase/Postgres)
-- Review and apply only after creating a dedicated Supabase project.
-- Public orders are created through place_public_order() only, not direct INSERT.

create extension if not exists pgcrypto;

create table if not exists public.klik_shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,50}$'),
  name text not null check (length(name) between 1 and 100),
  description text not null default '',
  currency text not null default 'XOF' check (currency in ('XOF','EUR','USD','GHS','NGN')),
  contact text not null default '',
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.klik_products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.klik_shops(id) on delete cascade,
  name text not null check (length(name) between 1 and 150),
  description text not null default '',
  price numeric(14,2) not null check (price >= 0),
  image_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.klik_orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.klik_shops(id) on delete cascade,
  order_number text not null unique default ('K-' || upper(substr(encode(gen_random_bytes(6),'hex'),1,10))),
  customer_name text not null check (length(customer_name) between 1 and 120),
  customer_contact text not null check (length(customer_contact) between 3 and 160),
  note text not null default '',
  currency text not null,
  total numeric(14,2) not null check (total >= 0),
  status text not null default 'pending' check (status in ('pending','confirmed','completed','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.klik_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.klik_orders(id) on delete cascade,
  product_id uuid references public.klik_products(id) on delete set null,
  product_name_snapshot text not null,
  unit_price_snapshot numeric(14,2) not null check (unit_price_snapshot >= 0),
  quantity integer not null check (quantity between 1 and 99),
  line_total numeric(14,2) not null check (line_total >= 0)
);

create index if not exists klik_products_shop_active_idx on public.klik_products(shop_id, active);
create index if not exists klik_orders_shop_created_idx on public.klik_orders(shop_id, created_at desc);
create index if not exists klik_order_items_order_idx on public.klik_order_items(order_id);

alter table public.klik_shops enable row level security;
alter table public.klik_products enable row level security;
alter table public.klik_orders enable row level security;
alter table public.klik_order_items enable row level security;

drop policy if exists "published shops readable" on public.klik_shops;
create policy "published shops readable" on public.klik_shops for select using (published or owner_id = auth.uid());
drop policy if exists "owner creates shop" on public.klik_shops;
create policy "owner creates shop" on public.klik_shops for insert with check (owner_id = auth.uid());
drop policy if exists "owner updates shop" on public.klik_shops;
create policy "owner updates shop" on public.klik_shops for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "owner deletes shop" on public.klik_shops;
create policy "owner deletes shop" on public.klik_shops for delete using (owner_id = auth.uid());

drop policy if exists "public sees active products of published shops" on public.klik_products;
create policy "public sees active products of published shops" on public.klik_products for select using (
  active and exists(select 1 from public.klik_shops s where s.id=shop_id and s.published)
  or exists(select 1 from public.klik_shops s where s.id=shop_id and s.owner_id=auth.uid())
);
drop policy if exists "owner inserts product" on public.klik_products;
create policy "owner inserts product" on public.klik_products for insert with check (exists(select 1 from public.klik_shops s where s.id=shop_id and s.owner_id=auth.uid()));
drop policy if exists "owner updates product" on public.klik_products;
create policy "owner updates product" on public.klik_products for update using (exists(select 1 from public.klik_shops s where s.id=shop_id and s.owner_id=auth.uid())) with check (exists(select 1 from public.klik_shops s where s.id=shop_id and s.owner_id=auth.uid()));
drop policy if exists "owner deletes product" on public.klik_products;
create policy "owner deletes product" on public.klik_products for delete using (exists(select 1 from public.klik_shops s where s.id=shop_id and s.owner_id=auth.uid()));

drop policy if exists "merchant reads own orders" on public.klik_orders;
create policy "merchant reads own orders" on public.klik_orders for select using (exists(select 1 from public.klik_shops s where s.id=shop_id and s.owner_id=auth.uid()));
drop policy if exists "merchant reads own order items" on public.klik_order_items;
create policy "merchant reads own order items" on public.klik_order_items for select using (exists(select 1 from public.klik_orders o join public.klik_shops s on s.id=o.shop_id where o.id=order_id and s.owner_id=auth.uid()));

-- Public checkout function: prices are read from database, never trusted from client.
create or replace function public.place_public_order(
  p_shop_slug text,
  p_customer_name text,
  p_customer_contact text,
  p_items jsonb,
  p_note text default ''
) returns table(order_number text, total numeric, currency text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_shop public.klik_shops%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_total numeric(14,2) := 0;
  v_item jsonb;
  v_product public.klik_products%rowtype;
  v_qty integer;
begin
  if length(trim(coalesce(p_customer_name,''))) not between 1 and 120 then raise exception 'Invalid customer name'; end if;
  if length(trim(coalesce(p_customer_contact,''))) not between 3 and 160 then raise exception 'Invalid contact'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then raise exception 'Invalid cart'; end if;
  select * into v_shop from public.klik_shops where slug=p_shop_slug and published=true;
  if not found then raise exception 'Shop unavailable'; end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty not between 1 and 99 then raise exception 'Invalid quantity'; end if;
    select * into v_product from public.klik_products where id=(v_item->>'product_id')::uuid and shop_id=v_shop.id and active=true;
    if not found then raise exception 'Product unavailable'; end if;
    v_total := v_total + v_product.price * v_qty;
  end loop;

  insert into public.klik_orders(shop_id,customer_name,customer_contact,note,currency,total)
  values(v_shop.id,trim(p_customer_name),trim(p_customer_contact),left(coalesce(p_note,''),1000),v_shop.currency,v_total)
  returning id, klik_orders.order_number into v_order_id,v_order_number;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.klik_products where id=(v_item->>'product_id')::uuid and shop_id=v_shop.id and active=true;
    insert into public.klik_order_items(order_id,product_id,product_name_snapshot,unit_price_snapshot,quantity,line_total)
    values(v_order_id,v_product.id,v_product.name,v_product.price,v_qty,v_product.price*v_qty);
  end loop;
  return query select v_order_number,v_total,v_shop.currency;
end; $$;

revoke all on function public.place_public_order(text,text,text,jsonb,text) from public;
grant execute on function public.place_public_order(text,text,text,jsonb,text) to anon, authenticated;

-- Merchant status update RPC verifies ownership. Avoid granting broad table UPDATE.
create or replace function public.merchant_set_order_status(p_order_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_status not in ('pending','confirmed','completed','cancelled') then raise exception 'Invalid status'; end if;
  update public.klik_orders o set status=p_status
  where o.id=p_order_id and exists(select 1 from public.klik_shops s where s.id=o.shop_id and s.owner_id=auth.uid());
  return found;
end; $$;
revoke all on function public.merchant_set_order_status(uuid,text) from public;
grant execute on function public.merchant_set_order_status(uuid,text) to authenticated;

-- Before production: add CAPTCHA/rate limiting to public checkout, email/SMS notifications,
-- secure image storage policies, audit logging, backups, privacy/retention controls,
-- and run security tests. This starter schema is not yet deployed or independently audited.
