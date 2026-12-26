-- Incoming invoices past the 1,000 rows one answer of the API holds (werk-flow/werkflow-planning#1328): the pages of
-- the list hold every invoice once, and one assigned supplier is proposed to every waiting invoice of its seller.
-- A dialog's choice of credit notes, expected credits or orders holds every one of them too (#1333).
-- The hint of a duplicate and a proposal cost the same, however many invoices the supplier has. Counted with the
-- transaction's own function counters, so no clock and no plan decides.
begin;
set local track_functions = 'all';

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('13281000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'invoice-pages-volume@example.test', '', now(), '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13281000-0000-4000-8000-000000000010', 'Heizung West', '13281000-0000-4000-8000-000000000001', 'SEITENV');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('13281000-0000-4000-8000-000000000020', '13281000-0000-4000-8000-000000000010', 'Rohrhandel Muster');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
values ('13281000-0000-4000-8000-000000000100', '13281000-0000-4000-8000-000000000010',
  '13281000-0000-4000-8000-000000000010/1', 'beleg.pdf', 'Beleg', 10, '13281000-0000-4000-8000-000000000001');

-- Invoices `first` to `last` of one supplier, all registered at the same moment and due on one of seven days, as
-- the registration leaves them.
create function pg_temp.fill(first integer, last integer, supplier uuid default '13281000-0000-4000-8000-000000000020',
  vat_id text default null) returns void language plpgsql as $$
begin
  insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, created_by, created_at)
  select ('13281000-0000-4000-8000-1' || lpad(n::text, 11, '0'))::uuid, '13281000-0000-4000-8000-000000000010',
    '13281000-0000-4000-8000-000000000100', lpad(to_hex(n), 64, '0'), '13281000-0000-4000-8000-000000000001', '2026-02-02'
  from generate_series(first, last) n;
  insert into public.supplier_invoice_revisions (organization_id, supplier_invoice_id, version, value_source, kind,
    supplier_id, seller_vat_id, invoice_number, issue_date, due_date, gross_cents, created_by)
  select i.organization_id, i.id, 1, 'typed', 'invoice', supplier, vat_id, 'R ' || n, '2026-02-02',
    date '2026-04-01' + n % 7, n, i.created_by
  from generate_series(first, last) n
  join public.supplier_invoices i on i.id = ('13281000-0000-4000-8000-1' || lpad(n::text, 11, '0'))::uuid;
  insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, actor_id,
    attempt_key)
  select i.organization_id, i.id, 'registered', 'to_check', 1, i.created_by, gen_random_uuid()
  from public.supplier_invoices i where i.organization_id = '13281000-0000-4000-8000-000000000010' and i.version = 0;
  update public.supplier_invoices set version = 1
  where organization_id = '13281000-0000-4000-8000-000000000010' and version = 0;
end $$;
create function pg_temp.page(page integer, size integer) returns jsonb language sql as $$
  select app_private.list_supplier_invoice_page('13281000-0000-4000-8000-000000000001', '13281000-0000-4000-8000-000000000010',
    'to_check', '', page, size, '2026-03-10');
$$;
-- How many single invoices' current versions a page of ten rows reads.
create function pg_temp.versions_read() returns bigint language plpgsql as $$
declare
  counted constant oid := 'app_private.current_supplier_invoice_revision(uuid, uuid)'::regprocedure;
  earlier constant bigint := coalesce(pg_stat_get_xact_function_calls(counted), 0);
begin
  if jsonb_array_length(pg_temp.page(1, 10) -> 'rows') is distinct from 10 then
    raise exception 'the page must hold ten rows';
  end if;
  return coalesce(pg_stat_get_xact_function_calls(counted), 0) - earlier;
end $$;

do $$
declare
  few bigint;
  many bigint;
  listed uuid[] := '{}';
  answer jsonb;
