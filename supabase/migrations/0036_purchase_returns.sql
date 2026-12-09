-- 0036: Returns to the supplier (purchase returns).
-- Goods received on a purchase order can be sent back: the stock leaves the store (a write-off document,
-- which the no-negative-stock rule also checks) and the supplier's balance goes down by the same amount.
-- Only adds; re-runnable.

create sequence if not exists public.purchase_return_no_seq;

create table if not exists public.purchase_returns (
  id           uuid primary key default gen_random_uuid(),
  return_no    bigint not null default nextval('public.purchase_return_no_seq') unique,
  client_id    uuid not null unique,
  order_id     uuid not null references public.purchase_orders(id),
  supplier_id  uuid not null references public.suppliers(id),
  location_id  uuid not null references public.locations(id),
  stock_doc_id uuid references public.stock_docs(id),
  returned_on  date not null default current_date,
  reason       text not null default '' check (length(reason) <= 300),
  currency     text not null,
  rate         numeric(14,6) not null check (rate > 0),
  amount       numeric(14,2) not null default 0,     -- in the order's currency
  amount_sar   numeric(14,2) not null default 0,
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists purchase_returns_supplier_idx on public.purchase_returns (supplier_id, returned_on);
create index if not exists purchase_returns_order_idx on public.purchase_returns (order_id);

create table if not exists public.purchase_return_lines (
  return_id  uuid not null references public.purchase_returns(id) on delete cascade,
  line_no    int not null,                     -- the purchase order's line
  variant_id uuid not null references public.product_variants(id),
  qty        numeric(12,3) not null check (qty > 0),
  unit_cost  numeric(14,4) not null,
  primary key (return_id, line_no)
);

alter table public.purchase_returns enable row level security;
alter table public.purchase_return_lines enable row level security;

-- What each supplier is owed now also takes off returns.
create or replace view public.supplier_list with (security_invoker = true) as
select s.*,
       coalesce((select sum(r.amount) from public.purchase_receipts r where r.supplier_id = s.id and r.currency = s.currency), 0)
     - coalesce((select sum(p.amount) from public.supplier_payments p where p.supplier_id = s.id and p.currency = s.currency), 0)
     - coalesce((select sum(x.amount) from public.purchase_returns x where x.supplier_id = s.id and x.currency = s.currency), 0) as balance,
       coalesce((select sum(r.amount_sar) from public.purchase_receipts r where r.supplier_id = s.id), 0)
     - coalesce((select sum(p.amount_sar) from public.supplier_payments p where p.supplier_id = s.id), 0)
     - coalesce((select sum(x.amount_sar) from public.purchase_returns x where x.supplier_id = s.id), 0) as balance_sar,
       (select count(*) from public.purchase_orders o where o.supplier_id = s.id and o.status in ('ordered', 'partial')) as open_orders
  from public.suppliers s;

create or replace view public.supplier_statement with (security_invoker = true) as
select r.supplier_id, r.received_on as on_date, r.created_at, 'receipt'::text as kind, r.order_id, r.id as ref_id,
       coalesce(r.bill_no, '') as ref, r.currency, r.amount, r.amount_sar
  from public.purchase_receipts r
union all
select p.supplier_id, p.paid_on, p.created_at, 'payment', null, p.id, coalesce(p.ref, ''), p.currency, -p.amount, -p.amount_sar
  from public.supplier_payments p
union all
select x.supplier_id, x.returned_on, x.created_at, 'return', x.order_id, x.id, 'R-' || x.return_no, x.currency, -x.amount, -x.amount_sar
  from public.purchase_returns x;
revoke all on public.supplier_list, public.supplier_statement from anon, authenticated;

-- return_purchase(p): {client_id, order_id, reason, returned_on?, user_id, lines:[{line_no, qty}]}
-- A line can give back at most what was received on it, less what was already returned.
create or replace function public.return_purchase(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o purchase_orders; l jsonb; ln purchase_order_lines; v_qty numeric; v_back numeric; v_rid uuid; v_no bigint; v_doc jsonb;
  n int := 0; v_amount numeric := 0; v_lines jsonb := '[]'::jsonb;
begin
  select id into v_rid from purchase_returns where client_id = (p->>'client_id')::uuid;
  if found then return jsonb_build_object('return_id', v_rid, 'duplicate', true); end if;
  select * into o from purchase_orders where id = (p->>'order_id')::uuid for update;
  if not found then raise exception 'not_found'; end if;
  if jsonb_typeof(p->'lines') <> 'array' then raise exception 'no_lines'; end if;

  insert into purchase_returns (client_id, order_id, supplier_id, location_id, returned_on, reason, currency, rate, created_by)
  values ((p->>'client_id')::uuid, o.id, o.supplier_id, o.location_id, coalesce(nullif(p->>'returned_on', '')::date, current_date),
          left(coalesce(p->>'reason', ''), 300), o.currency, o.rate, nullif(p->>'user_id', '')::uuid)
  returning id, return_no into v_rid, v_no;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce(nullif(l->>'qty', '')::numeric, 0);
    continue when v_qty = 0;
    if v_qty < 0 then raise exception 'bad_qty'; end if;
    select * into ln from purchase_order_lines where order_id = o.id and line_no = (l->>'line_no')::int;
    if not found then raise exception 'bad_line'; end if;
    v_back := coalesce((select sum(rl.qty) from purchase_return_lines rl join purchase_returns r on r.id = rl.return_id
                         where r.order_id = o.id and rl.line_no = ln.line_no), 0);
    if v_back + v_qty > ln.received_qty then raise exception 'too_many'; end if;
    n := n + 1;
    insert into purchase_return_lines (return_id, line_no, variant_id, qty, unit_cost) values (v_rid, ln.line_no, ln.variant_id, v_qty, ln.unit_cost);
    v_amount := v_amount + round(v_qty * ln.unit_cost, 2);
    v_lines := v_lines || jsonb_build_object('variant_id', ln.variant_id, 'qty', v_qty);
  end loop;
  if n = 0 then raise exception 'no_lines'; end if;

  v_doc := post_stock_doc2(jsonb_build_object('client_id', (p->>'client_id'), 'kind', 'write_off', 'reason', 'other', 'location_id', o.location_id,
            'lines', v_lines, 'note', 'Return to supplier R-' || v_no || ' / PO-' || o.po_no, 'user_id', p->>'user_id'));
  update purchase_returns set stock_doc_id = (v_doc->>'doc_id')::uuid, amount = v_amount, amount_sar = round(v_amount * o.rate, 2) where id = v_rid;
  return jsonb_build_object('return_id', v_rid, 'return_no', v_no, 'doc_no', v_doc->>'doc_no', 'amount', v_amount, 'duplicate', false);
end;
$$;
revoke all on function public.return_purchase(jsonb) from public, anon, authenticated;
grant execute on function public.return_purchase(jsonb) to service_role;

-- ------------------------------------------------------------ new purchase prices need approval
-- When a line costs more than the item's current cost, someone with "Approve new purchase prices"
-- approves the order before it can be received (checked by the server before receive_purchase).
alter table public.purchase_orders add column if not exists price_ok_by uuid references public.profiles(id) on delete set null;
alter table public.purchase_orders add column if not exists price_ok_at timestamptz;

-- ------------------------------------------------------------ correct the price of goods already received
-- fix_purchase_price(p): {order_id, line_no, unit_cost, user_id}
-- The line's price, its receipt lines and the receipts' amounts change; the item's average cost moves by the
-- difference spread over the stock on hand. Returns already made keep their old price.
create table if not exists public.purchase_price_fixes (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.purchase_orders(id),
  line_no    int not null,
  old_cost   numeric(14,4) not null,
  new_cost   numeric(14,4) not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.purchase_price_fixes enable row level security;

create or replace function public.fix_purchase_price(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o purchase_orders; ln purchase_order_lines; v_new numeric := (p->>'unit_cost')::numeric; v_have numeric; v_kept numeric; r record;
begin
  if v_new is null or v_new < 0 then raise exception 'bad_cost'; end if;
  select * into o from purchase_orders where id = (p->>'order_id')::uuid for update;
  if not found then raise exception 'not_found'; end if;
  if o.kind = 'china' then raise exception 'locked'; end if;   -- container orders: the landed cost comes from the China order
  select * into ln from purchase_order_lines where order_id = o.id and line_no = (p->>'line_no')::int for update;
  if not found then raise exception 'bad_line'; end if;
  if ln.unit_cost = v_new then return jsonb_build_object('changed', false); end if;

  insert into purchase_price_fixes (order_id, line_no, old_cost, new_cost, created_by) values (o.id, ln.line_no, ln.unit_cost, v_new, nullif(p->>'user_id', '')::uuid);
  -- pieces received and still with us (received − returned) move the average cost
  v_kept := ln.received_qty - coalesce((select sum(rl.qty) from purchase_return_lines rl join purchase_returns x on x.id = rl.return_id where x.order_id = o.id and rl.line_no = ln.line_no), 0);
  v_have := greatest(coalesce((select sum(qty) from stock_levels where variant_id = ln.variant_id), 0), 0);
  if v_kept > 0 and v_have > 0 then
    update product_variants set cost = greatest(round(cost + ((v_new - ln.unit_cost) * o.rate * least(v_kept, v_have)) / v_have, 2), 0) where id = ln.variant_id;
  end if;
  update purchase_order_lines set unit_cost = v_new where order_id = o.id and line_no = ln.line_no;
  update purchase_receipt_lines rl set unit_cost = v_new from purchase_receipts pr
   where pr.id = rl.receipt_id and pr.order_id = o.id and rl.variant_id = ln.variant_id and rl.unit_cost = ln.unit_cost;
  for r in select id from purchase_receipts where order_id = o.id loop
    update purchase_receipts set amount = coalesce((select sum(round(qty * unit_cost, 2)) from purchase_receipt_lines where receipt_id = r.id), 0),
           amount_sar = round(coalesce((select sum(round(qty * unit_cost, 2)) from purchase_receipt_lines where receipt_id = r.id), 0) * rate, 2)
     where id = r.id;
  end loop;
  update purchase_orders set total = (select coalesce(sum(round(qty * unit_cost, 2)), 0) from purchase_order_lines where order_id = o.id), updated_at = now() where id = o.id;
  return jsonb_build_object('changed', true, 'old', ln.unit_cost, 'new', v_new);
end;
$$;
revoke all on function public.fix_purchase_price(jsonb) from public, anon, authenticated;
grant execute on function public.fix_purchase_price(jsonb) to service_role;
