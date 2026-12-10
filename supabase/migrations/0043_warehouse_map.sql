-- 0043: Warehouse map. Each store is drawn as aisles; an aisle has bays, a bay has levels (shelves). Every place
-- (aisle-bay-level) has a size in cm (length × width × height; totals shown in CBM) and an optional weight limit.
-- Items are put on places. Aisles are drawn across (rows) or down (columns) per store. Only adds; re-runnable.
create table if not exists public.warehouse_places (
  id           uuid primary key default gen_random_uuid(),
  location_id  uuid not null references public.locations(id) on delete cascade,
  aisle        text not null check (aisle ~ '^[A-Za-z0-9]{1,6}$'),
  bay          integer not null check (bay between 1 and 200),
  level        integer not null check (level between 1 and 20),
  length_cm    numeric(8,1) check (length_cm is null or length_cm > 0),
  width_cm     numeric(8,1) check (width_cm is null or width_cm > 0),
  height_cm    numeric(8,1) check (height_cm is null or height_cm > 0),
  max_kg       numeric(8,1) check (max_kg is null or max_kg > 0),
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (location_id, aisle, bay, level)
);
alter table public.warehouse_places enable row level security;

create table if not exists public.warehouse_place_items (
  place_id    uuid not null references public.warehouse_places(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  added_by    uuid references public.profiles(id) on delete set null,
  added_at    timestamptz not null default now(),
  primary key (place_id, product_id)
);
create index if not exists warehouse_place_items_product_idx on public.warehouse_place_items (product_id);
alter table public.warehouse_place_items enable row level security;

create table if not exists public.warehouse_map_settings (
  location_id  uuid primary key references public.locations(id) on delete cascade,
  aisles_dir   text not null default 'across' check (aisles_dir in ('across', 'down')),
  updated_at   timestamptz not null default now()
);
alter table public.warehouse_map_settings enable row level security;

revoke all on public.warehouse_places, public.warehouse_place_items, public.warehouse_map_settings from anon, authenticated;
