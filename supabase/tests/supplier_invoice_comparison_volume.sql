-- What the comparison of a supplier invoice costs as orders and invoices pile up (werk-flow/werkflow-planning#1066):
-- each order number is brought into its comparable form once, never once per billed line, and the other invoices'
-- current versions come from one read. Counted with the transaction's own function counters, so no clock and
-- no plan decides. The row counters of hot_read_volume.sql do not show this: pairs built in memory read no row.
begin;
set local track_functions = 'all';

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('10663000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'comparison-volume@example.test', '', now(), '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10663000-0000-4000-8000-000000000010', 'Heizung Ost', '10663000-0000-4000-8000-000000000001', 'VERGLEIV');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('10663000-0000-4000-8000-000000000020', '10663000-0000-4000-8000-000000000010', 'Rohrhandel Muster');
insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('10663000-0000-4000-8000-000000000030', '10663000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
select ('10663000-0000-4000-8000-000000000' || n)::uuid, '10663000-0000-4000-8000-000000000010',
  '10663000-0000-4000-8000-000000000010/' || n, 'beleg.pdf', 'Beleg ' || n, 10, '10663000-0000-4000-8000-000000000001'
from generate_series(101, 106) n;

-- Orders 'AB <first>' to 'AB <last>', each for ten of one article.
create function pg_temp.ordered(first integer, last integer) returns void language sql as $$
  with purchase as (
    insert into public.inventory_purchase_orders (organization_id, supplier_id, location_id, state, operation_id, request,
      created_by, supplier_order_number)
    select '10663000-0000-4000-8000-000000000010', '10663000-0000-4000-8000-000000000020',
      '10663000-0000-4000-8000-000000000030', 'bestellt', gen_random_uuid(), '{}', '10663000-0000-4000-8000-000000000001',
      'AB ' || n
    from generate_series(first, last) n
    returning id
  )
  insert into public.inventory_purchase_order_lines (organization_id, order_id, position, supplier_article_number, short_text,
    quantity, unit_text)
  select '10663000-0000-4000-8000-000000000010', purchase.id, 1, 'SO-1', 'Sonderteil', 10, 'Kolli' from purchase;
$$;
-- An invoice with one line for each of the orders 'AB 1' to 'AB 20'.
create function pg_temp.bill(document integer) returns uuid language sql
set search_path = app_private, public, pg_temp as $$
  select register_supplier_invoice('10663000-0000-4000-8000-000000000001', '10663000-0000-4000-8000-000000000010',
    gen_random_uuid(), ('10663000-0000-4000-8000-000000000' || document)::uuid,
    '10663000-0000-4000-8000-000000000010/' || document, encode(sha256(document::text::bytea), 'hex'), 'typed',
    jsonb_build_object('kind', 'invoice', 'supplier_id', '10663000-0000-4000-8000-000000000020',
      'invoice_number', 'R ' || document, 'net_cents', 100, 'tax_cents', 0, 'gross_cents', 100,
      'taxes', '[{"tax_category":"O","net_cents":100,"tax_cents":0}]'::jsonb, 'lines', (
        select jsonb_agg(jsonb_build_object('name', 'Sonderteil', 'article_number', 'SO-1', 'quantity', 1, 'unit', 'Kolli',
          'order_number', 'ab' || n)) from generate_series(1, 20) n)));
$$;
-- Compares the invoice, holds each line's invoiced quantity against `billed`, and answers how often a number was
-- brought into its comparable form and how often a single invoice's current version was read.
create function pg_temp.calls(invoice uuid, billed integer) returns integer[] language plpgsql as $$
declare
  counted constant regprocedure[] := array['app_private.stated_number_key(text)'::regprocedure,
    'app_private.current_supplier_invoice_revision(uuid, uuid)'::regprocedure];
  earlier constant integer[] := (select array_agg(coalesce(pg_stat_get_xact_function_calls(f), 0) order by n)
    from unnest(counted) with ordinality as c(f, n));
  seen integer[];
begin
  seen := (select array_agg(distinct c.invoiced_quantity::integer) || count(*)::integer
    from app_private.compare_supplier_invoice('10663000-0000-4000-8000-000000000001', '10663000-0000-4000-8000-000000000010',
      invoice, '{}') c);
  if seen is distinct from array[billed, 20] then
    raise exception 'each of 20 lines must find its order, billed % times: %', billed, seen;
  end if;
  return (select array_agg((coalesce(pg_stat_get_xact_function_calls(f), 0) - earlier[n])::integer order by n)
    from unnest(counted) with ordinality as c(f, n));
end $$;

do $$
declare
  invoice uuid;
  few_orders integer[];
  more_orders integer[];
  more_invoices integer[];
begin
  perform pg_temp.ordered(1, 30);
  invoice := pg_temp.bill(101);
  few_orders := pg_temp.calls(invoice, 1);
  if few_orders[1] < 50 or few_orders[2] < 1 then
    raise exception 'the counters must see 30 orders, 20 lines and one version: %', few_orders;
  end if;

  perform pg_temp.ordered(31, 130);
  more_orders := pg_temp.calls(invoice, 1);
  if more_orders is distinct from array[few_orders[1] + 100, few_orders[2]] then
    raise exception 'each of 100 further orders must cost one number, whatever is billed: % after %', more_orders, few_orders;
  end if;

  -- One key for the order number, and two evaluations of the three spellings of a unit.
  perform pg_temp.bill(n) from generate_series(102, 106) n;
  more_invoices := pg_temp.calls(invoice, 6);
  if more_invoices[1] - more_orders[1] > 100 * 7 then
    raise exception 'each of 100 further billed lines must cost up to seven keys, whatever is ordered: % after %',
      more_invoices, more_orders;
  end if;
  if more_invoices[2] is distinct from more_orders[2] then
    raise exception 'the other invoices'' versions must come from one read: % after %', more_invoices, more_orders;
  end if;
end $$;

rollback;
