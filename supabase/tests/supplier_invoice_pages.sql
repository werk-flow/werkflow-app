-- What the pages for incoming invoices read (werk-flow/werkflow-planning#1328): the list in the order of its
-- deadlines, and one invoice with its values, open findings, possible duplicates, history and next step.
-- Every read names its day, so no clock decides.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13280000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'invoice-pages-' || n || '@example.test', '', now(), '{}',
  jsonb_build_object('first_name', 'Erika', 'last_name', 'Muster ' || n), now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13280000-0000-4000-8000-000000000010', 'Heizung Nord', '13280000-0000-4000-8000-000000000001', 'SEITENA'),
  ('13280000-0000-4000-8000-000000000011', 'Heizung Süd', '13280000-0000-4000-8000-000000000004', 'SEITENB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13280000-0000-4000-8000-000000000010', '13280000-0000-4000-8000-000000000002', 'buero'),
  ('13280000-0000-4000-8000-000000000010', '13280000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('13280000-0000-4000-8000-000000000020', '13280000-0000-4000-8000-000000000010', 'Rohrhandel Muster');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('13280000-0000-4000-8000-000000000' || n)::uuid, '13280000-0000-4000-8000-000000000010',
  '13280000-0000-4000-8000-000000000010/' || n || '/beleg.pdf', 'beleg.pdf', 'Beleg ' || n, 'invoice',
  'application/pdf', 10, '13280000-0000-4000-8000-000000000002'
from generate_series(101, 130) n;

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
-- Document `n` with a file of its own, registered by the Büro member.
create function pg_temp.register(n integer, given jsonb, reading jsonb default null, key uuid default gen_random_uuid(),
  known uuid[] default '{}', reason text default null) returns uuid language sql as $$
  select public.register_supplier_invoice('13280000-0000-4000-8000-000000000002', '13280000-0000-4000-8000-000000000010',
    key, ('13280000-0000-4000-8000-000000000' || n)::uuid, '13280000-0000-4000-8000-000000000010/' || n || '/beleg.pdf',
    encode(sha256(n::text::bytea), 'hex'), case when given is not null then 'structured' end, given, known, reason, reading);
$$;
create function pg_temp.review(invoice uuid, version integer, given jsonb) returns integer language sql as $$
  select public.review_supplier_invoice('13280000-0000-4000-8000-000000000001',
    '13280000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), 'typed', given);
$$;
create function pg_temp.decide(invoice uuid, version integer, decision text, reason text default 'Menge falsch')
returns integer language sql as $$
  select public.decide_supplier_invoice('13280000-0000-4000-8000-000000000001',
    '13280000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), decision, reason);
$$;
-- An invoice of the wholesaler over `hundreds` times 100.00 net with 19 % VAT, so that no two share an amount.
create function pg_temp.values_of(number text, hundreds integer, changed jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('kind', 'invoice', 'supplier_id', '13280000-0000-4000-8000-000000000020', 'seller_name',
    'Rohrhandel Muster GmbH', 'invoice_number', number, 'issue_date', '2026-02-02', 'net_cents', 10000 * hundreds,
    'tax_cents', 1900 * hundreds, 'gross_cents', 11900 * hundreds, 'taxes', jsonb_build_array(jsonb_build_object(
      'tax_category', 'S', 'tax_rate_basis_points', 1900, 'net_cents', 10000 * hundreds, 'tax_cents', 1900 * hundreds)))
    || changed;
$$;
create function pg_temp.page(state text default null, search text default '', page integer default 1,
  size integer default 50, today date default '2026-03-10') returns jsonb language sql as $$
  select public.list_supplier_invoice_page('13280000-0000-4000-8000-000000000002', '13280000-0000-4000-8000-000000000010',
    state, search, page, size, today);
$$;
-- The page's rows by number, or by file name where nobody gave a number.
create function pg_temp.named(page jsonb) returns text language sql as $$
  select string_agg(coalesce(value ->> 'invoice_number', value ->> 'document_name'), ', ' order by ordinality)
  from jsonb_array_elements(page -> 'rows') with ordinality;
$$;
create function pg_temp.detail(invoice uuid) returns jsonb language sql as $$
  select public.get_supplier_invoice('13280000-0000-4000-8000-000000000002', '13280000-0000-4000-8000-000000000010',
    invoice, '2026-03-10');
$$;
create function pg_temp.open_codes(invoice uuid) returns text language sql as $$
  select string_agg(value ->> 'code', ' ' order by ordinality)
  from jsonb_array_elements(pg_temp.detail(invoice) -> 'reading' -> 'findings') with ordinality;
$$;
grant execute on function pg_temp.refused(text, text, text), pg_temp.register(integer, jsonb, jsonb, uuid, uuid[], text),
  pg_temp.review(uuid, integer, jsonb), pg_temp.decide(uuid, integer, text, text), pg_temp.values_of(text, integer, jsonb),
  pg_temp.page(text, text, integer, integer, date), pg_temp.named(jsonb), pg_temp.detail(uuid), pg_temp.open_codes(uuid)
  to service_role;

set local role service_role;

-- The order, its pages, the states, the search and the counts.
do $$
declare
  skonto_terms constant jsonb := '{"rule_check":"passed","findings":[{"kind":"not_kept","code":"skonto_terms"}]}';
  disputed uuid;
  approved uuid;
  answer jsonb;
begin
  answer := pg_temp.page('to_check');
  if answer is distinct from '{"total":0,"has_any":false,"to_check_count":0,"disputed_count":0,"credit_expected_count":0,"rows":[]}'::jsonb then
    raise exception 'an organization without an invoice must read an empty page: %', answer;
  end if;
  perform pg_temp.register(101, pg_temp.values_of('GUTSCHRIFT', 1, '{"kind":"credit_note"}'));
  perform pg_temp.register(102, pg_temp.values_of('SKONTO-VORBEI', 2, '{"due_date":"2026-03-18","skonto_until":"2026-03-09"}'));
  perform pg_temp.register(103, pg_temp.values_of('FÄLLIG', 3, '{"due_date":"2026-03-15"}'));
  perform pg_temp.register(104, pg_temp.values_of('FÄLLIG-SPÄTER-DA', 4, '{"due_date":"2026-03-15"}'));
  perform pg_temp.register(105, pg_temp.values_of('SKONTO', 5, '{"due_date":"2026-03-20","skonto_until":"2026-03-12"}'));
  perform pg_temp.register(106, pg_temp.values_of('SKONTO-HEUTE', 6, '{"due_date":"2026-03-30","skonto_until":"2026-03-10"}'));
  perform pg_temp.register(107, pg_temp.values_of('ÜBERFÄLLIG', 7, '{"due_date":"2026-03-01"}'));
  perform pg_temp.register(108, pg_temp.values_of('OHNE-TAG', 8, '{"supplier_id":null}'), skonto_terms);
  perform pg_temp.register(109, null, '{"rule_check":"no_data","findings":[{"kind":"format","code":"no_structured_data"}]}');

  answer := pg_temp.page('to_check');
  if pg_temp.named(answer) is distinct from 'Beleg 109, OHNE-TAG, ÜBERFÄLLIG, SKONTO-HEUTE, SKONTO, FÄLLIG, '
    || 'FÄLLIG-SPÄTER-DA, SKONTO-VORBEI, GUTSCHRIFT' then
    raise exception 'the nearest deadline comes first, an unknown one before it: %', pg_temp.named(answer);
  end if;
  if (select string_agg(coalesce(value ->> 'deadline', '-'), ' ' order by ordinality)
      from jsonb_array_elements(answer -> 'rows') with ordinality) is distinct from
      '- - 2026-03-01 2026-03-10 2026-03-12 2026-03-15 2026-03-15 2026-03-18 -' then
    raise exception 'a row''s deadline is its Skonto day until that has passed, then its due day: %', answer -> 'rows';
  end if;
  if pg_temp.named(pg_temp.page('to_check', today => '2026-03-13')) is distinct from 'Beleg 109, OHNE-TAG, ÜBERFÄLLIG, '
    || 'FÄLLIG, FÄLLIG-SPÄTER-DA, SKONTO-VORBEI, SKONTO, SKONTO-HEUTE, GUTSCHRIFT' then
    raise exception 'a passed Skonto day must fall back to the due day';
  end if;
  if (answer -> 'rows' -> 1) - array['id', 'registered_at'] is distinct from '{"state":"to_check","document_name":"Beleg 108",
      "supplier_name":null,"seller_name":"Rohrhandel Muster GmbH","kind":"invoice","invoice_number":"OHNE-TAG",
      "gross_cents":95200,"due_date":null,"skonto_until":null,"deadline":null,"skonto_missing":true,"duplicates":[]}'::jsonb
    or answer -> 'rows' -> 0 ->> 'kind' is not null or answer -> 'rows' -> 0 -> 'skonto_missing' is distinct from 'false'::jsonb
    or answer -> 'rows' -> 2 ->> 'supplier_name' is distinct from 'Rohrhandel Muster' then
    raise exception 'a row must name what the list shows: %', answer -> 'rows';
  end if;

  -- Three pages hold each row once, in the same order, and each says how many there are.
  if concat_ws(', ', pg_temp.named(pg_temp.page('to_check', page => 1, size => 4)),
      pg_temp.named(pg_temp.page('to_check', page => 2, size => 4)), pg_temp.named(pg_temp.page('to_check', page => 3, size => 4)))
      is distinct from pg_temp.named(answer)
    or (pg_temp.page('to_check', page => 3, size => 4) ->> 'total')::integer is distinct from 9
    or pg_temp.page('to_check', page => 4, size => 4) -> 'rows' is distinct from '[]'::jsonb then
    raise exception 'the pages must hold every invoice once, in one order';
  end if;

  disputed := (select (value ->> 'id')::uuid from jsonb_array_elements(answer -> 'rows') where value ->> 'invoice_number' = 'FÄLLIG');
  approved := (select (value ->> 'id')::uuid from jsonb_array_elements(answer -> 'rows') where value ->> 'invoice_number' = 'SKONTO');
  perform pg_temp.decide(disputed, 1, 'dispute');
  perform pg_temp.decide(approved, 1, 'approve');
  answer := pg_temp.page('disputed');
  if pg_temp.named(answer) is distinct from 'FÄLLIG' or pg_temp.named(pg_temp.page('approved')) is distinct from 'SKONTO'
    or answer - 'rows' is distinct from '{"total":1,"has_any":true,"to_check_count":7,"disputed_count":1,"credit_expected_count":0}'::jsonb
    or (pg_temp.page() ->> 'total')::integer is distinct from 9 then
    raise exception 'a state must hold its invoices, beside the counts of all: %', answer;
  end if;
  answer := pg_temp.page('to_check', 'fällig');
  if pg_temp.named(answer) is distinct from 'ÜBERFÄLLIG, FÄLLIG-SPÄTER-DA'
    or answer - 'rows' is distinct from '{"total":2,"has_any":true,"to_check_count":7,"disputed_count":1,"credit_expected_count":0}'::jsonb
    or pg_temp.named(pg_temp.page('to_check', 'beleg 109')) is distinct from 'Beleg 109'
    or pg_temp.named(pg_temp.page('to_check', 'muster gmbh', size => 1)) is distinct from 'OHNE-TAG'
    or (pg_temp.page('to_check', '%') ->> 'total')::integer is distinct from 0 then
    raise exception 'the search must find a number, a supplier and a file name, and take its text literally: %', answer;
  end if;
  perform pg_temp.refused('an unknown state', $q$select pg_temp.page('open')$q$, 'invalid_input');
  perform pg_temp.refused('page 0', $q$select pg_temp.page(page => 0)$q$, 'invalid_input');
  perform pg_temp.refused('101 rows', $q$select pg_temp.page(size => 101)$q$, 'invalid_input');
end $$;

-- The findings of a read: kept once, answered by a value, never by a decision.
do $$
declare
  key constant uuid := gen_random_uuid();
  stated constant jsonb := pg_temp.values_of('BEFUNDE', 10, '{"net_cents":100001}');
  reading constant jsonb := '{"rule_check":"failed","findings":[{"kind":"rule","code":"BR-CO-15","field":"gross"},
    {"kind":"amounts","code":"gross_total"},{"kind":"not_kept","code":"rounding_amount"},
    {"kind":"not_kept","code":"skonto_terms"},{"kind":"not_kept","code":"several_due_dates"},
    {"kind":"not_kept","code":"several_delivery_dates"}]}';
  invoice uuid;
  scan constant uuid := (select id from public.supplier_invoices
    where original_document_id = '13280000-0000-4000-8000-000000000109');
begin
  invoice := pg_temp.register(110, stated, reading, key);
  if pg_temp.detail(invoice) -> 'reading' is distinct from reading then
    raise exception 'an invoice must answer what its reading found: %', pg_temp.detail(invoice) -> 'reading';
  end if;
  if pg_temp.register(110, stated, '{"rule_check":"passed","findings":[]}', key) is distinct from invoice
    or pg_temp.detail(invoice) -> 'reading' is distinct from reading then
    raise exception 'a repeated registration must keep the first reading';
  end if;
  perform pg_temp.review(invoice, 1, stated || '{"supplier_id":null,"skonto_until":"2026-03-12"}');
  if pg_temp.open_codes(invoice) is distinct from 'BR-CO-15 gross_total rounding_amount several_due_dates several_delivery_dates'
    or pg_temp.page('to_check', 'befunde') -> 'rows' -> 0 -> 'skonto_missing' is distinct from 'false'::jsonb then
    raise exception 'a typed Skonto day must answer its finding and no other: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 2, stated || '{"skonto_until":"2026-03-12","due_date":"2026-03-20","service_start":"2026-02-01"}');
  if pg_temp.open_codes(invoice) is distinct from 'BR-CO-15 gross_total rounding_amount' then
    raise exception 'a typed day must answer the finding about several days: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 3, pg_temp.values_of('BEFUNDE', 10, '{"service_end":"2026-02-28"}'));
  if pg_temp.open_codes(invoice) is distinct from 'BR-CO-15 rounding_amount skonto_terms several_due_dates' then
    raise exception 'a corrected net must answer the sum, and a day taken away asks again: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.decide(invoice, 4, 'approve');
  if pg_temp.open_codes(invoice) is distinct from 'BR-CO-15 rounding_amount skonto_terms several_due_dates'
    or exists (select 1 from public.supplier_invoice_events e where e.supplier_invoice_id = invoice and e.version > 1
      and e.reading is not null) then
    raise exception 'the reading belongs to the registration, and a decision answers no finding';
  end if;

  if pg_temp.open_codes(scan) is distinct from 'no_structured_data' or pg_temp.detail(scan) ->> 'values' is not null then
    raise exception 'a file without values must say why';
  end if;
  perform pg_temp.review(scan, 1, pg_temp.values_of('ABGETIPPT', 9));
  if pg_temp.detail(scan) -> 'reading' is distinct from '{"rule_check":"no_data","findings":[]}'::jsonb then
    raise exception 'typed values must answer why the file gave none';
  end if;
  perform pg_temp.refused('a reading of another shape', format('select pg_temp.register(111, null, %L)',
    '{"findings":[]}'), 'invalid_input');
  if pg_temp.detail(pg_temp.register(111, null)) ->> 'reading' is not null then
    raise exception 'an invoice registered without a reading must not claim one';
  end if;
end $$;

-- Each finding about amounts is answered by the amounts it is about, and by no others.
do $$
declare
  stated jsonb := pg_temp.values_of('SUMMEN', 20, '{"gross_cents":238001,"lines":[{"name":"Rohr","net_cents":190000}]}');
  invoice uuid;
begin
  invoice := pg_temp.register(117, stated, '{"rule_check":"passed","findings":[{"kind":"amounts","code":"total_missing"},
    {"kind":"amounts","code":"gross_total"},{"kind":"amounts","code":"line_total"},
    {"kind":"amounts","code":"allowance_total"},{"kind":"amounts","code":"net_total"}]}');
  perform pg_temp.review(invoice, 1, stated || '{"gross_cents":238000}');
  if pg_temp.open_codes(invoice) is distinct from 'total_missing line_total allowance_total net_total' then
    raise exception 'a corrected gross must leave the findings about lines, discounts and net: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 2, stated || '{"lines":[{"name":"Rohr","net_cents":200000}]}');
  if pg_temp.open_codes(invoice) is distinct from 'total_missing gross_total allowance_total net_total' then
    raise exception 'a corrected line must answer the total of the lines and no other: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 3, stated || '{"net_cents":200001}');
  if pg_temp.open_codes(invoice) is distinct from 'total_missing line_total allowance_total' then
    raise exception 'a corrected net must answer the sums it is part of: %', pg_temp.open_codes(invoice);
  end if;

  stated := pg_temp.values_of('SÄTZE', 22, '{"gross_cents":261801,"taxes":[{"tax_category":"S",
    "tax_rate_basis_points":1900,"net_cents":219999,"tax_cents":41801}]}');
  invoice := pg_temp.register(119, stated, '{"rule_check":"passed","findings":[{"kind":"amounts","code":"gross_total"},
    {"kind":"amounts","code":"net_by_tax_rate"},{"kind":"amounts","code":"tax_by_tax_rate"}]}');
  perform pg_temp.review(invoice, 1, stated || '{"gross_cents":261800}');
  if pg_temp.open_codes(invoice) is distinct from 'net_by_tax_rate tax_by_tax_rate' then
    raise exception 'a corrected gross must leave the sums per tax rate: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 2, jsonb_set(stated, '{taxes,0,net_cents}', '220000'));
  if pg_temp.open_codes(invoice) is distinct from 'gross_total tax_by_tax_rate' then
    raise exception 'a corrected net per tax rate must leave the gross and the tax: %', pg_temp.open_codes(invoice);
  end if;
  perform pg_temp.review(invoice, 3, jsonb_set(stated, '{taxes,0,tax_cents}', '41800'));
  if pg_temp.open_codes(invoice) is distinct from 'gross_total net_by_tax_rate' then
    raise exception 'a corrected tax per tax rate must leave the gross and the net: %', pg_temp.open_codes(invoice);
  end if;

  invoice := pg_temp.register(118, pg_temp.values_of('OHNE-SUMME', 21, '{"tax_cents":null}'),
    '{"rule_check":"passed","findings":[{"kind":"amounts","code":"total_missing"}]}');
  if pg_temp.open_codes(invoice) is distinct from 'total_missing' then
    raise exception 'a missing total must be named';
  end if;
  perform pg_temp.review(invoice, 1, pg_temp.values_of('OHNE-SUMME', 21));
  if pg_temp.open_codes(invoice) is not null then
    raise exception 'the typed total must answer that it was missing: %', pg_temp.open_codes(invoice);
  end if;
