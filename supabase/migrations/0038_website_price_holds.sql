-- 0038: Website-only offers ("price holds"). While an item is held, the portal does not send its price to the
-- website, so an offer set on the website itself is not undone by the nightly price sync. The hold ends by itself
-- after its last day. Only adds; re-runnable.
create table if not exists public.website_price_holds (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  until      date not null,
  note       text not null default '' check (length(note) <= 200),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.website_price_holds enable row level security;
