-- Supplier invoices (werk-flow/werkflow-planning#1063): one record per invoice with its filed original,
-- each set of values as a version of its own, the decisions and the duplicate check.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('10630000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'supplier-invoice-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10630000-0000-4000-8000-000000000010', 'Heizung Nord', '10630000-0000-4000-8000-000000000001', 'EINGANGA'),
  ('10630000-0000-4000-8000-000000000011', 'Heizung Süd', '10630000-0000-4000-8000-000000000004', 'EINGANGB');
insert into public.organization_members (organization_id, user_id, role) values
  ('10630000-0000-4000-8000-000000000010', '10630000-0000-4000-8000-000000000002', 'buero'),
  ('10630000-0000-4000-8000-000000000010', '10630000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('10630000-0000-4000-8000-000000000020', '10630000-0000-4000-8000-000000000010', 'Rohrhandel Muster'),
  ('10630000-0000-4000-8000-000000000021', '10630000-0000-4000-8000-000000000010', 'Hallenvermietung Beispiel'),
  ('10630000-0000-4000-8000-000000000022', '10630000-0000-4000-8000-000000000011', 'Rohrhandel Muster');
insert into public.jobs (id, organization_id, title, job_number, status, created_by) values
  ('10630000-0000-4000-8000-000000000050', '10630000-0000-4000-8000-000000000010', 'Heizung', 'E-50',
    'nicht_bearbeitet', '10630000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
  ('10630000-0000-4000-8000-000000000010', '10630000-0000-4000-8000-000000000050',
    '10630000-0000-4000-8000-000000000003', '10630000-0000-4000-8000-000000000001');
-- Documents 101 to 147 as the library's upload stores them; 201 belongs to the other organization.
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('10630000-0000-4000-8000-000000000' || n)::uuid, org, org || '/' || n || '/beleg.pdf', 'beleg.pdf',
  'Beleg ' || n, 'invoice', 'application/pdf', 10, uploader
from (select n, '10630000-0000-4000-8000-000000000010'::uuid, '10630000-0000-4000-8000-000000000002'::uuid
    from generate_series(101, 147) n
  union all select 201, '10630000-0000-4000-8000-000000000011', '10630000-0000-4000-8000-000000000004'
) stored(n, org, uploader);

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected and sqlstate is distinct from expected then
      raise exception '% raised % (%) instead of %', label, sqlerrm, sqlstate, expected;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;

-- Document `n` with the file `file`, registered by the Büro member unless the call names another.
create function pg_temp.register(n integer, file text, given jsonb, source text default 'structured',
  known uuid[] default '{}', reason text default null, key uuid default gen_random_uuid(),
  actor uuid default '10630000-0000-4000-8000-000000000002',
  org uuid default '10630000-0000-4000-8000-000000000010') returns uuid language sql as $$
  select public.register_supplier_invoice(actor, org, key, ('10630000-0000-4000-8000-000000000' || n)::uuid,
    org || '/' || n || '/beleg.pdf', encode(sha256(file::bytea), 'hex'), source, given, known, reason);
$$;
create function pg_temp.review(invoice uuid, version integer, given jsonb, known uuid[] default '{}',
  reason text default null, source text default 'typed') returns integer language sql as $$
  select app_private.review_supplier_invoice('10630000-0000-4000-8000-000000000002',
    '10630000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), source, given, known, reason);
$$;
create function pg_temp.decide(invoice uuid, version integer, decision text, reason text default null)
returns integer language sql as $$
  select app_private.decide_supplier_invoice('10630000-0000-4000-8000-000000000001',
    '10630000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), decision, reason);
$$;
create function pg_temp.state_of(invoice uuid) returns text language sql as $$
  select state || ' ' || version from public.supplier_invoices where id = invoice;
$$;
-- A plain invoice of the wholesaler: 100.00 net, 19 % VAT.
create function pg_temp.values_of(number text, changed jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('kind', 'invoice', 'supplier_id', '10630000-0000-4000-8000-000000000020',
    'invoice_number', number, 'issue_date', '2026-03-02', 'net_cents', 10000, 'tax_cents', 1900,
    'gross_cents', 11900, 'taxes', '[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":10000,"tax_cents":1900}]'::jsonb)
    || changed;
$$;
grant execute on function pg_temp.refused(text, text, text),
  pg_temp.register(integer, text, jsonb, text, uuid[], text, uuid, uuid, uuid),
  pg_temp.review(uuid, integer, jsonb, uuid[], text, text), pg_temp.decide(uuid, integer, text, text),
  pg_temp.state_of(uuid), pg_temp.values_of(text, jsonb) to service_role;

set local role service_role;

-- Registration: the values as stated, the original filed in the same call, a retry and the file's checks.
do $$
declare
  office constant uuid := '10630000-0000-4000-8000-000000000002';
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  key constant uuid := gen_random_uuid();
  stated constant jsonb := '{"kind":"invoice","supplier_id":"10630000-0000-4000-8000-000000000020",
    "seller_name":"Rohrhandel Muster GmbH","seller_vat_id":"DE 111111111","seller_tax_number":"11/111/11111",
    "invoice_number":"R 1001","issue_date":"2025-11-30","due_date":"2025-12-30","service_start":"2025-11-01",
    "service_end":"2025-11-28","order_number":"B-77","net_cents":20000,"tax_cents":2600,"gross_cents":22600,
    "taxes":[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":10000,"tax_cents":1900},
      {"tax_category":"S","tax_rate_basis_points":700,"net_cents":10000,"tax_cents":700}],
    "lines":[{"name":"Rohr","description":"DN 20","article_number":"4711","order_number":"B-77","quantity":250.5,
      "unit":"MTR","unit_price_cents":3992.015968,"price_quantity":100,"net_cents":10000,"tax_category":"S",
      "tax_rate_basis_points":1900},{"name":"Miete","net_cents":10000}]}';
  invoice uuid;
  document public.documents;
begin
  invoice := pg_temp.register(101, 'a', stated, key => key);
  if not exists (select 1 from public.supplier_invoices i where i.id = invoice and i.organization_id = org
      and i.state = 'to_check' and i.version = 1 and i.created_by = office
      and i.original_document_id = '10630000-0000-4000-8000-000000000101'
      and i.content_hash = encode(sha256('a'::bytea), 'hex'))
    or not exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice
      and r.version = 1 and r.value_source = 'structured' and not r.supplier_proposed
      and to_jsonb(r) @> (stated - array['taxes', 'lines']) and r.created_by = office) then
    raise exception 'a registered invoice must hold every value as stated and wait to be checked';
  end if;
  if (select jsonb_agg(to_jsonb(t) order by t.tax_rate_basis_points desc) @> (stated -> 'taxes')
      from public.supplier_invoice_taxes t join public.supplier_invoice_revisions r on r.id = t.revision_id
      where r.supplier_invoice_id = invoice) is distinct from true
    or (select jsonb_agg(to_jsonb(l) order by l.position) @> (stated -> 'lines') and count(*) = 2
        and min(l.position) = 1 and bool_and(l.price_quantity in (100, 1))
      from public.supplier_invoice_lines l join public.supplier_invoice_revisions r on r.id = l.revision_id
      where r.supplier_invoice_id = invoice) is distinct from true then
    raise exception 'amounts per tax category and rate, and the lines, must be kept as stated';
  end if;
  select * into strict document from public.documents where id = '10630000-0000-4000-8000-000000000101';
  if document.filed_at is null or document.filed_by is distinct from office
    or document.retention_ends_on is distinct from (date '2025-12-31' + interval '10 years')::date
    or not exists (select 1 from public.document_audit_events e where e.document_id = document.id
      and e.event_type = 'filed' and e.actor_id = office) then
    raise exception 'the original must be filed for ten years from the invoice date in the same call';
  end if;
  if not exists (select 1 from public.supplier_invoice_events e where e.supplier_invoice_id = invoice
      and e.event_type = 'registered' and e.state = 'to_check' and e.version = 1 and e.actor_id = office
      and e.attempt_key = key) then
    raise exception 'the registration must leave its history entry';
  end if;

  if pg_temp.register(101, 'a', stated, key => key) is distinct from invoice
    or (select count(*) from public.supplier_invoices i where i.organization_id = org) <> 1 then
    raise exception 'a retried registration must answer the first invoice';
  end if;
  -- The file's hash stands for what the server read from it, so a changed reader repeats the request too.
  if pg_temp.register(101, 'a', stated || '{"invoice_number":"R 1002","gross_cents":1,"lines":[]}', key => key)
      is distinct from invoice
    or (select count(*) from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice) <> 1
    or (select r.invoice_number from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice)
      is distinct from 'R 1001' then
    raise exception 'a retry that read other values from the same file must answer the first invoice unchanged';
  end if;
  perform pg_temp.refused('retry with another file', format($q$select pg_temp.register(101, 'other', %L,
    key => %L)$q$, stated, key), 'attempt_changed');
  perform pg_temp.refused('retry with another document', format($q$select pg_temp.register(102, 'a', %L,
    key => %L)$q$, stated, key), 'attempt_changed');
  perform pg_temp.refused('retry with another duplicate answer', format($q$select pg_temp.register(101, 'a', %L,
    known => array[%L::uuid], reason => 'x', key => %L)$q$, stated, invoice, key), 'attempt_changed');
  perform pg_temp.refused('retry with typed values', format($q$select pg_temp.register(101, 'a', %L, 'typed',
    key => %L)$q$, stated, key), 'attempt_changed');
  perform pg_temp.refused('retry with another chosen supplier', format($q$select pg_temp.register(101, 'a', %L,
    key => %L)$q$, stated || '{"supplier_id":null}', key), 'attempt_changed');
  perform pg_temp.refused('retry without the chosen supplier', format($q$select pg_temp.register(101, 'a', %L,
    key => %L)$q$, stated - 'supplier_id', key), 'attempt_changed');

  perform pg_temp.refused('a file replaced since it was read', format($q$select public.register_supplier_invoice(
    %L, %L, gen_random_uuid(), '10630000-0000-4000-8000-000000000102', 'elsewhere.pdf', repeat('b', 64))$q$,
    office, org), 'document_changed');
  perform pg_temp.refused('a hash that is none', format($q$select public.register_supplier_invoice(
    %L, %L, gen_random_uuid(), '10630000-0000-4000-8000-000000000102', %L, 'b')$q$,
    office, org, org || '/102/beleg.pdf'), 'invalid_input');
  perform pg_temp.refused('no document', $q$select pg_temp.register(999, 'b', null, null)$q$, 'document_not_found');
end $$;

-- Input the record cannot hold is refused, never cut or dropped. Nothing of a refused call stays.
do $$
declare
  given jsonb;
begin
  for given in select pg_temp.values_of('R 9') || change from (values
    ('{"kind":"receipt"}'::jsonb), ('{"kind":null}'), ('{"net_cents":100.5}'), ('{"gross_cents":9007199254740992}'),
    ('{"grossCents":1}'), ('{"issue_date":"infinity"}'), ('{"issue_date":"2026-02-30"}'), ('{"invoice_number":" "}'),
    ('{"service_start":"2026-02-02","service_end":"2026-02-01"}'), ('{"taxes":{}}'), ('{"lines":"none"}'),
    ('{"taxes":[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":1}]}'),
    ('{"taxes":[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":1,"tax_cents":0},
      {"tax_category":"S","tax_rate_basis_points":1900,"net_cents":2,"tax_cents":0}]}'),
    ('{"lines":[{"name":"Rohr","quantity":"NaN"}]}'), ('{"lines":[{"name":"Rohr","price_quantity":0}]}'),
    ('{"lines":[{"name":"Rohr","ean":"1"}]}'), ('{"lines":[{"net_cents":1}]}')) wrong(change)
  loop
    perform pg_temp.refused(given::text, format('select pg_temp.register(102, ''b'', %L)', given), 'invalid_input');
  end loop;
  perform pg_temp.refused('values without their source', $q$select pg_temp.register(102, 'b',
    pg_temp.values_of('R 9'), null)$q$, 'invalid_input');
  perform pg_temp.refused('a source without values', $q$select pg_temp.register(102, 'b', null)$q$, 'invalid_input');
  perform pg_temp.refused('another organization''s supplier', $q$select pg_temp.register(102, 'b',
    pg_temp.values_of('R 9', '{"supplier_id":"10630000-0000-4000-8000-000000000022"}'))$q$, 'supplier_not_found');
  if exists (select 1 from public.documents d where d.id = '10630000-0000-4000-8000-000000000102'
      and (d.filed_at is not null or d.retention_class is not null)) then
    raise exception 'a refused registration must not file the document';
  end if;
end $$;

-- An assigned employee reads a job's documents, so the original has no link and never gets one.
do $$
declare
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  office constant uuid := '10630000-0000-4000-8000-000000000002';
  job constant uuid := '10630000-0000-4000-8000-000000000050';
  link constant text := $q$insert into public.document_links (organization_id, document_id, job_id, created_by)
    values ('10630000-0000-4000-8000-000000000010', %L, '10630000-0000-4000-8000-000000000050',
      '10630000-0000-4000-8000-000000000002')$q$;
begin
  execute format(link, '10630000-0000-4000-8000-000000000103');
  perform pg_temp.refused('original on a job', $q$select pg_temp.register(103, 'c', null, null)$q$, 'document_linked');
  perform pg_temp.refused('job link on an original', format(link, '10630000-0000-4000-8000-000000000101'),
    'document_is_supplier_invoice');
  perform pg_temp.refused('link moved to an original', $q$update public.document_links
    set document_id = '10630000-0000-4000-8000-000000000101'
    where document_id = '10630000-0000-4000-8000-000000000103'$q$, 'document_is_supplier_invoice');

  -- The office may have filed the document in the library before; without the ten-year class it cannot get it.
  perform public.update_document_retention(office, org, '10630000-0000-4000-8000-000000000104', '2026-01-05', 'ten_years');
  perform public.file_document(office, org, '10630000-0000-4000-8000-000000000104');
  if pg_temp.register(104, 'd', null, null) is null then raise exception 'a filed original must register'; end if;
  perform public.file_document(office, org, '10630000-0000-4000-8000-000000000105');
  perform pg_temp.refused('filed without the class', $q$select pg_temp.register(105, 'e', null, null)$q$, 'document_filed');
end $$;

-- The supplier: proposed from the seller's VAT id on earlier invoices, unless the call names it or its absence.
do $$
declare
  vat constant jsonb := '{"seller_vat_id":"de111111111"}';
  invoice uuid;
begin
  invoice := pg_temp.register(106, 'f', (pg_temp.values_of('R 1006') - 'supplier_id') || vat);
  if not exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice
      and r.supplier_id = '10630000-0000-4000-8000-000000000020' and r.supplier_proposed) then
    raise exception 'a known VAT id must propose its supplier';
  end if;
  invoice := pg_temp.register(107, 'g', (pg_temp.values_of('R 1007') - 'supplier_id')
    || '{"seller_vat_id":"DE222222222"}');
  perform pg_temp.refused('approval without a supplier', format('select pg_temp.decide(%L, 1, ''approve'')', invoice),
    'supplier_missing');
  perform pg_temp.review(invoice, 1, pg_temp.values_of('R 1007', vat || '{"supplier_id":null}'));
  if exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice
      and r.supplier_id is not null) then
    raise exception 'a supplier the office left empty must stay empty';
  end if;
  -- The VAT id now stands for two suppliers: no proposal is better than a wrong one.
  perform pg_temp.review(invoice, 2, pg_temp.values_of('R 1007', vat ||
    '{"supplier_id":"10630000-0000-4000-8000-000000000021"}'));
  invoice := pg_temp.register(108, 'h', (pg_temp.values_of('R 1008') - 'supplier_id') || vat);
  if exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice
      and (r.supplier_id is not null or r.supplier_proposed)) then
    raise exception 'an ambiguous VAT id must propose no supplier';
  end if;
end $$;

-- Review: a plain PDF gets its values, a correction keeps the stated ones beside it.
do $$
declare
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  office constant uuid := '10630000-0000-4000-8000-000000000002';
  key constant uuid := gen_random_uuid();
  invoice uuid := pg_temp.register(109, 'i', null, null);
  corrected constant jsonb := pg_temp.values_of('R 1009', '{"lines":[{"name":"Rohr","net_cents":10000}]}');
begin
  if exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice)
    or (select d.retention_class from public.documents d where d.id = '10630000-0000-4000-8000-000000000109')
      is distinct from 'ten_years' then
    raise exception 'an original without values must register, filed for ten years';
  end if;
  perform pg_temp.refused('approval without values', format('select pg_temp.decide(%L, 1, ''approve'')', invoice),
    'supplier_missing');
  perform pg_temp.review(invoice, 1, pg_temp.values_of('R 1090', '{"lines":[{"name":"Rohre","net_cents":9000}]}'),
    source => 'proposed');
  if app_private.review_supplier_invoice(office, org, invoice, 2, key, 'typed', corrected) is distinct from 3
    or app_private.review_supplier_invoice(office, org, invoice, 2, key, 'typed', corrected) is distinct from 3 then
    raise exception 'a retried review must answer its first version';
  end if;
  if (select array_agg(r.version || ' ' || r.value_source || ' ' || r.invoice_number || ' ' || l.name order by r.version)
      from public.supplier_invoice_revisions r join public.supplier_invoice_lines l on l.revision_id = r.id
      where r.supplier_invoice_id = invoice)
    is distinct from array['2 proposed R 1090 Rohre', '3 typed R 1009 Rohr']
    or (select array_agg(e.event_type || ' ' || e.version order by e.version) from public.supplier_invoice_events e
      where e.supplier_invoice_id = invoice) is distinct from array['registered 1', 'reviewed 2', 'reviewed 3'] then
    raise exception 'the stated values must stay beside the corrected ones, each with its history entry';
  end if;
  perform pg_temp.refused('review of an older version', format('select pg_temp.review(%L, 2, pg_temp.values_of(''R 1''))',
    invoice), 'stale_version');
  perform pg_temp.refused('review without values', format('select pg_temp.review(%L, 3, null)', invoice), 'invalid_input');
