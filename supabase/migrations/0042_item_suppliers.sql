-- 0042: Items linked to their suppliers. An item (product, all its colours and sizes) can have several suppliers,
-- one of them the main one. The supplier's page lists its items and builds a reorder (a draft purchase order) from
-- what is short in a store. Only adds; re-runnable.
create table if not exists public.item_suppliers (
  product_id    uuid not null references public.products(id) on delete cascade,
  supplier_id   uuid not null references public.suppliers(id) on delete cascade,
  is_main       boolean not null default false,
  supplier_code text not null default '' check (length(supplier_code) <= 60),
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  primary key (product_id, supplier_id)
);
create unique index if not exists item_suppliers_one_main on public.item_suppliers (product_id) where is_main;
create index if not exists item_suppliers_supplier_idx on public.item_suppliers (supplier_id);
alter table public.item_suppliers enable row level security;