end $$;

-- One invoice: its values without a lost digit, its possible duplicates, its history with names.
do $$
declare
  lines constant jsonb := '[{"name":"Rohr","quantity":"0.12345678901234567890","unit":"MTR",
    "unit_price_cents":"3992.0159680638722554","price_quantity":"100","net_cents":16000}]';
  first uuid;
  second uuid;
  third uuid;
  answer jsonb;
begin
  first := pg_temp.register(112, pg_temp.values_of('D 1', 12, jsonb_build_object('lines', lines, 'net_cents', 136000,
    'gross_cents', 158800, 'taxes', '[{"tax_category":"E","net_cents":16000,"tax_cents":0},
      {"tax_category":"S","tax_rate_basis_points":700,"net_cents":0,"tax_cents":0},
      {"tax_category":"S","tax_rate_basis_points":1900,"net_cents":120000,"tax_cents":22800}]'::jsonb)));
  answer := pg_temp.detail(first);
  if answer #> '{values,lines,0}' @> '{"quantity":"0.12345678901234567890","unit_price_cents":"3992.0159680638722554",
      "price_quantity":"100","position":1,"name":"Rohr"}' is not true
    or (answer -> 'values') @> '{"supplier_name":"Rohrhandel Muster","value_source":"structured","supplier_proposed":false,
      "invoice_number":"D 1","gross_cents":158800}' is not true
    or jsonb_path_query_array(answer, '$.values.taxes[*].tax_rate_basis_points') is distinct from '[1900, 700, null]'::jsonb
    or answer -> 'document' is distinct from
      '{"id":"13280000-0000-4000-8000-000000000112","name":"Beleg 112","mime_type":"application/pdf"}'::jsonb
    or answer -> 'duplicates' is distinct from '[]'::jsonb then
    raise exception 'an invoice must answer its values, lines, taxes and original as they are kept: %', answer;
  end if;

  -- The same amount on the same day is a hint; the same number was taken with a reason.
  second := pg_temp.register(113, pg_temp.values_of('D 2', 1, '{"net_cents":136000,"tax_cents":22800,"gross_cents":158800}'));
  third := pg_temp.register(114, pg_temp.values_of('d1', 14), known => array[first], reason => 'Zweiter Beleg');
  answer := pg_temp.detail(first) -> 'duplicates';
  if (answer -> 0) - 'registered_at' is distinct from jsonb_build_object('id', second, 'state', 'to_check',
      'supplier_name', 'Rohrhandel Muster', 'invoice_number', 'D 2', 'gross_cents', 158800, 'same_file', false,
      'same_number', false, 'same_amount', true)
    or (answer -> 1) @> jsonb_build_object('id', third, 'invoice_number', 'd1', 'same_number', true, 'same_amount', false)
      is not true
    or jsonb_array_length(answer) is distinct from 2 then
    raise exception 'an invoice must name each one it may repeat, with number and amount: %', answer;
  end if;
  if (select array_agg((value ->> 'id')::uuid) from jsonb_array_elements(pg_temp.page('to_check', 'D 2') -> 'rows' -> 0
      -> 'duplicates')) is distinct from array[first] then
    raise exception 'a row must name the invoice it may repeat';
  end if;
  -- Two numbers alike in their first 200 characters are two numbers, however long they are.
  perform pg_temp.register(120 + n, pg_temp.values_of(long || n, 22 + n)) from generate_series(1, 2) n,
    (select string_agg(md5(i::text), '' order by i) from generate_series(1, 400) i) digits(long);
  if exists (select 1 from jsonb_array_elements(pg_temp.page('to_check', md5('1')) -> 'rows')
      where value -> 'duplicates' is distinct from '[]'::jsonb)
    or (pg_temp.page('to_check', md5('1')) ->> 'total')::integer is distinct from 2 then
    raise exception 'an invoice with a very long number must be registered, and be no duplicate of another';
  end if;
  -- A corrected number no longer matches, though an earlier version does.
  perform pg_temp.review(third, 1, pg_temp.values_of('D 3', 14));
  if jsonb_array_length(pg_temp.detail(first) -> 'duplicates') is distinct from 1 then
    raise exception 'only the current version of another invoice makes it a duplicate';
  end if;

  perform pg_temp.review(third, 2, pg_temp.values_of('D 3', 14, '{"skonto_until":"2026-03-12"}'));
  perform pg_temp.decide(third, 3, 'dispute', 'Preis falsch');
  answer := pg_temp.detail(third) -> 'history';
  if (select jsonb_agg(value - array['created_at', 'duplicate_of_ids'] order by ordinality)
      from jsonb_array_elements(answer) with ordinality) is distinct from '[
      {"event_type":"registered","state":"to_check","version":1,"reason":"Zweiter Beleg","actor_name":"Erika Muster 2",
        "value_source":"structured","supplier_proposed":false,"changed":null},
      {"event_type":"reviewed","state":"to_check","version":2,"reason":null,"actor_name":"Erika Muster 1",
        "value_source":"typed","supplier_proposed":false,"changed":{"invoice_number":"D 3"}},
      {"event_type":"reviewed","state":"to_check","version":3,"reason":null,"actor_name":"Erika Muster 1",
        "value_source":"typed","supplier_proposed":false,"changed":{"skonto_until":"2026-03-12"}},
      {"event_type":"disputed","state":"disputed","version":4,"reason":"Preis falsch","actor_name":"Erika Muster 1",
        "value_source":null,"supplier_proposed":null,"changed":null}]'::jsonb
    or answer -> 0 -> 'duplicate_of_ids' is distinct from jsonb_build_array(first) then
    raise exception 'the history must say who did what, and which value a correction gave: %', answer;
  end if;
