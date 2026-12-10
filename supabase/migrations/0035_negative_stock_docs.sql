-- =====================================================================
-- 0035_negative_stock_docs.sql — the "no stock below zero" switch
-- (setting block_negative_stock) now also stops transfers and write-offs
-- that would take a store below zero, not only till sales.
-- Documents made without internet (they already happened) are always accepted:
-- stock_docs.offline marks them. Replaces apply_stock_change and post_stock_doc2
-- (same as before plus the offline flag). Safe to run more than once.
-- =====================================================================

alter table public.stock_docs add column if not exists offline boolean not null default false;

create or replace function public.apply_stock_change(
  p_location uuid, p_variant uuid, p_change numeric, p_kind text,
  p_doc uuid, p_user uuid, p_ref_type text default null, p_ref_id uuid default null)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare v_after numeric(12,3); v_block boolean;
begin
  insert into stock_levels (location_id, variant_id, qty, updated_at)
  values (p_location, p_variant, p_change, now())
  on conflict (location_id, variant_id) do update set qty = stock_levels.qty + excluded.qty, updated_at = now()
  returning qty into v_after;
  if v_after < 0 and p_change < 0 then
    v_block := coalesce((select (value #>> '{}')::boolean from settings where key = 'block_negative_stock'), false);
    if v_block and p_kind = 'sale' and p_ref_type = 'invoice'
       and not exists (select 1 from invoices where id = p_ref_id and offline_temp_no is not null) then
      raise exception 'not_enough_stock: % available', (v_after - p_change)::numeric(12,3);
    end if;
    if v_block and p_kind in ('transfer_out', 'write_off') and p_doc is not null
       and not coalesce((select offline from stock_docs where id = p_doc), false) then
      raise exception 'not_enough_stock: % available', (v_after - p_change)::numeric(12,3);
    end if;
  end if;
  insert into stock_movements (doc_id, kind, location_id, variant_id, qty_change, qty_after, ref_type, ref_id, created_by)
  values (p_doc, p_kind, p_location, p_variant, p_change, v_after, p_ref_type, p_ref_id, p_user);
  return v_after;
end;
$$;
revoke all on function public.apply_stock_change(uuid, uuid, numeric, text, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.apply_stock_change(uuid, uuid, numeric, text, uuid, uuid, text, uuid) to service_role;

create or replace function public.post_stock_doc2(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc uuid; v_no bigint; l jsonb; v uuid; v_qty numeric(12,3); v_cur numeric(12,3); n int := 0;
  v_kind text := p->>'kind'; v_loc uuid := (p->>'location_id')::uuid; v_to uuid := nullif(p->>'to_location_id', '')::uuid;
  v_user uuid := nullif(p->>'user_id', '')::uuid; v_reason text := nullif(p->>'reason', '');
begin
  select id, doc_no into v_doc, v_no from stock_docs where client_id = (p->>'client_id')::uuid;
  if found then return jsonb_build_object('doc_id', v_doc, 'doc_no', v_no, 'duplicate', true); end if;
  if v_kind not in ('receipt', 'transfer', 'write_off', 'count', 'adjust') then raise exception 'Unknown stock document kind %', v_kind; end if;
  if jsonb_typeof(p->'lines') <> 'array' or jsonb_array_length(p->'lines') = 0 then raise exception 'A stock document needs at least one line'; end if;
  if v_kind = 'write_off' and v_reason is null then raise exception 'reason_required'; end if;
  if v_kind = 'transfer' and (v_to is null or v_to = v_loc) then raise exception 'bad_target'; end if;

  insert into stock_docs (client_id, kind, location_id, to_location_id, note, reason, status, created_by, approved_by, request_id, offline)
  values ((p->>'client_id')::uuid, v_kind, v_loc, case when v_kind = 'transfer' then v_to end, coalesce(p->>'note', ''),
          case when v_kind = 'write_off' then v_reason end, case when v_kind = 'transfer' then 'in_transit' else 'done' end,
          v_user, nullif(p->>'approved_by', '')::uuid, nullif(p->>'request_id', '')::uuid, coalesce((p->>'offline')::boolean, false))
  returning id, doc_no into v_doc, v_no;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v := (l->>'variant_id')::uuid;
    v_qty := (l->>'qty')::numeric(12,3);
    if not exists (select 1 from product_variants pv join products pr on pr.id = pv.product_id where pv.id = v and not pr.is_service) then
      raise exception 'Item % does not exist or is a service (no stock)', v;
    end if;
    v_cur := coalesce((select qty from stock_levels where location_id = v_loc and variant_id = v), 0);
    n := n + 1;
    insert into stock_doc_lines (doc_id, line_no, variant_id, qty, system_qty, unit_price)
    values (v_doc, n, v, v_qty, case when v_kind = 'count' then v_cur end,
            coalesce((select price from variant_search where variant_id = v), 0));
    if v_kind = 'count' then
      if v_qty < 0 then raise exception 'Counted quantity cannot be negative'; end if;
      if v_qty <> v_cur then perform apply_stock_change(v_loc, v, v_qty - v_cur, 'count', v_doc, v_user); end if;
    elsif v_kind = 'adjust' then
      if v_qty = 0 then raise exception 'Adjustment cannot be zero'; end if;
      perform apply_stock_change(v_loc, v, v_qty, 'adjust', v_doc, v_user);
    else
      if v_qty <= 0 then raise exception 'Quantity must be greater than zero'; end if;
      if v_kind = 'receipt' then perform apply_stock_change(v_loc, v, v_qty, 'receipt', v_doc, v_user);
      elsif v_kind = 'write_off' then perform apply_stock_change(v_loc, v, -v_qty, 'write_off', v_doc, v_user);
      elsif v_kind = 'transfer' then perform apply_stock_change(v_loc, v, -v_qty, 'transfer_out', v_doc, v_user);
      end if;
    end if;
  end loop;

  update stock_docs set lines = n where id = v_doc;
  if nullif(p->>'request_id', '') is not null then
    update stock_requests set status = 'converted', transfer_doc_id = v_doc where id = (p->>'request_id')::uuid and status = 'open';
  end if;
  return jsonb_build_object('doc_id', v_doc, 'doc_no', v_no, 'duplicate', false, 'lines', n);
end;
$$;
revoke all on function public.post_stock_doc2(jsonb) from public, anon, authenticated;
grant execute on function public.post_stock_doc2(jsonb) to service_role;
