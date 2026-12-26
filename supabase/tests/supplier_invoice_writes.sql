-- What the pages for incoming invoices write (werk-flow/werkflow-planning#1328): a supplier given by name and
-- proposed to the seller's other invoices, the last day for Skonto alone, and an upload whose refused duplicate
-- leaves nothing behind.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13281000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'invoice-writes-' || n || '@example.test', '', now(), '{}',
  jsonb_build_object('first_name', 'Erika', 'last_name', 'Muster ' || n), now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13281000-0000-4000-8000-000000000010', 'Heizung Nord', '13281000-0000-4000-8000-000000000001', 'SCHREIBA'),
  ('13281000-0000-4000-8000-000000000011', 'Heizung Süd', '13281000-0000-4000-8000-000000000004', 'SCHREIBB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13281000-0000-4000-8000-000000000010', '13281000-0000-4000-8000-000000000002', 'buero'),
  ('13281000-0000-4000-8000-000000000010', '13281000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('13281000-0000-4000-8000-000000000020', '13281000-0000-4000-8000-000000000010', 'Rohrhandel Muster'),
  ('13281000-0000-4000-8000-000000000021', '13281000-0000-4000-8000-000000000010', 'Hallenvermietung Beispiel');
-- Documents 101 to 130 are in the library; 201 belongs to the other organization.
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('13281000-0000-4000-8000-000000000' || n)::uuid, org, org || '/' || n || '/beleg.pdf', 'beleg.pdf',
  'Beleg ' || n, 'invoice', 'application/pdf', 10, uploader
from (select n, '13281000-0000-4000-8000-000000000010'::uuid, '13281000-0000-4000-8000-000000000002'::uuid
    from generate_series(101, 130) n
  union all select 201, '13281000-0000-4000-8000-000000000011', '13281000-0000-4000-8000-000000000004'
) stored(n, org, uploader);

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected then
      raise exception '% raised % (%) instead of %', label, sqlerrm, sqlstate, expected;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;
-- Document `n` with a file of its own, read from structured data and registered by the Büro member.
create function pg_temp.register(n integer, given jsonb, reading jsonb default null) returns uuid language sql as $$
  select public.register_supplier_invoice('13281000-0000-4000-8000-000000000002', '13281000-0000-4000-8000-000000000010',
    gen_random_uuid(), ('13281000-0000-4000-8000-000000000' || n)::uuid,
    '13281000-0000-4000-8000-000000000010/' || n || '/beleg.pdf', encode(sha256(n::text::bytea), 'hex'),
    case when given is not null then 'structured' end, given, '{}', null, reading);
$$;
create function pg_temp.review(invoice uuid, version integer, given jsonb, key uuid default gen_random_uuid(),
  actor uuid default '13281000-0000-4000-8000-000000000001', org uuid default '13281000-0000-4000-8000-000000000010')
returns integer language sql as $$
  select app_private.review_supplier_invoice(actor, org, invoice, version, key, 'structured', given);
$$;
create function pg_temp.set_day(invoice uuid, version integer, day date, key uuid default gen_random_uuid(),
  actor uuid default '13281000-0000-4000-8000-000000000001', org uuid default '13281000-0000-4000-8000-000000000010')
returns integer language sql as $$
  select app_private.set_supplier_invoice_skonto_day(actor, org, invoice, version, key, day);
$$;
create function pg_temp.decide(invoice uuid, version integer, decision text) returns integer language sql as $$
  select app_private.decide_supplier_invoice('13281000-0000-4000-8000-000000000001',
    '13281000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), decision, 'Menge falsch');
$$;
-- An invoice over `hundreds` times 100.00 net with 19 % VAT, whose seller no supplier stands for yet.
create function pg_temp.values_of(number text, hundreds integer, changed jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('kind', 'invoice', 'seller_name', 'Rohrhandel Ostermoor GmbH', 'seller_vat_id', 'DE999000637',
    'invoice_number', number, 'issue_date', '2026-02-02', 'net_cents', 10000 * hundreds, 'tax_cents', 1900 * hundreds,
    'gross_cents', 11900 * hundreds, 'taxes', jsonb_build_array(jsonb_build_object('tax_category', 'S',
      'tax_rate_basis_points', 1900, 'net_cents', 10000 * hundreds, 'tax_cents', 1900 * hundreds)),
    'lines', '[{"name":"Rohr","quantity":"0.12345678901234567890","unit":"MTR","unit_price_cents":"3992.0159680638722554",
      "price_quantity":"100","net_cents":10000},{"name":"Bogen","net_cents":500}]'::jsonb) || changed;
$$;
create function pg_temp.detail(invoice uuid) returns jsonb language sql as $$
  select app_private.get_supplier_invoice('13281000-0000-4000-8000-000000000002', '13281000-0000-4000-8000-000000000010',
    invoice, '2026-03-10');
$$;
-- The version, the current supplier and whether it is a proposal.
create function pg_temp.supplier_of(invoice uuid) returns text language sql as $$
  select concat_ws(' ', detail ->> 'version', coalesce(detail -> 'values' ->> 'supplier_name', 'ohne'),
    case when (detail -> 'values' ->> 'supplier_proposed')::boolean then 'vorgeschlagen' end)
  from pg_temp.detail(invoice) detail;
$$;
create function pg_temp.open_codes(invoice uuid) returns text language sql as $$
  select string_agg(value ->> 'code', ' ' order by ordinality)
  from jsonb_array_elements(pg_temp.detail(invoice) -> 'reading' -> 'findings') with ordinality;
$$;
-- The file `file`, uploaded under the id `n` and no document yet, as the server's route sends it.
create function pg_temp.receive(n integer, file text, given jsonb, key uuid, known uuid[] default '{}',
  reason text default null, uploaded boolean default true, actor uuid default '13281000-0000-4000-8000-000000000002',
  org uuid default '13281000-0000-4000-8000-000000000010') returns uuid language sql as $$
  select public.register_supplier_invoice(actor, org, key, ('13281000-0000-4000-8000-000000000' || n)::uuid,
    org || '/' || n || '/beleg.pdf', encode(sha256(file::bytea), 'hex'), 'structured', given, known, reason,
    '{"rule_check":"passed","findings":[]}', case when uploaded then jsonb_build_object('original_file_name',
      'rechnung.xml', 'mime_type', 'text/xml', 'size_bytes', 4711) end);
$$;
-- What the route answers for a call that must be refused as a duplicate.
create function pg_temp.known_to(statement text) returns jsonb language plpgsql as $$
declare
  ids text;
begin
  begin
    execute statement;
  exception when raise_exception then
    get stacked diagnostics ids = pg_exception_detail;
    if sqlerrm is distinct from 'supplier_invoice_duplicate' then raise; end if;
    return public.get_known_supplier_invoices('13281000-0000-4000-8000-000000000002',
      '13281000-0000-4000-8000-000000000010', array(select jsonb_array_elements_text(ids::jsonb))::uuid[]);
  end;
  raise exception 'no duplicate: %', statement;
end $$;
grant execute on function pg_temp.refused(text, text, text), pg_temp.register(integer, jsonb, jsonb),
  pg_temp.review(uuid, integer, jsonb, uuid, uuid, uuid), pg_temp.set_day(uuid, integer, date, uuid, uuid, uuid),
  pg_temp.decide(uuid, integer, text), pg_temp.values_of(text, integer, jsonb), pg_temp.detail(uuid),
  pg_temp.supplier_of(uuid), pg_temp.open_codes(uuid), pg_temp.known_to(text),
  pg_temp.receive(integer, text, jsonb, uuid, uuid[], text, boolean, uuid, uuid) to service_role;

set local role service_role;

-- A supplier given by name, and what the seller's other invoices get from it.
do $$
declare
  org constant uuid := '13281000-0000-4000-8000-000000000010';
  key constant uuid := gen_random_uuid();
  opened uuid := pg_temp.register(101, pg_temp.values_of('O 1', 1));
  waiting uuid := pg_temp.register(102, pg_temp.values_of('O 2', 2, '{"seller_vat_id":"de 999 000 637"}'));
  same_number uuid := pg_temp.register(103, pg_temp.values_of('o2', 3));
  disputed uuid := pg_temp.register(104, pg_temp.values_of('O 4', 4));
  other_seller uuid := pg_temp.register(105, pg_temp.values_of('O 5', 5, '{"seller_vat_id":"DE999000638"}'));
  without_vat uuid := pg_temp.register(106, pg_temp.values_of('O 6', 6, '{"seller_vat_id":null}'));
  foreign_invoice uuid := public.register_supplier_invoice('13281000-0000-4000-8000-000000000004',
    '13281000-0000-4000-8000-000000000011', gen_random_uuid(), '13281000-0000-4000-8000-000000000201',
    '13281000-0000-4000-8000-000000000011/201/beleg.pdf', encode(sha256('201'), 'hex'), 'structured',
    pg_temp.values_of('O 7', 7));
  read_values constant jsonb := pg_temp.detail(waiting) -> 'values';
  named constant jsonb := pg_temp.values_of('O 1', 1, '{"supplier_name":" Rohrhandel Ostermoor GmbH ",
    "supplier_proposed":true}');
  answer jsonb;
  wrong jsonb;
begin
  perform pg_temp.decide(disputed, 1, 'dispute');
  if pg_temp.review(opened, 1, named, key) is distinct from 2 or pg_temp.review(opened, 1, named, key) is distinct from 2 then
    raise exception 'an assignment and its retry must answer one version';
  end if;
  perform pg_temp.refused('another supplier under a used key', format('select pg_temp.review(%L, 1, %L, %L)', opened,
    named || '{"supplier_name":"Anderer Handel"}', key), 'attempt_changed');
  if (select array_agg(s.name) from public.inventory_suppliers s where s.organization_id = org and s.name ~ 'Ostermoor|Anderer')
    is distinct from array['Rohrhandel Ostermoor GmbH']
    or pg_temp.supplier_of(opened) is distinct from '2 Rohrhandel Ostermoor GmbH' then
    raise exception 'a new name must create one supplier: %', pg_temp.supplier_of(opened);
  end if;

  if pg_temp.supplier_of(waiting) is distinct from '2 Rohrhandel Ostermoor GmbH vorgeschlagen'
    or (pg_temp.detail(waiting) -> 'values') - array['supplier_id', 'supplier_name', 'supplier_proposed']
      is distinct from read_values - array['supplier_id', 'supplier_name', 'supplier_proposed'] then
    raise exception 'the seller''s other invoice must get the proposal and keep every value and its source: % and %',
      read_values, pg_temp.detail(waiting) -> 'values';
  end if;
  answer := pg_temp.detail(waiting) -> 'history' -> 1;
  if answer @> jsonb_build_object('event_type', 'reviewed', 'version', 2, 'actor_name', 'Erika Muster 1', 'value_source',
      'structured', 'supplier_proposed', true) is not true
    or (select array_agg(field) from jsonb_object_keys(answer -> 'changed') field) is distinct from array['supplier_id'] then
    raise exception 'the history must say that the supplier was proposed, and by whose assignment: %', answer;
  end if;
  if pg_temp.supplier_of(same_number) is distinct from '1 ohne' then
    raise exception 'a proposal must make no invoice a duplicate: %', pg_temp.supplier_of(same_number);
  end if;
  if array[pg_temp.supplier_of(disputed), pg_temp.supplier_of(other_seller), pg_temp.supplier_of(without_vat)]
      is distinct from array['2 ohne', '1 ohne', '1 ohne']
    or (select i.version from public.supplier_invoices i where i.id = foreign_invoice) is distinct from 1 then
    raise exception 'only an unchecked invoice of the same seller in the same organization gets a proposal';
  end if;

  -- The name of a supplier that exists, spelled another way, is that supplier.
  perform pg_temp.review(without_vat, 1, pg_temp.values_of('O 6', 6,
    '{"seller_vat_id":null,"supplier_name":"\u00a0\tROHRHANDEL ostermoor gmbh\ufeff\n"}'));
  if pg_temp.supplier_of(without_vat) is distinct from '2 Rohrhandel Ostermoor GmbH' then
    raise exception 'a known name must take the known supplier: %', pg_temp.supplier_of(without_vat);
  end if;
  begin
    perform pg_temp.review(same_number, 1, pg_temp.values_of('o2', 3, '{"supplier_name":"Rohrhandel Ostermoor GmbH"}'));
    raise exception 'succeeded';
  exception when raise_exception then
    get stacked diagnostics answer = pg_exception_detail;
    if sqlerrm is distinct from 'supplier_invoice_duplicate' or answer is distinct from jsonb_build_array(waiting) then
      raise exception 'an assignment that makes a duplicate must be refused with the known invoice: % %', sqlerrm, answer;
    end if;
  end;

  -- A second supplier with this VAT id: nothing is proposed any more.
  perform pg_temp.review(other_seller, 1, pg_temp.values_of('O 5', 5, '{"supplier_id":"13281000-0000-4000-8000-000000000021"}'));
  if pg_temp.supplier_of(same_number) is distinct from '1 ohne' then
    raise exception 'a VAT id of two suppliers must propose none: %', pg_temp.supplier_of(same_number);
  end if;

  foreach wrong in array array['{"supplier_name":"Neu","supplier_id":null}', '{"supplier_name":" \t\u00a0"}', '{"supplier_name":null}',
    jsonb_build_object('supplier_name', repeat('x', 301))]::jsonb[] loop
    perform pg_temp.refused('the name ' || left(wrong::text, 40), format('select pg_temp.review(%L, 1, %L)', same_number,
      pg_temp.values_of('o2', 3, wrong)), 'invalid_input');
  end loop;
  perform pg_temp.refused('a name at the registration', format('select pg_temp.register(107, %L)',
    pg_temp.values_of('O 8', 8, '{"supplier_name":"Neu"}')), 'invalid_input');
  perform pg_temp.refused('a name from an employee', format('select pg_temp.review(%L, 1, %L, actor => %L)', same_number,
    named, '13281000-0000-4000-8000-000000000003'), 'not_authorized');
  perform pg_temp.refused('a name from another organization', format('select pg_temp.review(%L, 1, %L, actor => %L)',
    same_number, named, '13281000-0000-4000-8000-000000000004'), 'not_authorized');
  perform pg_temp.refused('a name on an invoice of another organization', format(
    'select pg_temp.review(%L, 1, %L, actor => %L, org => %L)', same_number, named || '{"supplier_name":"Neu"}',
    '13281000-0000-4000-8000-000000000004', '13281000-0000-4000-8000-000000000011'), 'supplier_invoice_not_found');
  if exists (select 1 from public.inventory_suppliers s where s.name = 'Neu'
      and s.organization_id in (org, '13281000-0000-4000-8000-000000000011')) then
    raise exception 'a refused assignment must create no supplier';
  end if;
end $$;

-- The last day for Skonto alone: the values that were read stay read, a proposal stays a proposal.
do $$
declare
  key constant uuid := gen_random_uuid();
  terms constant jsonb := '{"rule_check":"passed","findings":[{"kind":"not_kept","code":"skonto_terms"}]}';
  read_invoice uuid := pg_temp.register(110, pg_temp.values_of('S 1', 11,
    '{"seller_vat_id":"DE999000639","due_date":"2026-03-30"}'), terms);
  proposed uuid := pg_temp.register(111, pg_temp.values_of('S 2', 12, '{"seller_vat_id":"DE999000639"}'), terms);
  scan uuid := pg_temp.register(112, null);
  earlier jsonb;
  answer jsonb;
begin
  perform pg_temp.review(read_invoice, 1, pg_temp.values_of('S 1', 11, '{"seller_vat_id":"DE999000639",
    "due_date":"2026-03-30","supplier_name":"Skontohandel Muster"}'));
  earlier := pg_temp.detail(proposed) -> 'values';
  if pg_temp.set_day(proposed, 2, '2026-03-12', key) is distinct from 3
    or pg_temp.set_day(proposed, 2, '2026-03-12', key) is distinct from 3 then
    raise exception 'the day and its retry must answer one version';
  end if;
  answer := pg_temp.detail(proposed);
  if answer -> 'values' is distinct from earlier || '{"skonto_until":"2026-03-12"}'
    or answer -> 'values' @> '{"value_source":"structured","supplier_proposed":true}' is not true then
    raise exception 'the day alone must change: % and %', earlier, answer -> 'values';
  end if;
  if answer -> 'history' -> 2 @> '{"event_type":"reviewed","value_source":"structured","actor_name":"Erika Muster 1"}' is not true
    or answer -> 'history' -> 2 -> 'changed' is distinct from '{"skonto_until":"2026-03-12"}'::jsonb then
    raise exception 'the history must name who gave the day beside values that were read: %', answer -> 'history' -> 2;
  end if;
  if pg_temp.open_codes(proposed) is not null or pg_temp.open_codes(read_invoice) is distinct from 'skonto_terms' then
    raise exception 'a saved day must answer the finding of its invoice';
  end if;
  perform pg_temp.set_day(proposed, 3, null);
  if pg_temp.open_codes(proposed) is distinct from 'skonto_terms' or pg_temp.detail(proposed) -> 'values' is distinct from earlier then
    raise exception 'a day taken away must leave the invoice as it was read';
  end if;

  perform pg_temp.refused('another day under a used key', format('select pg_temp.set_day(%L, 2, %L, %L)', proposed,
    '2026-03-13', key), 'attempt_changed');
  perform pg_temp.refused('a day for an older version', format('select pg_temp.set_day(%L, 3, %L)', proposed, '2026-03-13'),
    'stale_version');
  perform pg_temp.refused('a day for version 0', format('select pg_temp.set_day(%L, 0, %L)', proposed, '2026-03-13'),
    'stale_version');
  perform pg_temp.refused('a day without an end', format('select pg_temp.set_day(%L, 4, %L)', proposed, 'infinity'),
    'invalid_input');
  perform pg_temp.refused('a day beside no values', format('select pg_temp.set_day(%L, 1, %L)', scan, '2026-03-13'),
    'invalid_input');
  perform pg_temp.refused('a day from an employee', format('select pg_temp.set_day(%L, 4, %L, actor => %L)', proposed,
    '2026-03-13', '13281000-0000-4000-8000-000000000003'), 'not_authorized');
  perform pg_temp.refused('a day from another organization', format('select pg_temp.set_day(%L, 4, %L, actor => %L)', proposed,
    '2026-03-13', '13281000-0000-4000-8000-000000000004'), 'not_authorized');
  perform pg_temp.refused('a day on an invoice of another organization', format(
    'select pg_temp.set_day(%L, 4, %L, actor => %L, org => %L)', proposed, '2026-03-13',
    '13281000-0000-4000-8000-000000000004', '13281000-0000-4000-8000-000000000011'), 'supplier_invoice_not_found');
  perform pg_temp.decide(proposed, 4, 'approve');
  perform pg_temp.refused('a day on an approved invoice', format('select pg_temp.set_day(%L, 5, %L)', proposed, '2026-03-13'),
    'supplier_invoice_decided');
end $$;

-- The sums per tax rate and of the lines stay in question while only the rates or the lines change places.
do $$
declare
  stated constant jsonb := pg_temp.values_of('T 1', 2, '{"supplier_id":"13281000-0000-4000-8000-000000000020",
    "taxes":[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":10000,"tax_cents":1900},
      {"tax_category":"S","tax_rate_basis_points":700,"net_cents":5000,"tax_cents":350}],
    "lines":[{"name":"Rohr","net_cents":10000},{"name":"Bogen","net_cents":5000}]}');
  reading constant jsonb := '{"rule_check":"passed","findings":[{"kind":"amounts","code":"net_by_tax_rate"},
    {"kind":"amounts","code":"tax_by_tax_rate"},{"kind":"amounts","code":"line_total"}]}';
  invoice uuid := pg_temp.register(115, stated, reading);
begin
  perform pg_temp.review(invoice, 1, jsonb_set(jsonb_set(stated, '{taxes,0,tax_rate_basis_points}', '700'),
    '{taxes,1,tax_rate_basis_points}', '1900') || jsonb_build_object('lines', jsonb_build_array(
      stated #> '{lines,1}', stated #> '{lines,0}', '{"name":"Hinweis"}'::jsonb)));
  if pg_temp.open_codes(invoice) is distinct from 'net_by_tax_rate tax_by_tax_rate line_total' then
    raise exception 'corrected rates, another order of the lines and a line without an amount must answer no sum: %',
      pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 2, jsonb_set(jsonb_set(stated, '{taxes,1,net_cents}', '10000'),
    '{lines,1,net_cents}', '10000'));
  if pg_temp.open_codes(invoice) is distinct from 'tax_by_tax_rate' then
    raise exception 'a corrected net and a corrected line must each answer their own sum: %', pg_temp.open_codes(invoice);
  end if;
  invoice := pg_temp.register(116, stated || '{"invoice_number":"T 2","taxes":[],"lines":[]}', reading);
  perform pg_temp.review(invoice, 1, stated || '{"invoice_number":"T 2","taxes":[{"tax_category":"Z",
    "tax_rate_basis_points":0,"net_cents":0,"tax_cents":0}],"lines":[{"name":"Hinweis","net_cents":0}]}');
  if pg_temp.open_codes(invoice) is distinct from 'net_by_tax_rate tax_by_tax_rate line_total' then
    raise exception 'a tax row and a line over nothing must answer no sum: %', pg_temp.open_codes(invoice);
  end if;
  invoice := pg_temp.register(117, stated || jsonb_build_object('invoice_number', 'T 3',
    'lines', stated -> 'lines' || '{"name":"Hinweis"}'), reading);
  perform pg_temp.review(invoice, 1, stated || '{"invoice_number":"T 3"}');
  if pg_temp.open_codes(invoice) is distinct from 'net_by_tax_rate tax_by_tax_rate' then
    raise exception 'without the line that had no amount, the total of the lines is answered: %', pg_temp.open_codes(invoice);
  end if;
end $$;

-- An upload becomes a filed document and an invoice at once. A refused duplicate leaves neither.
do $$
declare
  org constant uuid := '13281000-0000-4000-8000-000000000010';
  supplier constant jsonb := '{"supplier_id":"13281000-0000-4000-8000-000000000020"}';
  key constant uuid := gen_random_uuid();
  other_key constant uuid := gen_random_uuid();
  first uuid;
  second uuid;
  answer jsonb;
  actor uuid;
begin
  first := pg_temp.receive(301, 'a', pg_temp.values_of('U 1', 7, supplier), key);
  if not exists (select 1 from public.supplier_invoices i join public.documents d on d.id = i.original_document_id
      where i.id = first and i.organization_id = org and d.id = '13281000-0000-4000-8000-000000000301'
        and d.organization_id = org and d.folder_id is null and d.category = 'invoice' and d.filed_at is not null
        and d.retention_class = 'ten_years' and d.document_date = '2026-02-02' and d.display_name = 'rechnung.xml'
        and d.original_file_name = 'rechnung.xml' and d.mime_type = 'text/xml' and d.size_bytes = 4711) then
    raise exception 'an upload must become a filed invoice document in one call';
  end if;
  -- The route's retry finds the document in the library.
  if pg_temp.receive(301, 'a', pg_temp.values_of('U 1', 7, supplier), key, uploaded => false) is distinct from first then
    raise exception 'a retry must answer the first invoice';
  end if;
  perform pg_temp.refused('the same upload twice', format('select pg_temp.receive(301, ''a'', %L, %L)',
    pg_temp.values_of('U 1', 7, supplier), key), 'already_finalized');

  -- The same number, by the supplier; then the same file.
  answer := pg_temp.known_to(format('select pg_temp.receive(302, ''b'', %L, %L)', pg_temp.values_of('u1', 8, supplier),
    other_key));
  if answer #- '{0,registered_at}' is distinct from jsonb_build_array(jsonb_build_object('id', first, 'state', 'to_check',
      'supplier_name', 'Rohrhandel Muster', 'invoice_number', 'U 1', 'gross_cents', 83300))
    or (answer #>> '{0,registered_at}')::timestamptz
      is distinct from (select i.created_at from public.supplier_invoices i where i.id = first) then
    raise exception 'a refused duplicate must name the known invoice: %', answer;
  end if;
  if pg_temp.known_to($q$select pg_temp.receive(303, 'a', '{"kind":"invoice"}', gen_random_uuid())$q$) #>> '{0,id}'
    is distinct from first::text then
    raise exception 'the same file must name the known invoice';
  end if;
  if exists (select 1 from public.documents d where d.id in ('13281000-0000-4000-8000-000000000302',
      '13281000-0000-4000-8000-000000000303'))
    or exists (select 1 from public.document_audit_events e where e.organization_id = org
      and e.document_id = '13281000-0000-4000-8000-000000000302')
    or (select count(*) from public.supplier_invoices i where i.organization_id = org and i.content_hash
      in (encode(sha256('a'), 'hex'), encode(sha256('b'), 'hex'))) is distinct from 1 then
    raise exception 'a refused duplicate must leave no document and no invoice';
  end if;

  -- The person takes it anyway, under the key of the refused call.
  second := pg_temp.receive(302, 'b', pg_temp.values_of('u1', 8, supplier), other_key, array[first], 'Zweite Lieferung');
  if (select e.reason || ' ' || e.duplicate_of_ids::text from public.supplier_invoice_events e
      where e.supplier_invoice_id = second and e.organization_id = org) is distinct from 'Zweite Lieferung {' || first || '}'
    or not exists (select 1 from public.documents d where d.id = '13281000-0000-4000-8000-000000000302'
      and d.filed_at is not null and d.display_name = 'rechnung (1).xml') then
    raise exception 'an invoice taken anyway must keep the known one, the reason and a file name of its own';
  end if;

  -- A document that was in the library before stays there.
  answer := pg_temp.known_to(format('select pg_temp.receive(120, ''c'', %L, gen_random_uuid(), uploaded => false)',
    pg_temp.values_of('U 1', 9, supplier)));
  if (select array_agg((value ->> 'id')::uuid order by value ->> 'id') from jsonb_array_elements(answer))
      is distinct from array[least(first, second), greatest(first, second)]
    or not exists (select 1 from public.documents d where d.id = '13281000-0000-4000-8000-000000000120'
      and d.filed_at is null and d.deleted_at is null) then
    raise exception 'a refused document of the library must stay as it was: %', answer;
  end if;

  -- Another refusal leaves nothing either.
  perform pg_temp.refused('a supplier nobody knows', format('select pg_temp.receive(304, ''d'', %L, gen_random_uuid())',
    pg_temp.values_of('U 4', 10, '{"supplier_id":"13281000-0000-4000-8000-0000000000ff"}')), 'supplier_not_found');
  foreach actor in array array['13281000-0000-4000-8000-000000000003', '13281000-0000-4000-8000-000000000004']::uuid[] loop
    perform pg_temp.refused('an upload of ' || actor, format('select pg_temp.receive(304, ''a'', %L, gen_random_uuid(),
      actor => %L)', pg_temp.values_of('U 4', 10, supplier), actor), 'not_authorized');
    perform pg_temp.refused('a document of ' || actor, format('select pg_temp.receive(120, ''a'', %L, gen_random_uuid(),
      uploaded => false, actor => %L)', pg_temp.values_of('U 4', 10, supplier), actor), 'not_authorized');
    perform pg_temp.refused('known invoices for ' || actor, format('select public.get_known_supplier_invoices(%L, %L, %L)',
      actor, org, array[first]), 'not_authorized');
  end loop;
  if exists (select 1 from public.documents d where d.id = '13281000-0000-4000-8000-000000000304') then
    raise exception 'a refused upload must leave no document';
  end if;
  -- The other organization's own file with the same bytes and number meets nothing, and it reads no foreign one.
  perform pg_temp.receive(201, 'a', pg_temp.values_of('U 1', 7), gen_random_uuid(), uploaded => false,
    actor => '13281000-0000-4000-8000-000000000004', org => '13281000-0000-4000-8000-000000000011');
  if public.get_known_supplier_invoices('13281000-0000-4000-8000-000000000004', '13281000-0000-4000-8000-000000000011',
      array[first]) is distinct from '[]'::jsonb then
    raise exception 'an invoice of another organization is no known one';
  end if;
end $$;
reset role;

do $$
declare
  writer regprocedure;
begin
  foreach writer in array array['app_private.set_supplier_invoice_skonto_day(uuid, uuid, uuid, integer, uuid, date)',
    'public.get_known_supplier_invoices(uuid, uuid, uuid[])'
    ]::regprocedure[] loop
    if not has_function_privilege('service_role', writer, 'execute')
      or exists (select 1 from pg_proc, aclexplode(proacl) grants where oid = writer and grants.grantee = 0)
      or has_function_privilege('anon', writer, 'execute') or has_function_privilege('authenticated', writer, 'execute')
      or exists (select 1 from pg_proc where oid = writer and prosecdef) then
      raise exception '% must be for the server alone, with its own rights', writer;
    end if;
  end loop;
  -- The proposal writes invoices nobody opened, so only an assignment calls it.
  if has_function_privilege('service_role',
    'app_private.propose_supplier_to_unchecked_invoices(uuid, uuid, uuid, text)', 'execute') then
    raise exception 'the proposal must be callable by an assignment alone';
  end if;
end $$;

rollback;