end $$;

-- What stops an approval is what the approval itself answers, in every state.
do $$
declare
  invoice record;
  refusal text;
  outcome text;
  seen text[] := '{}';
begin
  perform pg_temp.register(115, pg_temp.values_of('SUMME', 15, '{"net_cents":1}'));
  perform pg_temp.decide(pg_temp.register(116, pg_temp.values_of('ABGELEHNT', 16)), 1, 'reject');
  for invoice in select i.id, i.version, i.state from public.supplier_invoices i
    where i.organization_id = '13280000-0000-4000-8000-000000000010'
  loop
    refusal := pg_temp.detail(invoice.id) ->> 'approval_refusal';
    begin
      perform pg_temp.decide(invoice.id, invoice.version, 'approve');
      raise exception 'approved';
    exception when raise_exception then
      outcome := sqlerrm;
    end;
    if outcome is distinct from coalesce(refusal, 'approved') then
      raise exception 'invoice % (%) answers % and its approval %', invoice.id, invoice.state, refusal, outcome;
    end if;
    seen := seen || (invoice.state || ' ' || outcome);
  end loop;
  if not seen @> array['to_check approved', 'disputed approved', 'to_check supplier_missing',
    'to_check amounts_do_not_add_up', 'approved decision_not_allowed', 'rejected decision_not_allowed'] then
    raise exception 'the comparison must meet every answer: %', seen;
  end if;