end $$;

-- Decisions: every state change, its way out and its refusals.
do $$
declare
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  admin_id constant uuid := '10630000-0000-4000-8000-000000000001';
  key constant uuid := gen_random_uuid();
  invoice uuid := pg_temp.register(110, 'j', pg_temp.values_of('R 1010'));
  wrong text;
begin
  foreach wrong in array array['dispute', 'reject', 'reopen'] loop
    perform pg_temp.refused(wrong || ' without a reason', format('select pg_temp.decide(%L, 1, %L, E'' \t'')', invoice, wrong),
      'reason_required');
  end loop;
  perform pg_temp.refused('unknown decision', format('select pg_temp.decide(%L, 1, ''pay'', ''x'')', invoice), 'invalid_input');
  perform pg_temp.refused('reopening what is open', format('select pg_temp.decide(%L, 1, ''reopen'', ''x'')', invoice),
    'decision_not_allowed');
  perform pg_temp.decide(invoice, 1, 'dispute', 'Menge falsch');
  perform pg_temp.refused('second dispute', format('select pg_temp.decide(%L, 2, ''dispute'', ''x'')', invoice),
    'decision_not_allowed');
  perform pg_temp.review(invoice, 2, pg_temp.values_of('R 1010', '{"order_number":"B-1"}'));
  if pg_temp.state_of(invoice) is distinct from 'disputed 3' then
    raise exception 'a correction must leave a disputed invoice disputed';
  end if;
  if app_private.decide_supplier_invoice(admin_id, org, invoice, 3, key, 'approve') is distinct from 4
    or app_private.decide_supplier_invoice(admin_id, org, invoice, 3, key, 'approve') is distinct from 4
    or pg_temp.state_of(invoice) is distinct from 'approved 4' then
    raise exception 'a retried approval must answer its first version';
  end if;
  perform pg_temp.refused('retry with another decision', format($q$select app_private.decide_supplier_invoice(
    %L, %L, %L, 3, %L, 'reject', 'x')$q$, admin_id, org, invoice, key), 'attempt_changed');
  perform pg_temp.refused('correction of an approved invoice', format(
    'select pg_temp.review(%L, 4, pg_temp.values_of(''R 1010''))', invoice), 'supplier_invoice_decided');
  foreach wrong in array array['approve', 'dispute', 'reject'] loop
    perform pg_temp.refused(wrong || ' of an approved invoice', format('select pg_temp.decide(%L, 4, %L, ''x'')', invoice, wrong),
      'decision_not_allowed');
  end loop;
  perform pg_temp.decide(invoice, 4, 'reopen', 'Preis falsch');
  perform pg_temp.review(invoice, 5, pg_temp.values_of('R 1010'));
  perform pg_temp.decide(invoice, 6, 'reject', 'Nicht bestellt');
  perform pg_temp.refused('correction of a rejected invoice', format(
    'select pg_temp.review(%L, 7, pg_temp.values_of(''R 1010''))', invoice), 'supplier_invoice_decided');
  perform pg_temp.refused('approval of a rejected invoice', format('select pg_temp.decide(%L, 7, ''approve'')', invoice),
    'decision_not_allowed');
  perform pg_temp.decide(invoice, 7, 'reopen', 'Doch bestellt');
  perform pg_temp.decide(invoice, 8, 'dispute', 'Menge falsch');
  perform pg_temp.decide(invoice, 9, 'reopen', 'Geklärt');
  perform pg_temp.decide(invoice, 10, 'dispute', 'Preis falsch');
  perform pg_temp.decide(invoice, 11, 'reject', 'Keine Einigung');
  perform pg_temp.refused('decision on an older version', format('select pg_temp.decide(%L, 11, ''reopen'', ''x'')', invoice),
    'stale_version');
  perform pg_temp.decide(invoice, 12, 'reopen', 'Doch bestellt');
  perform pg_temp.decide(invoice, 13, 'approve');
  if (select array_agg(e.event_type || ':' || e.state || ':' || coalesce(e.reason, '-') order by e.version)
      from public.supplier_invoice_events e where e.supplier_invoice_id = invoice)
    is distinct from array['registered:to_check:-', 'disputed:disputed:Menge falsch', 'reviewed:disputed:-',
      'approved:approved:-', 'reopened:to_check:Preis falsch', 'reviewed:to_check:-', 'rejected:rejected:Nicht bestellt',
      'reopened:to_check:Doch bestellt', 'disputed:disputed:Menge falsch', 'reopened:to_check:Geklärt',
      'disputed:disputed:Preis falsch', 'rejected:rejected:Keine Einigung', 'reopened:to_check:Doch bestellt',
      'approved:approved:-'] then
    raise exception 'each decision must leave its state and reason in the history';
  end if;

  -- The seller sends a rejected invoice again under its number: it registers beside the rejected one and is
  -- approved. The rejected one reopens without naming it, because its own values did not change.
  invoice := pg_temp.register(132, 'wrong', pg_temp.values_of('R 1132'));
  perform pg_temp.decide(invoice, 1, 'reject', 'Falscher Betrag');
  perform pg_temp.decide(pg_temp.register(133, 'right', pg_temp.values_of('R 1132'), known => array[invoice],
    reason => 'Ersetzt die abgelehnte Rechnung'), 1, 'approve');
  perform pg_temp.decide(invoice, 2, 'reopen', 'Irrtum');
  if pg_temp.state_of(invoice) is distinct from 'to_check 3' then
    raise exception 'a rejected invoice must reopen after its replacement was approved';
  end if;