begin
  perform pg_temp.fill(1, 20);
  few := pg_temp.versions_read();
  perform pg_temp.fill(21, 1050);
  many := pg_temp.versions_read();
  -- A plan may read a row's own version once more; the supplier's other invoices would add a thousand each.
  if few < 10 or many > 2 * few then
    raise exception 'a row must not cost more with 1050 invoices of its supplier than with 20: % after %', many, few;
  end if;

  for n in 1..11 loop
    answer := pg_temp.page(n, 100);
    if (answer ->> 'total')::integer is distinct from 1050 then
      raise exception 'page % must say how many invoices there are: %', n, answer -> 'total';
    end if;
    listed := listed || array(select (value ->> 'id')::uuid
      from jsonb_array_elements(answer -> 'rows') with ordinality order by ordinality);
  end loop;
  if listed is distinct from (select array_agg(r.supplier_invoice_id order by r.due_date, r.supplier_invoice_id)
    from public.supplier_invoice_revisions r where r.organization_id = '13281000-0000-4000-8000-000000000010') then
    raise exception 'eleven pages must hold all 1050 invoices once, by due day: % rows', cardinality(listed);
  end if;
end $$;

do $$
declare
  org constant uuid := '13281000-0000-4000-8000-000000000010';
  counted constant oid := 'app_private.current_supplier_invoice_revision(uuid, uuid)'::regprocedure;
  earlier bigint;
  versions bigint;
  proposed bigint;
begin
  perform pg_temp.fill(2000, 3001, null, 'DE999000637');
  earlier := coalesce(pg_stat_get_xact_function_calls(counted), 0);
  perform app_private.review_supplier_invoice('13281000-0000-4000-8000-000000000001', org,
    '13281000-0000-4000-8000-100000002000', 1, gen_random_uuid(), 'typed',
    '{"kind":"invoice","invoice_number":"R 2000","seller_vat_id":"DE999000637","supplier_name":"Rohrhandel Muster"}');
  versions := coalesce(pg_stat_get_xact_function_calls(counted), 0) - earlier;
  select count(*) into proposed from public.supplier_invoice_revisions r
  where r.organization_id = org and r.version = 2 and r.supplier_proposed
    and r.supplier_id = '13281000-0000-4000-8000-000000000020';
  if proposed is distinct from 1001::bigint then
    raise exception 'every waiting invoice of the seller must get the proposal: %', proposed;
  end if;
  -- The organization has 2052 invoices. A proposal that read the supplier's others would add a thousand each.
  if versions > 10 * 2052 then
    raise exception 'a proposal must not cost more the more invoices the supplier has: % versions read', versions;
  end if;
end $$;

-- 1,001 approved credit notes, 1,001 expected credits and 1,001 orders of one supplier: each choice names them all, and
-- the balances and versions behind it come from one read, not from one per row.
insert into public.inventory_suppliers (id, organization_id, name) values
  ('13281000-0000-4000-8000-000000000021', '13281000-0000-4000-8000-000000000010', 'Kältehandel Muster');
insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('13281000-0000-4000-8000-000000000030', '13281000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
insert into public.inventory_purchase_orders (organization_id, supplier_id, location_id, state, operation_id, request,
  created_by, supplier_order_number)
select '13281000-0000-4000-8000-000000000010', '13281000-0000-4000-8000-000000000021', '13281000-0000-4000-8000-000000000030',
  'bestellt', gen_random_uuid(), '{}', '13281000-0000-4000-8000-000000000001', 'AB ' || n
from generate_series(1, 1001) n;
-- Document 5000 is the invoice, 5001 to 6001 are the credit notes.
insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, created_by)
select ('13281000-0000-4000-8000-1' || lpad(n::text, 11, '0'))::uuid, '13281000-0000-4000-8000-000000000010',
  '13281000-0000-4000-8000-000000000100', lpad(to_hex(n), 64, '0'), '13281000-0000-4000-8000-000000000001'
from generate_series(5000, 6001) n;
insert into public.supplier_invoice_revisions (organization_id, supplier_invoice_id, version, value_source, kind,
  supplier_id, invoice_number, net_cents, tax_cents, gross_cents, created_by)