end $$;

-- The next invoice to check is the first other one of the list.
do $$
declare
  waiting constant uuid[] := (select array_agg((value ->> 'id')::uuid order by ordinality)
    from jsonb_array_elements(pg_temp.page('to_check') -> 'rows') with ordinality);
  approved constant uuid := (pg_temp.page('approved') -> 'rows' -> 0 ->> 'id')::uuid;
  answers text[];
begin
  select array_agg((detail ->> 'next_to_check_id') || ' ' || (detail ->> 'other_to_check_count') order by ordinality)
  into answers from unnest(array[waiting[1], waiting[2], approved]) with ordinality opened(id, ordinality)
  cross join lateral pg_temp.detail(opened.id) detail;
  if answers is distinct from array[waiting[2] || ' ' || cardinality(waiting) - 1,
    waiting[1] || ' ' || cardinality(waiting) - 1, waiting[1] || ' ' || cardinality(waiting)] then
    raise exception 'the next invoice must be the first other one that waits: % of %', answers, waiting;
  end if;
end $$;

-- `admin` and `buero` read the same; `employee` and another organization read nothing, by either function.
do $$
declare
  org constant uuid := '13280000-0000-4000-8000-000000000010';
  other_org constant uuid := '13280000-0000-4000-8000-000000000011';
  admin constant uuid := '13280000-0000-4000-8000-000000000001';
  other_admin constant uuid := '13280000-0000-4000-8000-000000000004';
  invoice constant uuid := (pg_temp.page() -> 'rows' -> 0 ->> 'id')::uuid;
  actor uuid;