end $$;

-- Approval needs amounts that add up. A credit note and a negative invoice keep the sign they state.
do $$
declare
  given jsonb;
  invoice uuid;
  n integer := 110;
begin
  for given in select change from (values ('{"gross_cents":11901}'::jsonb), ('{"tax_cents":1901,"gross_cents":11901}'),
    ('{"net_cents":10001,"gross_cents":11901}'), ('{"taxes":[]}'), ('{"gross_cents":null}')) wrong(change)
  loop
    n := n + 1;
    invoice := pg_temp.register(n, 'sum' || n, pg_temp.values_of('S ' || n, given));
    perform pg_temp.refused(given::text, format('select pg_temp.decide(%L, 1, ''approve'')', invoice), 'amounts_do_not_add_up');
  end loop;
  for given in select change from (values
    ('{"kind":"credit_note"}'::jsonb),
    ('{"net_cents":-10000,"tax_cents":-1900,"gross_cents":-11900,"taxes":[{"tax_category":"S",
      "tax_rate_basis_points":1900,"net_cents":-10000,"tax_cents":-1900}]}'),
    ('{"tax_cents":0,"gross_cents":10000,"taxes":[{"tax_category":"AE","tax_rate_basis_points":0,"net_cents":10000,"tax_cents":0}]}'),
    ('{"tax_cents":0,"gross_cents":10000,"taxes":[{"tax_category":"O","net_cents":10000,"tax_cents":0}]}')) right_sum(change)
  loop
    n := n + 1;
    invoice := pg_temp.register(n, 'sum' || n, pg_temp.values_of('S ' || n, given));
    perform pg_temp.decide(invoice, 1, 'approve');
    if not exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice
        and to_jsonb(r) @> (pg_temp.values_of('S ' || n, given) - 'taxes')) then
      raise exception 'an approved document must keep its kind and signs: %', given;
    end if;
  end loop;
