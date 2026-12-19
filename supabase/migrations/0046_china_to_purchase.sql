-- =====================================================================
-- 0046_china_to_purchase.sql — turn a China order into a purchase invoice in SAR.
-- Every linked line becomes a line of a new purchase order (SAR, rate 1):
--   qty   = cartons × pieces per carton
--   cost  = price in yuan × the landed rate (سعر التضريب) worked out at the ORDER's rate:
--           ratio = (goods ¥ + fees in ¥) ÷ goods ¥, fees in ¥ = SAR ÷ order rate (USD × USD rate ÷ order rate)
--           landed rate = ratio × order rate; cost per piece rounded to the halala.
-- The new order points to its China order (source_id) and the China order to it (converted_to);
-- after that the China order is not received or changed on its own. Only adds; re-runnable.
-- =====================================================================
alter table public.purchase_orders add column if not exists source_id uuid references public.purchase_orders(id);
alter table public.purchase_orders add column if not exists converted_to uuid references public.purchase_orders(id);

-- convert_china_order(p): p = {order_id, client_id, user_id, supplier_id?, skip_unlinked?}
create or replace function public.convert_china_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o purchase_orders; v_new uuid; v_no bigint; v_sup uuid; v_rate numeric; v_goods numeric := 0; v_fees numeric; v_ratio numeric; v_factor numeric;
  v_usd numeric := coalesce((select nullif(value->>'USD', '')::numeric from settings where key = 'fx_rates'), 3.75);
  l china_order_lines; v_qty numeric; m int := 0; v_total numeric := 0; v_unlinked int := 0; v_cost numeric;
begin
  select id, po_no into v_new, v_no from purchase_orders where client_id = (p->>'client_id')::uuid;
  if found then return jsonb_build_object('id', v_new, 'po_no', v_no, 'duplicate', true); end if;
  select * into o from purchase_orders where id = (p->>'order_id')::uuid and kind = 'china' for update;
  if not found then raise exception 'not_found'; end if;
  if o.converted_to is not null then raise exception 'converted'; end if;
  if o.status not in ('draft', 'ordered', 'shipped') or exists (select 1 from purchase_receipts where order_id = o.id) then raise exception 'locked'; end if;
  v_sup := coalesce(nullif(p->>'supplier_id', '')::uuid, o.supplier_id);
  if v_sup is null or not exists (select 1 from suppliers where id = v_sup) then raise exception 'bad_supplier'; end if;
  v_rate := o.rate;  -- the order's rate (not the rate paid)

  select coalesce(sum(cartons * per_carton * unit_price), 0) into v_goods from china_order_lines where order_id = o.id;
  select count(*) into v_unlinked from china_order_lines where order_id = o.id and variant_id is null and cartons * per_carton > 0;
  if v_unlinked > 0 and coalesce((p->>'skip_unlinked')::boolean, false) = false then raise exception 'unlinked'; end if;
  v_fees := (o.fee_shipping + o.fee_customs + o.fee_other) * case o.fee_currency when 'CNY' then 1 when 'USD' then v_usd / v_rate else 1 / v_rate end;
  v_ratio := case when v_goods > 0 then (v_goods + v_fees) / v_goods else 1 end;
  v_factor := v_ratio * v_rate;

  insert into purchase_orders (client_id, kind, supplier_id, location_id, currency, rate, status, title, notes, source_id, created_by)
  values ((p->>'client_id')::uuid, 'standard', v_sup, o.location_id, 'SAR', 1, 'ordered',
          coalesce(o.title, 'PO-' || o.po_no), 'China order PO-' || o.po_no, o.id, nullif(p->>'user_id', '')::uuid)
  returning id, po_no into v_new, v_no;
  for l in select * from china_order_lines where order_id = o.id and variant_id is not null order by line_no loop
    v_qty := l.cartons * l.per_carton;
    continue when v_qty <= 0;
    v_cost := round(l.unit_price * v_factor, 2);
    m := m + 1;
    insert into purchase_order_lines (order_id, line_no, variant_id, qty, unit_cost, landed_unit_sar) values (v_new, m, l.variant_id, v_qty, v_cost, v_cost);
    v_total := v_total + round(v_qty * v_cost, 2);
  end loop;
  if m = 0 then raise exception 'no_lines'; end if;
  update purchase_orders set total = v_total where id = v_new;
  update purchase_orders set converted_to = v_new, supplier_id = coalesce(supplier_id, v_sup), updated_at = now() where id = o.id;
  return jsonb_build_object('id', v_new, 'po_no', v_no, 'duplicate', false, 'lines', m, 'total', v_total, 'skipped', v_unlinked, 'factor', round(v_factor, 6));
end;
$$;
revoke all on function public.convert_china_order(jsonb) from public, anon, authenticated;
grant execute on function public.convert_china_order(jsonb) to service_role;