begin
  if public.list_supplier_invoice_page(admin, org, p_today => '2026-03-10') is distinct from pg_temp.page()
    or public.get_supplier_invoice(admin, org, invoice, '2026-03-10') is distinct from pg_temp.detail(invoice) then
    raise exception 'Admin and Büro must read the same';
  end if;
  foreach actor in array array['13280000-0000-4000-8000-000000000003'::uuid, other_admin] loop
    perform pg_temp.refused('the list', format('select public.list_supplier_invoice_page(%L, %L)', actor, org), 'not_authorized');
    perform pg_temp.refused('an invoice', format('select public.get_supplier_invoice(%L, %L, %L)', actor, org, invoice),
      'not_authorized');
  end loop;
  perform pg_temp.refused('an invoice of another organization',
    format('select public.get_supplier_invoice(%L, %L, %L)', other_admin, other_org, invoice), 'supplier_invoice_not_found');
  if public.list_supplier_invoice_page(other_admin, other_org) -> 'has_any' is distinct from 'false'::jsonb then
    raise exception 'another organization must read no invoice';
  end if;
end $$;
-- Changing the supplier and number must acknowledge every matching invoice in one audited write.
do $$
declare
  actor constant uuid := '13280000-0000-4000-8000-000000000002';
  org constant uuid := '13280000-0000-4000-8000-000000000010';
  first_id uuid := pg_temp.register(128, pg_temp.values_of('E-88', 30));
  second_id uuid := pg_temp.register(129, pg_temp.values_of('E-88', 31), known => array[first_id], reason => 'Beleg B');
  scan uuid := pg_temp.register(127, null);
  prior jsonb := pg_temp.detail(scan);
  given jsonb := pg_temp.values_of('e- 88', 32);
  matches uuid[] := array[first_id, second_id];
  attempt uuid := gen_random_uuid();
  result jsonb;