end $$;

-- Duplicates: the same file and the same supplier and number are refused until named; the rest is a hint.
do $$
declare
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  office constant uuid := '10630000-0000-4000-8000-000000000002';
  first constant uuid := pg_temp.register(121, 'dup', pg_temp.values_of('D 1'));
  second uuid;
  third uuid;
  found record;
begin
  perform pg_temp.refused('same file', $q$select pg_temp.register(122, 'dup', null, null)$q$, 'supplier_invoice_duplicate');
  perform pg_temp.refused('same document again', $q$select pg_temp.register(121, 'dup', null, null)$q$,
    'supplier_invoice_duplicate');
  perform pg_temp.refused('same number written differently', $q$select pg_temp.register(122, 'other',
    pg_temp.values_of(' d1', '{"gross_cents":1}'))$q$, 'supplier_invoice_duplicate');
  perform pg_temp.refused('found invoice without a reason', format($q$select pg_temp.register(122, 'dup', null, null,
    array[%L]::uuid[], ' ')$q$, first), 'reason_required');
  perform pg_temp.refused('another invoice named', format($q$select pg_temp.register(122, 'dup', null, null,
    array[%L]::uuid[], 'x')$q$, gen_random_uuid()), 'supplier_invoice_duplicate');
  second := pg_temp.register(122, 'dup', pg_temp.values_of('D 2'), known => array[first], reason => 'Zwei Rechnungen');
  if not exists (select 1 from public.supplier_invoice_events e where e.supplier_invoice_id = second
      and e.duplicate_of_ids = array[first] and e.reason = 'Zwei Rechnungen') then
    raise exception 'an accepted duplicate must keep the found invoice and the reason';
  end if;
  perform pg_temp.refused('one of two found invoices named', format($q$select pg_temp.register(123, 'dup', null, null,
    array[%L]::uuid[], 'x')$q$, first), 'supplier_invoice_duplicate');

  -- A correction meets the same check when it changes the supplier or the number, and only then.
  third := pg_temp.register(123, 'third', pg_temp.values_of('D 3', '{"supplier_id":"10630000-0000-4000-8000-000000000021"}'));
  perform pg_temp.refused('correction to a known number', format($q$select pg_temp.review(%L, 1, pg_temp.values_of('D 1'))$q$,
    third), 'supplier_invoice_duplicate');
  perform pg_temp.review(third, 1, pg_temp.values_of('D 1'), array[first], 'Nummer doppelt vergeben');
  perform pg_temp.review(third, 2, pg_temp.values_of('D 1', '{"order_number":"B-9"}'));
  perform pg_temp.review(second, 1, pg_temp.values_of('D 2', '{"order_number":"B-9"}'));

  -- The same supplier, amount and day alone is a hint.
  select * into strict found from app_private.find_supplier_invoice_duplicates(office, org, null,
    '10630000-0000-4000-8000-000000000020', 'D 99', '2026-03-02', 11900) f where f.supplier_invoice_id = first;
  if (found.same_file, found.same_number, found.same_amount) is distinct from (false, false, true)
    or found.state is distinct from 'to_check' then
    raise exception 'the same supplier, amount and day must be found as a hint: %', found;
  end if;
  select * into strict found from app_private.find_supplier_invoice_duplicates(office, org,
    encode(sha256('dup'::bytea), 'hex'), '10630000-0000-4000-8000-000000000020', 'D1', '2026-03-03', 11900, second) f
    where f.supplier_invoice_id = first;
  if (found.same_file, found.same_number, found.same_amount) is distinct from (true, true, false) then
    raise exception 'the same file and number must be found: %', found;
  end if;
  if exists (select 1 from app_private.find_supplier_invoice_duplicates(office, org,
      encode(sha256('dup'::bytea), 'hex'), null, null, null, null, second) f
      where f.supplier_invoice_id is distinct from first)
    or exists (select 1 from app_private.find_supplier_invoice_duplicates(office, org, null,
      '10630000-0000-4000-8000-000000000021', 'D 1', '2026-03-02', 11900) f
      where f.supplier_invoice_id in (first, second, third)) then
    raise exception 'neither the invoice itself nor another supplier''s belongs among the duplicates';
  end if;