select i.organization_id, i.id, 1, 'typed', case n when 5000 then 'invoice' else 'credit_note' end,
  '13281000-0000-4000-8000-000000000021', 'G ' || n, stated.cents, 0, stated.cents, i.created_by
from generate_series(5000, 6001) n
join public.supplier_invoices i on i.id = ('13281000-0000-4000-8000-1' || lpad(n::text, 11, '0'))::uuid
cross join lateral (select case n when 5000 then 10000000 else n end as cents) stated;
insert into public.supplier_invoice_taxes (organization_id, revision_id, tax_category, net_cents, tax_cents)
select r.organization_id, r.id, 'O', r.net_cents, 0 from public.supplier_invoice_revisions r
where r.organization_id = '13281000-0000-4000-8000-000000000010' and r.invoice_number like 'G %';
insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, actor_id, attempt_key)
select i.organization_id, i.id, entry.kind, entry.state, entry.version, i.created_by, gen_random_uuid()
from public.supplier_invoices i
cross join (values ('registered', 'to_check', 1), ('approved', 'approved', 2)) entry (kind, state, version)
where i.organization_id = '13281000-0000-4000-8000-000000000010' and i.version = 0;
update public.supplier_invoices set version = 1
where organization_id = '13281000-0000-4000-8000-000000000010' and version = 0;
update public.supplier_invoices i set version = 2, state = 'approved'
where i.organization_id = '13281000-0000-4000-8000-000000000010' and exists (select 1 from public.supplier_invoice_events e
  where e.supplier_invoice_id = i.id and e.event_type = 'approved');
insert into public.supplier_expected_credits (organization_id, supplier_invoice_id, gross_cents, reason, recorded_by, attempt_key)
select '13281000-0000-4000-8000-000000000010', '13281000-0000-4000-8000-100000005000', n, 'Menge',
  '13281000-0000-4000-8000-000000000001', gen_random_uuid()
from generate_series(1, 1001) n;

do $$
declare
  actor constant uuid := '13281000-0000-4000-8000-000000000001';
  org constant uuid := '13281000-0000-4000-8000-000000000010';
  counted constant regprocedure[] := array['app_private.supplier_invoice_balances(uuid, uuid, date)'::regprocedure,
    'app_private.current_supplier_invoice_revision(uuid, uuid)'::regprocedure];
  earlier constant bigint[] := (select array_agg(coalesce(pg_stat_get_xact_function_calls(f), 0) order by n)
    from unnest(counted) with ordinality as c(f, n));
  calls bigint[];
  found integer[];
begin
  found := array[jsonb_array_length(app_private.get_credit_notes_for_expected_credit(actor, org, (
      select c.id from public.supplier_expected_credits c where c.organization_id = org and c.gross_cents = 1001))),
    jsonb_array_length(app_private.get_expected_credits_for_note(actor, org, '13281000-0000-4000-8000-100000005001')
      -> 'expected_credits')];
  calls := (select array_agg(coalesce(pg_stat_get_xact_function_calls(f), 0) - earlier[n] order by n)
    from unnest(counted) with ordinality as c(f, n));
  if found is distinct from array[1001, 1001] then
    raise exception 'each choice must hold every credit note and every expected credit: %', found;
  end if;
  if calls is distinct from array[2, 0]::bigint[] then
    raise exception 'each choice must read the balances once and no version by itself: %', calls;
  end if;

  if (select concat_ws(' ', count(*), count(distinct r ->> 'id'), min((page ->> 'total')::integer)) from generate_series(1, 11) n
      cross join lateral app_private.list_orders_for_supplier_invoice(actor, org, '13281000-0000-4000-8000-100000005000', '',
        n, 100) page
      cross join lateral jsonb_array_elements(page -> 'rows') r) is distinct from '1001 1001 1001' then
    raise exception 'eleven pages must hold all 1001 orders once';
  end if;
  if app_private.list_supplier_invoice_page(actor, org, 'credit_expected') @> '{"total":1,"credit_expected_count":1}'
    is not true then
    raise exception 'an invoice with 1001 expected credits is one invoice';
  end if;
end $$;

rollback;