begin
  perform pg_temp.refused('partial override', format(
    'select public.review_supplier_invoice(%L,%L,%L,1,%L,''typed'',%L,%L,''Beleg C'')',
    actor, org, scan, attempt, given, array[first_id]), 'supplier_invoice_duplicate');
  perform pg_temp.refused('blank reason', format(
    'select public.review_supplier_invoice(%L,%L,%L,1,%L,''typed'',%L,%L,'' '')',
    actor, org, scan, attempt, given, matches), 'reason_required');
  if pg_temp.detail(scan) is distinct from prior then
    raise exception 'a refused duplicate must change neither values nor history';
  end if;
  perform public.review_supplier_invoice(actor, org, scan, 1, attempt, 'typed', given, matches, 'Beleg C');
  perform public.review_supplier_invoice(actor, org, scan, 1, attempt, 'typed', given, matches, 'Beleg C');
  result := pg_temp.detail(scan);
  if (result @> '{"version":2,"state":"to_check","values":{"invoice_number":"e- 88"}}') is not true
    or jsonb_array_length(result -> 'history') is distinct from 2
    or (result #> '{history,1}' @> jsonb_build_object('event_type','reviewed','reason','Beleg C',
      'actor_name','Erika Muster 2','duplicate_of_ids',matches)) is not true then
    raise exception 'a retried override must record the office actor, reason and both matches once';
  end if;