end $$;

-- `employee` and another organization reach nothing; each organization checks only its own invoices.
do $$
declare
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  other_org constant uuid := '10630000-0000-4000-8000-000000000011';
  other_admin constant uuid := '10630000-0000-4000-8000-000000000004';
  invoice constant uuid := (select id from public.supplier_invoices
    where original_document_id = '10630000-0000-4000-8000-000000000110' and organization_id = org);
  foreign_invoice uuid;
  actor uuid;
begin
  foreach actor in array array['10630000-0000-4000-8000-000000000003'::uuid, other_admin] loop
    perform pg_temp.refused('registration', format('select pg_temp.register(104, ''d'', null, null, actor => %L)', actor),
      'not_authorized');
    perform pg_temp.refused('review', format($q$select app_private.review_supplier_invoice(%L, %L, %L, 12, gen_random_uuid(),
      'typed', '{"kind":"invoice"}')$q$, actor, org, invoice), 'not_authorized');
    perform pg_temp.refused('decision', format($q$select app_private.decide_supplier_invoice(%L, %L, %L, 12,
      gen_random_uuid(), 'reopen', 'x')$q$, actor, org, invoice), 'not_authorized');
    perform pg_temp.refused('duplicates', format($q$select app_private.find_supplier_invoice_duplicates(%L, %L, null, null,
      null, null, null)$q$, actor, org), 'not_authorized');
  end loop;
  perform pg_temp.refused('foreign document', format($q$select public.register_supplier_invoice(%L, %L,
    gen_random_uuid(), '10630000-0000-4000-8000-000000000130', %L, repeat('c', 64))$q$, other_admin, other_org,
    org || '/130/beleg.pdf'), 'document_not_found');
  perform pg_temp.refused('foreign review', format($q$select app_private.review_supplier_invoice(%L, %L, %L, 12,
    gen_random_uuid(), 'typed', '{"kind":"invoice"}')$q$, other_admin, other_org, invoice), 'supplier_invoice_not_found');
  perform pg_temp.refused('foreign decision', format($q$select app_private.decide_supplier_invoice(%L, %L, %L, 12,
    gen_random_uuid(), 'reopen', 'x')$q$, other_admin, other_org, invoice), 'supplier_invoice_not_found');
  -- The same file and number in another organization is no duplicate, and its VAT id proposes nothing there.
  perform pg_temp.register(131, 'vat', pg_temp.values_of('R 1131', '{"seller_vat_id":"DE333333333"}'));
  foreign_invoice := pg_temp.register(201, 'a', '{"kind":"invoice","seller_vat_id":"DE333333333","invoice_number":"R 1001"}',
    actor => other_admin, org => other_org);
  if not exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = foreign_invoice
      and r.supplier_id is null) then
    raise exception 'another organization''s invoices must not propose a supplier';
  end if;
