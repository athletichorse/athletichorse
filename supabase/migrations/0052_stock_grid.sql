-- Stock balances page: one row per item, one column per branch/store, a search box under every column
-- (code, name, sale price, cost, each store, total). Safe to run again.
create or replace function public.stock_grid(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_locs uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'locations', '[]'::jsonb)) x), '{}');
  v_ar boolean := coalesce(p->>'locale', 'en') = 'ar';
  v_zero boolean := coalesce((p->>'show_no_stock')::boolean, false);
  v_limit int := least(greatest(coalesce((p->>'limit')::int, 100), 1), 20000);
  v_q text := lower(btrim(coalesce(p->>'q', '')));
  f jsonb; v_col text; v_op text; v_val text; v_pat text; v_expr text; v_loc uuid;
  v_where text;
  v_total bigint; v_rows jsonb; v_sums jsonb;
begin
  -- items with a balance in the chosen stores; with "show items without stock" also every active item
  v_where := '(exists (select 1 from stock_levels s where s.variant_id = v.id and s.location_id = any($1) and s.qty <> 0)'
          || case when v_zero then ' or (v.active and pr.active and not pr.is_service))' else ')' end;
  if v_q <> '' and length(v_q) <= 80 then
    v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_where := v_where || format(' and (lower(pr.name_en) like %1$L or lower(pr.name_ar) like %1$L or lower(coalesce(v.sku, '''')) like %1$L
                                    or exists (select 1 from product_codes c where c.variant_id = v.id and lower(c.code) like %1$L))', v_pat);
  end if;

  for f in select * from jsonb_array_elements(coalesce(p->'filters', '[]'::jsonb)) loop
    v_col := f->>'col'; v_op := f->>'op'; v_val := btrim(coalesce(f->>'v', ''));
    continue when v_val = '' or length(v_val) > 80;
    if v_col in ('code', 'name') then
      v_pat := replace(replace(replace(v_val, '\', '\\'), '%', '\%'), '_', '\_');
      v_pat := case v_op when 'starts' then v_pat || '%' when 'ends' then '%' || v_pat when 'eq' then v_pat else '%' || v_pat || '%' end;
      v_expr := case v_col
        when 'code' then format('(v.sku ilike %1$L or exists (select 1 from product_codes c where c.variant_id = v.id and c.code ilike %1$L))', v_pat)
        else format('(pr.name_en ilike %1$L or pr.name_ar ilike %1$L)', v_pat) end;
    elsif v_col in ('price', 'cost', 'total') or v_col like 'loc:%' then
      continue when v_val !~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$';
      if v_col like 'loc:%' then
        begin v_loc := substr(v_col, 5)::uuid; exception when others then continue; end;
        continue when not (v_loc = any(v_locs));
        v_expr := format('coalesce((select s.qty from stock_levels s where s.variant_id = v.id and s.location_id = %L::uuid), 0)', v_loc);
      else
        v_expr := case v_col
          when 'price' then 'price_now(v.price, v.sale_price, v.sale_from, v.sale_to)'
          when 'cost' then 'v.cost'
          else 'coalesce((select sum(s.qty) from stock_levels s where s.variant_id = v.id and s.location_id = any($1)), 0)' end;
      end if;
      v_expr := v_expr || case v_op when 'gt' then ' > ' when 'gte' then ' >= ' when 'lt' then ' < ' when 'lte' then ' <= ' else ' = ' end || format('%L::numeric', v_val);
    else
      continue;
    end if;
    v_where := v_where || ' and ' || v_expr;
  end loop;

  execute format($q$
    with m as (
      select v.id, v.product_id, v.sku, pr.name_en, pr.name_ar,
             concat_ws(' / ', v.option1, v.option2, v.option3) as options,
             price_now(v.price, v.sale_price, v.sale_from, v.sale_to)::numeric(12,2) as price, v.cost
        from product_variants v
        join products pr on pr.id = v.product_id
       where %1$s),
    pick as (select * from m order by %2$s, sku nulls last limit %3$s),
    lv as (select s.variant_id, s.location_id, s.qty from stock_levels s join m on m.id = s.variant_id where s.location_id = any($1) and s.qty <> 0)
    select (select count(*) from m),
           coalesce((select jsonb_agg(jsonb_build_object(
              'variant_id', k.id, 'product_id', k.product_id, 'sku', k.sku, 'name_en', k.name_en, 'name_ar', k.name_ar,
              'options', k.options, 'price', k.price, 'cost', k.cost,
              'by', coalesce((select jsonb_object_agg(l.location_id, l.qty) from lv l where l.variant_id = k.id), '{}'::jsonb),
              'bad', coalesce((select jsonb_object_agg(c.location_id, jsonb_build_array(c.damaged, c.partial)) from stock_condition c
                                where c.variant_id = k.id and c.location_id = any($1) and (c.damaged > 0 or c.partial > 0)), '{}'::jsonb))
              order by %2$s, k.sku nulls last) from pick k), '[]'::jsonb),
           coalesce((select jsonb_object_agg(location_id, q) from (select location_id, sum(qty) q from lv group by location_id) z), '{}'::jsonb)
  $q$, v_where, case when v_ar then 'coalesce(nullif(name_ar, ''''), name_en)' else 'name_en' end, v_limit)
  using v_locs
  into v_total, v_rows, v_sums;

  return jsonb_build_object('total', v_total, 'rows', v_rows, 'sums', v_sums);
end;
$$;

revoke all on function public.stock_grid(jsonb) from public, anon, authenticated;
grant execute on function public.stock_grid(jsonb) to service_role;