end $$;
-- Walk every allowed edge. At each stop all other decisions must leave the page unchanged.
do $$
declare
  invoice constant uuid := pg_temp.register(130, pg_temp.values_of('WEGE', 30));
  step record;
  verb text;
  snapshot jsonb;
  revision integer := 1;
begin
  for step in select * from (values
    (1, 'to_check', 'approve', 'approved'),
    (2, 'approved', 'reopen', 'to_check'),
    (3, 'to_check', 'reject', 'rejected'),
    (4, 'rejected', 'reopen', 'to_check'),
    (5, 'to_check', 'dispute', 'disputed'),
    (6, 'disputed', 'reopen', 'to_check'),
    (7, 'to_check', 'dispute', 'disputed'),
    (8, 'disputed', 'approve', 'approved'),
    (9, 'approved', 'reopen', 'to_check'),
    (10, 'to_check', 'dispute', 'disputed'),
    (11, 'disputed', 'reject', 'rejected')
  ) as steps(n, prior, decision, target) order by n loop
    snapshot := pg_temp.detail(invoice);
    foreach verb in array case step.prior
      when 'to_check' then array['reopen']
      when 'disputed' then array['dispute']
      else array['approve','reject','dispute'] end loop
      perform pg_temp.refused(step.prior || ' ' || verb,
        format('select pg_temp.decide(%L, %s, %L)', invoice, revision, verb), 'decision_not_allowed');
    end loop;
    if pg_temp.detail(invoice) is distinct from snapshot then
      raise exception 'a refused decision must change neither the invoice nor its history';
    end if;
    revision := pg_temp.decide(invoice, revision, step.decision);
    snapshot := pg_temp.detail(invoice);
    if revision is distinct from step.n + 1 or snapshot ->> 'state' is distinct from step.target
      or snapshot #>> '{history,-1,state}' is distinct from step.target
      or jsonb_array_length(snapshot -> 'history') is distinct from revision then
      raise exception '% after % must record exactly one step to %', step.decision, step.prior, step.target;
    end if;
  end loop;
end $$;

reset role;

do $$
declare
  reader regprocedure;
begin
  foreach reader in array array['public.list_supplier_invoice_page(uuid, uuid, text, text, integer, integer, date)',
    'public.review_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[], text)',
    'public.get_supplier_invoice(uuid, uuid, uuid, date)']::regprocedure[] loop
    if not has_function_privilege('service_role', reader, 'execute')
      or exists (select 1 from pg_proc, aclexplode(proacl) grants where oid = reader and grants.grantee = 0)
      or has_function_privilege('anon', reader, 'execute') or has_function_privilege('authenticated', reader, 'execute')
      or exists (select 1 from pg_proc where oid = reader and prosecdef) then
      raise exception '% must be for the server alone, with its own rights', reader;
    end if;
  end loop;
end $$;

rollback;