end $$;
reset role;

-- No client role reaches a row or a function, and no writer changes what is recorded. That the history and
-- the values refuse every change is in security_boundaries.sql.
do $$
declare
  relation text;
  client text;
  invoice constant uuid := (select id from public.supplier_invoices
    where original_document_id = '10630000-0000-4000-8000-000000000101'
      and organization_id = '10630000-0000-4000-8000-000000000010');
  revision constant uuid := (select id from public.supplier_invoice_revisions
    where supplier_invoice_id = invoice and version = 1);
  undecided constant uuid := (select id from public.supplier_invoices where state = 'to_check' and version > 0
    and organization_id = '10630000-0000-4000-8000-000000000010' order by id limit 1);
begin
  foreach relation in array array['supplier_invoices', 'supplier_invoice_revisions', 'supplier_invoice_taxes',
    'supplier_invoice_lines', 'supplier_invoice_events'] loop
    foreach client in array array['anon', 'authenticated'] loop
      if has_any_column_privilege(client, 'public.' || relation, 'SELECT,INSERT,UPDATE,REFERENCES')
        or has_table_privilege(client, 'public.' || relation, 'DELETE,TRUNCATE') then
        raise exception '% can reach %', client, relation;
      end if;
    end loop;
    -- The server writes only through the functions, which keep every rule in one place.
    if has_any_column_privilege('service_role', 'public.' || relation, 'INSERT,UPDATE')
      or has_table_privilege('service_role', 'public.' || relation, 'DELETE,TRUNCATE') then
      raise exception 'the server can write % past the functions', relation;
    end if;
  end loop;
  if exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
      and proname ~ 'supplier_invoice' and (has_function_privilege('anon', oid, 'execute')
        or has_function_privilege('authenticated', oid, 'execute'))) then
    raise exception 'a client role can execute a supplier invoice function';
  end if;
  -- Besides a link, evidence of an Arbeitsnachweis and a personnel document open a file to an employee.
  perform pg_temp.refused('an original as evidence', $q$insert into public.work_artifact_revision_documents
      (id, organization_id, revision_id, document_id, relation, created_by)
    values (gen_random_uuid(), '10630000-0000-4000-8000-000000000010', gen_random_uuid(),
      '10630000-0000-4000-8000-000000000101', 'supporting_evidence', gen_random_uuid())$q$, 'document_is_supplier_invoice');
  perform pg_temp.refused('an original as a personnel document', $q$insert into public.personnel_documents
      (organization_id, employee_record_id, document_id, document_type, access_class)
    values ('10630000-0000-4000-8000-000000000010', gen_random_uuid(), '10630000-0000-4000-8000-000000000101', 'x',
      (enum_range(null::public.personnel_document_access_class))[1])$q$, 'document_is_supplier_invoice');
  update public.documents set retention_class = 'ten_years', filed_at = now(), filed_by = uploaded_by
  where id = '10630000-0000-4000-8000-000000000143';
  insert into public.personnel_documents (organization_id, employee_record_id, document_id, document_type, access_class)
  select organization_id, id, '10630000-0000-4000-8000-000000000143', 'x',
    (enum_range(null::public.personnel_document_access_class))[1]
  from public.employee_records where user_id = '10630000-0000-4000-8000-000000000003';
  perform pg_temp.refused('a filed personnel document', $q$select pg_temp.register(143, 'p', null, null)$q$, 'document_linked');
  perform pg_temp.refused('a deleted invoice', format('delete from public.supplier_invoices where id = %L', invoice),
    'supplier_invoice_immutable');
  perform pg_temp.refused('another original', format('insert into public.supplier_invoice_events (organization_id,
      supplier_invoice_id, event_type, state, version, actor_id, attempt_key)
    values (''10630000-0000-4000-8000-000000000010'', %1$L, ''reviewed'', ''to_check'', 2, gen_random_uuid(), gen_random_uuid());
    update public.supplier_invoices set version = 2, original_document_id = ''10630000-0000-4000-8000-000000000130''
    where id = %1$L', invoice), 'supplier_invoice_immutable');
  perform pg_temp.refused('a state without its history', format('update public.supplier_invoices set state = ''approved'',
    version = version + 1 where id = %L', invoice), 'supplier_invoice_immutable');
  perform pg_temp.refused('a rejection recorded as a review', format('insert into public.supplier_invoice_events
      (organization_id, supplier_invoice_id, event_type, state, version, actor_id, attempt_key)
    select organization_id, id, ''reviewed'', ''rejected'', version + 1, gen_random_uuid(), gen_random_uuid()
    from public.supplier_invoices where id = %1$L;
    update public.supplier_invoices set state = ''rejected'', version = version + 1 where id = %1$L', undecided),
    'supplier_invoice_immutable');
  perform pg_temp.refused('an invoice registered as rejected', format('with added as (insert into public.supplier_invoices
      (organization_id, original_document_id, content_hash, created_by)
      select organization_id, original_document_id, content_hash, created_by from public.supplier_invoices where id = %1$L
      returning organization_id, id)
    insert into public.supplier_invoice_events
      (organization_id, supplier_invoice_id, event_type, state, version, actor_id, attempt_key)
    select organization_id, id, ''registered'', ''rejected'', 1, gen_random_uuid(), gen_random_uuid() from added;
    update public.supplier_invoices set state = ''rejected'', version = 1
    where version = 0 and organization_id = ''10630000-0000-4000-8000-000000000010''', undecided),
    'supplier_invoice_immutable');
  perform pg_temp.refused('a tax amount added later', format('insert into public.supplier_invoice_taxes (organization_id,
    revision_id, tax_category, net_cents, tax_cents) values (''10630000-0000-4000-8000-000000000010'', %L, ''E'', 1, 0)',
    revision), 'supplier_invoice_immutable');
  perform pg_temp.refused('a line added later', format('insert into public.supplier_invoice_lines (organization_id,
    revision_id, position, name) values (''10630000-0000-4000-8000-000000000010'', %L, 3, ''x'')', revision),
    'supplier_invoice_immutable');
end $$;

-- PostgREST exposes the registration, so its rights are the boundary: the server alone may call it, not a
-- client that sends an office member's id, and the name in app_private is gone.
do $$
declare
  client text;
  register constant regprocedure :=
    'public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text, jsonb, jsonb)';
begin
  if not has_function_privilege('service_role', register, 'execute')
    or has_function_privilege('anon', register, 'execute')
    or has_function_privilege('authenticated', register, 'execute')
    or exists (select 1 from pg_proc, aclexplode(proacl) grants where oid = register and grants.grantee = 0) then
    raise exception 'someone other than the server may register a supplier invoice';
  end if;
  if not exists (select 1 from pg_proc where oid = register and not prosecdef
    and proconfig = array['search_path=""']) then
    raise exception 'the registration runs with other rights or another search_path';
  end if;
  if (select count(*) from pg_proc where proname = 'register_supplier_invoice') is distinct from 1 then
    raise exception 'the registration has a second entry';
  end if;
  foreach client in array array['anon', 'authenticated'] loop
    execute format('set local role %I', client);
    begin
      perform public.register_supplier_invoice('10630000-0000-4000-8000-000000000002',
        '10630000-0000-4000-8000-000000000010', gen_random_uuid(), '10630000-0000-4000-8000-000000000142',
        '10630000-0000-4000-8000-000000000010/142/beleg.pdf', repeat('9', 64));
      raise exception '% registered a supplier invoice', client;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $$;

-- What a direct call of a writing step and an incomplete earlier invoice must not get past.
set local role service_role;
do $$
declare
  org constant uuid := '10630000-0000-4000-8000-000000000010';
  office constant uuid := '10630000-0000-4000-8000-000000000002';
  employee constant uuid := '10630000-0000-4000-8000-000000000003';
  invoice uuid;
  duplicate uuid;
  given jsonb;
begin
  -- An earlier invoice with the VAT id but no supplier hides neither the supplier nor the duplicate. Without
  -- the presort an aggregate meets the rows as they come, the empty supplier first.
  perform set_config('enable_presorted_aggregate', 'off', true);
  -- It is disputed, so that the next one's supplier is not proposed to it.
  perform pg_temp.decide(pg_temp.register(147, 'v0', pg_temp.values_of('V0',
    '{"seller_vat_id":"DE 999999999","supplier_id":null}')), 1, 'dispute', 'Menge falsch');
  invoice := pg_temp.register(140, 'v1', pg_temp.values_of('V1', '{"supplier_id":null}'));
  perform pg_temp.register(141, 'v2', pg_temp.values_of('V2', '{"seller_vat_id":"DE 999999999"}'));
  perform pg_temp.refused('a duplicate behind an empty supplier', format('select pg_temp.register(142, ''v3'', %L)',
    pg_temp.values_of('V2', '{"seller_vat_id":"DE999999999"}') - 'supplier_id'), 'supplier_invoice_duplicate');

  perform pg_temp.refused('values for a version nobody saw', format('select app_private.write_supplier_invoice_version(
    %L, %L, %L, 10, gen_random_uuid(), ''typed'', %L)', office, org, invoice, pg_temp.values_of('V9')), 'stale_version');
  perform pg_temp.refused('values from an employee', format('select app_private.write_supplier_invoice_version(
    %L, %L, %L, 1, gen_random_uuid(), ''typed'', %L)', employee, org, invoice, pg_temp.values_of('V9')), 'not_authorized');
  perform pg_temp.refused('an original nobody filed', format('select app_private.write_supplier_invoice_version(
    %L, %L, gen_random_uuid(), 0, gen_random_uuid(), ''typed'', %L, p_document_id => %L, p_content_hash => %L)', office, org,
    pg_temp.values_of('V9'), '10630000-0000-4000-8000-000000000142', repeat('9', 64)), 'document_not_found');
  foreach given in array array['{"seller_name":{"name":"A","iban":"demo"}}', '{"lines":[{"name":["x"]}]}',
    '{"issue_date":"01.02.2025"}', '{"service_end":"2026-3-2"}']::jsonb[] loop
    perform pg_temp.refused('values of another shape: ' || given::text, format('select pg_temp.review(%L, 1, %L)', invoice,
      pg_temp.values_of('V1', given)), 'invalid_input');
  end loop;
  -- A named duplicate stays named when a correction only writes its number another way.
  duplicate := pg_temp.register(142, 'v4', pg_temp.values_of('V 2'), known => array(select id
    from public.supplier_invoices where original_document_id = '10630000-0000-4000-8000-000000000141'),
    reason => 'Zweitschrift');
  perform pg_temp.review(duplicate, 1, pg_temp.values_of('v2', '{"order_number":"B-9"}'));
  perform pg_temp.refused('a review of version 0', format('select pg_temp.review(%L, 0, %L)', invoice,
    pg_temp.values_of('V1')), 'stale_version');
  perform pg_temp.refused('a review of the last version', format('select pg_temp.review(%L, 2147483647, %L)', invoice,
    pg_temp.values_of('V1')), 'stale_version');
  perform pg_temp.refused('a decision on the last version', format('select pg_temp.decide(%L, 2147483647, ''approve'')',
    invoice), 'stale_version');
  perform pg_temp.refused('a decision under a used key', format('select app_private.write_supplier_invoice_decision(
    %L, %L, %L, 1, (select attempt_key from public.supplier_invoice_events where supplier_invoice_id = %3$L),
    ''reject'', ''x'')', office, org, invoice), 'invalid_input');
  perform pg_temp.refused('a decision by an employee', format('select app_private.write_supplier_invoice_decision(
    %L, %L, %L, 1, gen_random_uuid(), ''reject'', ''x'')', employee, org, invoice), 'not_authorized');
end $$;

-- A retry of a registration without values, and of one with values somebody typed or accepted.
do $$
declare
  key uuid := gen_random_uuid();
  invoice uuid := pg_temp.register(144, 'retry 144', null, null, key => key);
  given record;
begin
  -- The reader can take values from the file since: the invoice stays as it was registered.
  if pg_temp.register(144, 'retry 144', pg_temp.values_of('R 144') - 'supplier_id', key => key) is distinct from invoice
    or pg_temp.register(144, 'retry 144', null, null, key => key) is distinct from invoice
    or exists (select 1 from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice) then
    raise exception 'a retry of a registration without values must answer it unchanged';
  end if;
  perform pg_temp.refused('typed values for a registration without', format($q$select pg_temp.register(144, 'retry 144',
    pg_temp.values_of('R 144'), 'typed', key => %L)$q$, key), 'attempt_changed');

  for given in select * from (values (145, 'typed'), (146, 'proposed')) stored(document, source) loop
    key := gen_random_uuid();
    invoice := pg_temp.register(given.document, given.source, pg_temp.values_of('R ' || given.document), given.source,
      key => key);
    if pg_temp.register(given.document, given.source, pg_temp.values_of('R ' || given.document), given.source,
        key => key) is distinct from invoice then
      raise exception 'a retry with the same % values must answer the first invoice', given.source;
    end if;
    perform pg_temp.refused('other values, ' || given.source, format($q$select pg_temp.register(%L, %L,
      pg_temp.values_of('R other'), %2$L, key => %3$L)$q$, given.document, given.source, key), 'attempt_changed');
  end loop;
end $$;
reset role;

set constraints all immediate;
rollback;
