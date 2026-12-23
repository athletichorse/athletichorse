-- =====================================================================
-- 0049_purchase_extras.sql — discount and extra costs on a normal purchase invoice.
--   discount   : off the supplier's bill (in the invoice's currency). Spread over the lines by value:
--                each line's price becomes price × (1 − discount ÷ goods total), so what we owe the
--                supplier, returns and price fixes all use the lower price. The price typed is kept
--                in gross_unit_cost to show and change it later.
--   extra_cost : shipping, transport, customs… paid to others (SAR). Not owed to the supplier; it is
--                spread over the lines by value and goes into each item's cost (landed_unit_sar).
-- Only adds; re-runnable.
-- =====================================================================
alter table public.purchase_orders add column if not exists discount numeric(14,2) not null default 0;
alter table public.purchase_orders add column if not exists extra_cost numeric(14,2) not null default 0;
alter table public.purchase_orders add column if not exists extra_note text not null default '';
alter table public.purchase_order_lines add column if not exists gross_unit_cost numeric(14,4);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'purchase_orders_discount_check') then
    alter table public.purchase_orders add constraint purchase_orders_discount_check check (discount >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'purchase_orders_extra_cost_check') then
    alter table public.purchase_orders add constraint purchase_orders_extra_cost_check check (extra_cost >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'purchase_orders_extra_note_check') then
    alter table public.purchase_orders add constraint purchase_orders_extra_note_check check (length(extra_note) <= 200);
  end if;
end $$;

-- apply_purchase_extras(p): {order_id, discount, extra_cost, extra_note}
-- Run right after save_purchase_order (lines hold the prices as typed). Same answer if run again.
create or replace function public.apply_purchase_extras(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o purchase_orders; v_d numeric := coalesce(nullif(p->>'discount', '')::numeric, 0); v_e numeric := coalesce(nullif(p->>'extra_cost', '')::numeric, 0);
  v_t numeric; v_f numeric;
begin
  select * into o from purchase_orders where id = (p->>'order_id')::uuid for update;
  if not found then raise exception 'not_found'; end if;
  if o.kind <> 'standard' or o.status not in ('draft', 'ordered') or exists (select 1 from purchase_receipts where order_id = o.id) then raise exception 'locked'; end if;
  if v_d < 0 or v_e < 0 then raise exception 'bad_extras'; end if;
  -- the goods as typed (a line changed before keeps its typed price in gross_unit_cost)
  select coalesce(sum(qty * coalesce(gross_unit_cost, unit_cost)), 0) into v_t from purchase_order_lines where order_id = o.id;
  if v_d > v_t then raise exception 'bad_discount'; end if;
  if v_d = 0 and v_e = 0 then
    -- nothing to spread: lines go back to the typed price (only the ones this changed before)
    update purchase_order_lines set unit_cost = gross_unit_cost, gross_unit_cost = null, landed_unit_sar = null
     where order_id = o.id and gross_unit_cost is not null;
  else
    v_f := case when v_t > 0 then 1 - v_d / v_t else 1 end;
    update purchase_order_lines l
       set gross_unit_cost = g.gross,
           unit_cost = round(g.gross * v_f, 4),
           landed_unit_sar = case when v_e > 0 then round(g.gross * v_f * o.rate + case when v_t > 0 then v_e * g.gross / v_t else 0 end, 4) end
      from (select line_no, coalesce(gross_unit_cost, unit_cost) as gross from purchase_order_lines where order_id = o.id) g
     where l.order_id = o.id and l.line_no = g.line_no;
  end if;
  update purchase_orders set discount = v_d, extra_cost = v_e, extra_note = left(coalesce(p->>'extra_note', ''), 200),
         total = (select coalesce(sum(round(qty * unit_cost, 2)), 0) from purchase_order_lines where order_id = o.id), updated_at = now()
   where id = o.id;
  return jsonb_build_object('total', (select total from purchase_orders where id = o.id));
end;
$$;
revoke all on function public.apply_purchase_extras(jsonb) from public, anon, authenticated;
grant execute on function public.apply_purchase_extras(jsonb) to service_role;
