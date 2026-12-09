-- Several number series per organization, each invoice kind issued from the
-- series the Admin chose for it
-- (migration 20271204100001_issue_each_invoice_kind_from_its_number_series.sql):
-- R4's series becomes „Standard“ unchanged; each series numbers on its own and
-- without a gap; a Stornorechnung takes its original's series; no prefix could
-- print another series' number; a series with an issued invoice keeps its
-- format and stays; an inactive series serves no kind; only an Admin of the
-- organization changes series and kinds, and no client role reaches them.
-- The concurrent issues per series are in invoice_issue_concurrency.sql.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38110000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'series-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38110000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'series-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38110000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'series-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38110000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'series-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('38110000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Nummernkreise',
 '38110000-0000-4000-8000-000000000001', 'SERSQLA'),
('38110000-0000-4000-8000-000000000011', 'Fremde Haustechnik Nummernkreise',
 '38110000-0000-4000-8000-000000000004', 'SERSQLB'),
('38110000-0000-4000-8000-000000000012', 'Haustechnik Sonnenberg Altbestand',
 '38110000-0000-4000-8000-000000000001', 'SERSQLC');
insert into public.organization_members (organization_id, user_id, role) values
('38110000-0000-4000-8000-000000000010', '38110000-0000-4000-8000-000000000002', 'buero'),
('38110000-0000-4000-8000-000000000010', '38110000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('38110000-0000-4000-8000-000000000020', '38110000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('38110000-0000-4000-8000-000000000021', '38110000-0000-4000-8000-000000000011',
 'Fremde Hausverwaltung GmbH', 'gewerblich', 'Fremdweg 1, 10117 Berlin');
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38110000-0000-4000-8000-000000000050', '38110000-0000-4000-8000-000000000010', 'Heizung Neubau',
 'K-50', '38110000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38110000-0000-4000-8000-000000000002');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal and sqlstate is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- No client role reaches a series, a kind's series or their functions; both tables run with RLS.
do $$
declare
  v_role text;
  v_table text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_table in array array['public.invoice_number_series', 'public.invoice_kind_series'] loop
      if has_table_privilege(v_role, v_table, 'SELECT') or has_table_privilege(v_role, v_table, 'INSERT')
        or has_table_privilege(v_role, v_table, 'UPDATE') or has_table_privilege(v_role, v_table, 'DELETE') then
        raise exception '% reaches %', v_role, v_table;
      end if;
    end loop;
    if has_function_privilege(v_role, 'public.get_invoice_next_number(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_invoice_settings(uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_invoice_number_series(uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.save_invoice_number_series(uuid,uuid,uuid,integer,jsonb)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.delete_invoice_number_series(uuid,uuid,uuid,integer)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.set_invoice_kind_series(uuid,uuid,jsonb)', 'EXECUTE') then
      raise exception '% reaches a number series function', v_role;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.invoice_number_series'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.invoice_kind_series'::regclass) then
    raise exception 'a number series table runs without RLS';
  end if;
end;
$$;

-- A new organization starts with „Standard“ at R4's defaults, for every kind.
do $$
begin
  if (select array_agg((series.name, series.number_prefix, series.number_with_year, series.number_min_digits,
        series.next_number, series.number_year, series.first_issued_at, series.active)::text)
      from public.invoice_number_series series
      where series.organization_id = '38110000-0000-4000-8000-000000000010')
      is distinct from array[('Standard', 'RE-', true, 3, 1, null, null, true)::text]
    or (select array_agg(map.kind order by map.kind) from public.invoice_kind_series map
      join public.invoice_number_series series on series.id = map.series_id and series.name = 'Standard'
      where map.organization_id = '38110000-0000-4000-8000-000000000010')
      is distinct from array['abschlagsrechnung', 'anzahlungsrechnung', 'rechnung', 'schlussrechnung'] then
    raise exception 'a new organization did not start with Standard for every kind';
  end if;
end;
$$;

-- R4's series carries over unchanged: a series kept in invoice_settings and fixed by its first issue becomes
-- „Standard“ with its format, next number, year and fixed state, for every kind. The migration carried
-- each organization's series this way, before the guards existed, as here.
set local session_replication_role = replica;
delete from public.invoice_kind_series where organization_id = '38110000-0000-4000-8000-000000000012';
delete from public.invoice_number_series where organization_id = '38110000-0000-4000-8000-000000000012';
insert into public.invoice_settings (organization_id, number_prefix, number_with_year, number_min_digits, next_number,
  number_year, first_issued_at)
values ('38110000-0000-4000-8000-000000000012', 'RG', false, 5, 10236, 2037, '2037-01-04 09:00:00+01');
select app_private.start_invoice_number_series('38110000-0000-4000-8000-000000000012');
set local session_replication_role = origin;
do $$
begin
  if (select array_agg((series.name, series.number_prefix, series.number_with_year, series.number_min_digits,
        series.next_number, series.number_year, series.first_issued_at, series.active)::text)
      from public.invoice_number_series series
      where series.organization_id = '38110000-0000-4000-8000-000000000012')
      is distinct from array[('Standard', 'RG', false, 5, 10236, 2037, '2037-01-04 09:00:00+01'::timestamptz, true)::text]
    or (select count(*) from public.invoice_kind_series map
      join public.invoice_number_series series on series.id = map.series_id and series.name = 'Standard'
      where map.organization_id = '38110000-0000-4000-8000-000000000012') <> 4
    or public.get_invoice_settings('38110000-0000-4000-8000-000000000012') ->> 'nextInvoiceNumber'
      is distinct from 'RG10236'
    or (public.get_invoice_settings('38110000-0000-4000-8000-000000000012') ->> 'numbersFixed')::boolean
      is distinct from true then
    raise exception 'R4''s series did not carry over unchanged: %',
      public.get_invoice_settings('38110000-0000-4000-8000-000000000012');
  end if;
end;
$$;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role;
insert into ids values
  ('standard', (select id from public.invoice_number_series
    where organization_id = '38110000-0000-4000-8000-000000000010')),
  ('foreign', (select id from public.invoice_number_series
    where organization_id = '38110000-0000-4000-8000-000000000011'));

set local role service_role;

-- Only an Admin of the organization adds a series.
create function pg_temp.series(p_name text, p_prefix text, p_digits integer, p_next integer) returns jsonb
language sql as $$
  select jsonb_build_object('name', p_name, 'numberPrefix', p_prefix, 'numberWithYear', false,
    'numberMinDigits', p_digits, 'nextNumber', p_next, 'numberYear', 2000, 'active', true)
$$;
grant execute on function pg_temp.series(text, text, integer, integer) to service_role;
select pg_temp.expect_refusal(label, format('select public.save_invoice_number_series(%L, %L, null, null, %L)',
  actor, '38110000-0000-4000-8000-000000000010', pg_temp.series('Kundendienst', 'KD-', 4, 501)), 'not_authorized')
from (values
  ('Büro adds a series', '38110000-0000-4000-8000-000000000002'),
  ('an employee adds a series', '38110000-0000-4000-8000-000000000003'),
  ('another organization''s Admin adds a series', '38110000-0000-4000-8000-000000000004')
) as cases(label, actor);

-- The Admin numbers „Standard“ without the year, so no number here depends on the day, and adds
-- „Kundendienst“, taking over another system's next number 501.
select public.save_invoice_number_series('38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', pg_temp.id('standard'), 1, pg_temp.series('Standard', 'RE-', 3, 1));
insert into ids values ('kundendienst', (public.save_invoice_number_series('38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', null, null, pg_temp.series('Kundendienst', 'KD-', 4, 501)) ->> 'id')::uuid);

-- No series could print another series' number: a prefix that equals another's or extends it by digits
-- and hyphens only, also in another case, is refused. A prefix that differs by a letter passes, the empty
-- one of a purely numeric series included.
select pg_temp.expect_refusal(label, format('select public.save_invoice_number_series(%L, %L, null, null, %L)',
  '38110000-0000-4000-8000-000000000001', '38110000-0000-4000-8000-000000000010',
  pg_temp.series(name, prefix, 3, 1)), refusal)
from (values
  ('the same prefix', 'Zweiter', 'RE-', 'invoice_series_prefix_taken'),
  ('the same prefix in another case', 'Zweiter', 're-', 'invoice_series_prefix_taken'),
  ('a prefix that extends another by a year', 'Zweiter', 'RE-2037-', 'invoice_series_prefix_taken'),
  ('a prefix another extends by a hyphen', 'Zweiter', 'KD', 'invoice_series_prefix_taken'),
  ('a name taken in another case', 'kundendienst', 'KS-', 'invoice_series_name_taken')
) as cases(label, name, prefix, refusal);
insert into ids values ('altsystem', (public.save_invoice_number_series('38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', null, null, pg_temp.series('Altsystem', '', 5, 26001)) ->> 'id')::uuid);
select pg_temp.expect_refusal('a direct prefix change onto another series''', format(
  'update public.invoice_number_series set number_prefix = ''KD-0'' where id = %L', pg_temp.id('altsystem')),
  'invoice_series_prefix_taken');

-- A kind names an active series of the organization, all four at once; only an Admin sets them.
create function pg_temp.kinds(p_rechnung text, p_instalments text) returns jsonb language sql as $$
  select jsonb_build_object('rechnung', pg_temp.id(p_rechnung), 'anzahlungsrechnung', pg_temp.id(p_instalments),
    'abschlagsrechnung', pg_temp.id(p_instalments), 'schlussrechnung', pg_temp.id(p_instalments))
$$;
grant execute on function pg_temp.kinds(text, text) to service_role;
select public.save_invoice_number_series('38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', pg_temp.id('altsystem'), 1,
  pg_temp.series('Altsystem', '', 5, 26001) || '{"active":false}');
select pg_temp.expect_refusal(label, format('select public.set_invoice_kind_series(%L, %L, %L)',
  actor, '38110000-0000-4000-8000-000000000010', kinds), refusal)
from (values
  ('Büro sets the kinds', '38110000-0000-4000-8000-000000000002', pg_temp.kinds('kundendienst', 'standard'),
   'not_authorized'),
  ('another organization''s Admin sets the kinds', '38110000-0000-4000-8000-000000000004',
   pg_temp.kinds('kundendienst', 'standard'), 'not_authorized'),
  ('another organization''s series', '38110000-0000-4000-8000-000000000001', pg_temp.kinds('foreign', 'standard'),
   'invoice_series_inactive'),
  ('an inactive series', '38110000-0000-4000-8000-000000000001', pg_temp.kinds('altsystem', 'standard'),
   'invoice_series_inactive'),
  ('three kinds', '38110000-0000-4000-8000-000000000001',
   pg_temp.kinds('kundendienst', 'standard') - 'schlussrechnung', 'invalid_input')
) as cases(label, actor, kinds, refusal);
select pg_temp.expect_refusal('a direct write naming an inactive series', format(
  'update public.invoice_kind_series set series_id = %L where organization_id = %L and kind = ''rechnung''',
  pg_temp.id('altsystem'), '38110000-0000-4000-8000-000000000010'), 'invoice_series_inactive');
-- The previous release's settings form reads the series a plain Rechnung takes, „Standard“, now.
create temp table legacy_form on commit drop as
select (public.get_invoice_settings('38110000-0000-4000-8000-000000000010') ->> 'version')::integer as version;
grant select on legacy_form to service_role;
-- Plain Rechnungen take „Kundendienst“, the instalment kinds stay with „Standard“.
select public.set_invoice_kind_series('38110000-0000-4000-8000-000000000001', '38110000-0000-4000-8000-000000000010',
  pg_temp.kinds('kundendienst', 'standard'));

-- One settings read includes every own series, even inactive ones, and the complete kind mapping.
-- Foreign series never enter the answer. Legacy fields still describe a plain Rechnung's series.
do $$
declare
  v_settings jsonb := public.get_invoice_settings('38110000-0000-4000-8000-000000000010');
  v_year integer := extract(year from (now() at time zone 'Europe/Berlin'))::integer;
begin
  if v_settings #> '{numbering,kinds}' is distinct from pg_temp.kinds('kundendienst', 'standard')
    or (v_settings #>> '{numbering,numberYear}')::integer is distinct from v_year
    or v_settings #> '{numbering,numberYear}' is distinct from v_settings -> 'numberYear'
    or v_settings ->> 'nextInvoiceNumber' is distinct from 'KD-0501'
    or (select jsonb_agg(series order by series ->> 'name')
        from jsonb_array_elements(v_settings #> '{numbering,series}') series)
      is distinct from jsonb_build_array(
        pg_temp.series('Altsystem', '', 5, 26001) - 'numberYear' || jsonb_build_object(
          'id', pg_temp.id('altsystem'), 'active', false, 'version', 2,
          'nextInvoiceNumber', '26001', 'numbersFixed', false),
        pg_temp.series('Kundendienst', 'KD-', 4, 501) - 'numberYear' || jsonb_build_object(
          'id', pg_temp.id('kundendienst'), 'version', 1,
          'nextInvoiceNumber', 'KD-0501', 'numbersFixed', false),
        pg_temp.series('Standard', 'RE-', 3, 1) - 'numberYear' || jsonb_build_object(
          'id', pg_temp.id('standard'), 'version', 2,
          'nextInvoiceNumber', 'RE-001', 'numbersFixed', false)) then
    raise exception 'the combined settings read lost terms, own series or kind choices, or exposed a foreign series';
  end if;
end;
$$;
select pg_temp.expect_refusal('remove an unused series a kind names', format(
  'select public.delete_invoice_number_series(%L, %L, %L, 1)', '38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', pg_temp.id('kundendienst')), 'invoice_series_in_use');
select pg_temp.expect_refusal('an inactive series that a kind names', format(
  'select public.save_invoice_number_series(%L, %L, %L, 2, %L)', '38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', pg_temp.id('standard'),
  pg_temp.series('Standard', 'RE-', 3, 1) || '{"active":false}'), 'invoice_series_in_use');

-- That form, read before plain Rechnungen moved, saves nothing: neither its terms nor its numbers reach
-- „Kundendienst“. Read again, it saves the series a plain Rechnung takes now.
create function pg_temp.legacy_settings(p_due_days integer, p_prefix text, p_digits integer, p_next integer)
returns jsonb language sql as $$
  select jsonb_build_object('paymentDueDays', p_due_days, 'discountDays', null, 'discountBasisPoints', null,
    'numberPrefix', p_prefix, 'numberWithYear', false, 'numberMinDigits', p_digits, 'nextNumber', p_next,
    'numberYear', 2000)
$$;
grant execute on function pg_temp.legacy_settings(integer, text, integer, integer) to service_role;
select pg_temp.expect_refusal('a settings form read before plain Rechnungen moved', format(
  'select public.save_invoice_settings(%L, %L, %s, %L)', '38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', (select version from legacy_form),
  pg_temp.legacy_settings(30, 'LG-', 2, 77)), 'stale_version');
do $$
begin
  if (select (number_prefix, number_min_digits, next_number)::text from public.invoice_number_series
      where id = pg_temp.id('kundendienst')) is distinct from ('KD-', 4, 501)::text
    or (public.get_invoice_settings('38110000-0000-4000-8000-000000000010') ->> 'paymentDueDays')::integer
      is distinct from 14 then
    raise exception 'a stale settings form changed %', public.get_invoice_settings('38110000-0000-4000-8000-000000000010');
  end if;
  perform public.save_invoice_settings('38110000-0000-4000-8000-000000000001',
    '38110000-0000-4000-8000-000000000010',
    (public.get_invoice_settings('38110000-0000-4000-8000-000000000010') ->> 'version')::integer,
    pg_temp.legacy_settings(21, 'KD-', 4, 501));
  if (public.get_invoice_settings('38110000-0000-4000-8000-000000000010') ->> 'paymentDueDays')::integer
    is distinct from 21 then
    raise exception 'a settings form read after the move did not save';
  end if;
end;
$$;

-- Three plain Rechnungen and an Abschlagsrechnung of the job, complete.
insert into ids
select name, public.create_invoice('38110000-0000-4000-8000-000000000002', '38110000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38110000-0000-4000-8000-000000000020', 'job', '38110000-0000-4000-8000-000000000050',
  case when name = 'abschlag' then 'abschlagsrechnung' else 'rechnung' end)
from unnest(array['first', 'second', 'third', 'abschlag']) as name;
select public.save_invoice_draft('38110000-0000-4000-8000-000000000002', '38110000-0000-4000-8000-000000000010',
  pg_temp.id(name), 1, gen_random_uuid(),
  '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-02","paymentDueDays":14,"discountDays":null,
    "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
  '[{"name":"Monteurstunde","description":"","quantity":"1","unit":"hour","unitPriceCents":7200,
     "priceQuantity":1,"taxCategory":"S","taxRateBasisPoints":1900,"netCents":7200}]',
  '{"lineNetCents":7200,"taxCents":1368,"grossCents":8568}')
from unnest(array['first', 'second', 'third', 'abschlag']) as name;

-- The number the server checks an issue under: a draft's from its kind's series; none for another
-- organization's invoice.
create function pg_temp.next(p_name text) returns text language sql as $$
  select public.get_invoice_next_number('38110000-0000-4000-8000-000000000010', pg_temp.id(p_name))
    ->> 'nextInvoiceNumber'
$$;
grant execute on function pg_temp.next(text) to service_role;
create function pg_temp.issue(p_name text, p_number text default null) returns text language sql as $$
  select public.issue_invoice('38110000-0000-4000-8000-000000000002', '38110000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 2, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}',
    coalesce(p_number, pg_temp.next(p_name)), (clock_timestamp() at time zone 'Europe/Berlin')::date)
    ->> 'invoiceNumber'
$$;
grant execute on function pg_temp.issue(text, text) to service_role;
do $$
begin
  if (pg_temp.next('first'), pg_temp.next('abschlag')) is distinct from ('KD-0501'::text, 'RE-001'::text)
    or public.get_invoice_next_number('38110000-0000-4000-8000-000000000011', pg_temp.id('first')) is not null then
    raise exception 'the next numbers read % and % (another organization: %)', pg_temp.next('first'),
      pg_temp.next('abschlag'),
      public.get_invoice_next_number('38110000-0000-4000-8000-000000000011', pg_temp.id('first'));
  end if;
end;
$$;
-- An issue checked under another series' number is refused and uses no number.
select pg_temp.expect_refusal('a Rechnung under the instalments'' series', $sql$select pg_temp.issue('first', 'RE-001')$sql$,
  'invoice_number_moved');

-- Each kind issues from its series, each series one step at a time.
do $$
declare
  v_numbers text[];
begin
  -- One statement per issue, so each reads the number the one before left.
  v_numbers := array[pg_temp.issue('first')];
  v_numbers := v_numbers || pg_temp.issue('abschlag');
  v_numbers := v_numbers || pg_temp.issue('second');
  if v_numbers is distinct from array['KD-0501', 'RE-001', 'KD-0502']
    or (select array_agg(invoice.series_id order by invoice.invoice_number) from public.invoices invoice
      where invoice.organization_id = '38110000-0000-4000-8000-000000000010' and invoice.status <> 'entwurf')
      is distinct from array[pg_temp.id('kundendienst'), pg_temp.id('kundendienst'), pg_temp.id('standard')] then
    raise exception 'the kinds issued % from their series', v_numbers;
  end if;
end;
$$;

-- Plain Rechnungen move to „Standard“: a new one numbers there, and an issued one's Stornorechnung stays in
-- its original's series. „Kundendienst“, which no kind names now, turns inactive, and still takes the
-- Stornorechnung of an invoice it numbered.
select public.set_invoice_kind_series('38110000-0000-4000-8000-000000000001', '38110000-0000-4000-8000-000000000010',
  pg_temp.kinds('standard', 'standard'));
create function pg_temp.cancel(p_name text) returns text language sql as $$
  select public.cancel_invoice('38110000-0000-4000-8000-000000000002', '38110000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), gen_random_uuid(), 'Falsche Menge', false, pg_temp.next(p_name),
    (clock_timestamp() at time zone 'Europe/Berlin')::date) ->> 'stornoNumber'
$$;
grant execute on function pg_temp.cancel(text) to service_role;
do $$
declare
  v_version integer := (select version from public.invoice_number_series where id = pg_temp.id('kundendienst'));
  v_numbers text[];
begin
  if (pg_temp.next('first'), pg_temp.next('third')) is distinct from ('KD-0503'::text, 'RE-002'::text) then
    raise exception 'after the move the next numbers read % and %', pg_temp.next('first'), pg_temp.next('third');
  end if;
  v_numbers := array[pg_temp.cancel('first')];
  v_numbers := v_numbers || pg_temp.issue('third');
  perform public.save_invoice_number_series('38110000-0000-4000-8000-000000000001',
    '38110000-0000-4000-8000-000000000010', pg_temp.id('kundendienst'), v_version,
    pg_temp.series('Kundendienst', 'KD-', 4, 501) || '{"active":false}');
  v_numbers := v_numbers || pg_temp.cancel('second');
  if v_numbers is distinct from array['KD-0503', 'RE-002', 'KD-0504']
    or (select array_agg(storno.series_id) from public.invoices storno
      where storno.organization_id = '38110000-0000-4000-8000-000000000010' and storno.cancels_invoice_id is not null)
      is distinct from array[pg_temp.id('kundendienst'), pg_temp.id('kundendienst')] then
    raise exception 'the Stornorechnungen and the moved kind took %', v_numbers;
  end if;
end;
$$;

-- A series with an issued invoice keeps its format, number and organization and is never removed; a save
-- changes only its name and whether it is active, and a series starts unused.
do $$
begin
  perform public.save_invoice_number_series('38110000-0000-4000-8000-000000000001',
    '38110000-0000-4000-8000-000000000010', pg_temp.id('kundendienst'),
    (select version from public.invoice_number_series where id = pg_temp.id('kundendienst')),
    pg_temp.series('Kundendienst bis Umstellung', 'X-', 1, 1));
  if (select (name, number_prefix, number_min_digits, next_number, active)::text
      from public.invoice_number_series where id = pg_temp.id('kundendienst'))
      is distinct from ('Kundendienst bis Umstellung', 'KD-', 4, 505, true)::text then
    raise exception 'a save of a fixed series changed more than its name and state';
  end if;
end;
$$;
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('change a fixed prefix', format('update public.invoice_number_series set number_prefix = ''KS-'' where id = %L',
    pg_temp.id('kundendienst')), 'invoice_numbers_fixed'),
  ('step a fixed series', format('update public.invoice_number_series set next_number = next_number + 1
    where id = %L', pg_temp.id('kundendienst')), 'invoice_numbers_fixed'),
  ('move a fixed series to another organization', format('update public.invoice_number_series
    set organization_id = %L where id = %L', '38110000-0000-4000-8000-000000000011', pg_temp.id('kundendienst')),
    'invoice_numbers_fixed'),
  ('delete a fixed series directly', format('delete from public.invoice_number_series where id = %L',
    pg_temp.id('kundendienst')), 'invoice_numbers_fixed'),
  ('remove a fixed series', format('select public.delete_invoice_number_series(%L, %L, %L, %s)',
    '38110000-0000-4000-8000-000000000001', '38110000-0000-4000-8000-000000000010', pg_temp.id('kundendienst'),
    (select version from public.invoice_number_series where id = pg_temp.id('kundendienst'))),
    'invoice_numbers_fixed'),
  ('Büro removes a series', format('select public.delete_invoice_number_series(%L, %L, %L, 2)',
    '38110000-0000-4000-8000-000000000002', '38110000-0000-4000-8000-000000000010', pg_temp.id('altsystem')),
    'not_authorized'),
  ('insert a fixed series', format('insert into public.invoice_number_series (organization_id, name,
    number_prefix, first_issued_at) values (%L, ''Fertig'', ''F-'', now())', '38110000-0000-4000-8000-000000000010'),
    'invoice_numbers_fixed')
) as cases(label, statement, refusal);
-- An issue written directly, with its history entry and under its series' next number, in an organization
-- without its invoice_settings row is refused: the release and Schlussrechnung guards had no row to lock, as R4's series row required one.
insert into ids values ('unlocked', public.create_invoice('38110000-0000-4000-8000-000000000004',
  '38110000-0000-4000-8000-000000000011', gen_random_uuid(), '38110000-0000-4000-8000-000000000021', null, null,
  'rechnung'));
select public.save_invoice_draft('38110000-0000-4000-8000-000000000004', '38110000-0000-4000-8000-000000000011',
  pg_temp.id('unlocked'), 1, gen_random_uuid(),
  '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-02","paymentDueDays":14,"discountDays":null,
    "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
  '[{"name":"Monteurstunde","description":"","quantity":"1","unit":"hour","unitPriceCents":7200,
     "priceQuantity":1,"taxCategory":"S","taxRateBasisPoints":1900,"netCents":7200}]',
  '{"lineNetCents":7200,"taxCents":1368,"grossCents":8568}');
do $$
begin
  if exists (select 1 from public.invoice_settings where organization_id = '38110000-0000-4000-8000-000000000011') then
    raise exception 'the organization without settings has an invoice_settings row, so the case proves nothing';
  end if;
end;
$$;
select pg_temp.expect_refusal('a direct issue without the organization''s invoice_settings row', format(
  $sql$do $x$ begin
    insert into public.invoice_events (organization_id, invoice_id, event_type, status, version, payload, actor_id,
      attempt_key)
    values (%1$L, %2$L, 'issued', 'ausgestellt', 3, jsonb_build_object('invoiceNumber', %4$L,
      'issueDate', (clock_timestamp() at time zone 'Europe/Berlin')::date, 'grossCents', 8568), %3$L,
      gen_random_uuid());
    update public.invoices invoice set status = 'ausgestellt', invoice_number = %4$L,
      issue_date = (clock_timestamp() at time zone 'Europe/Berlin')::date, issued_at = now(), issued_by = %3$L,
      updated_by = %3$L, version = invoice.version + 1,
      issue_snapshot = '{"organizationName":"Fremd","profile":{},"files":{},"buyer":{}}'
    where invoice.id = %2$L;
  end $x$$sql$, '38110000-0000-4000-8000-000000000011', pg_temp.id('unlocked'),
  '38110000-0000-4000-8000-000000000004',
  public.get_invoice_next_number('38110000-0000-4000-8000-000000000011', pg_temp.id('unlocked'))
    ->> 'nextInvoiceNumber'), 'invoice_number_moved');

-- An unused series that no kind names is removed.
select public.delete_invoice_number_series('38110000-0000-4000-8000-000000000001',
  '38110000-0000-4000-8000-000000000010', pg_temp.id('altsystem'), 2);

-- Every series is gapless and holds its own numbers: each series' issued numbers, Stornorechnungen
-- included, run from its first number to the one before its next, once each.
do $$
begin
  if (select array_agg(invoice.invoice_number order by invoice.invoice_number) from public.invoices invoice
      where invoice.organization_id = '38110000-0000-4000-8000-000000000010'
        and invoice.series_id = pg_temp.id('kundendienst'))
      is distinct from array['KD-0501', 'KD-0502', 'KD-0503', 'KD-0504']
    or (select array_agg(invoice.invoice_number order by invoice.invoice_number) from public.invoices invoice
      where invoice.organization_id = '38110000-0000-4000-8000-000000000010'
        and invoice.series_id = pg_temp.id('standard'))
      is distinct from array['RE-001', 'RE-002']
    or (select array_agg((series.name, series.next_number)::text order by series.name)
      from public.invoice_number_series series where series.organization_id = '38110000-0000-4000-8000-000000000010')
      is distinct from array[('Kundendienst bis Umstellung', 505)::text, ('Standard', 3)::text]
    or jsonb_array_length(public.get_invoice_settings('38110000-0000-4000-8000-000000000010') #> '{numbering,series}')
      is distinct from 2
    or public.get_invoice_settings('38110000-0000-4000-8000-000000000010') #> '{numbering,kinds}'
      is distinct from pg_temp.kinds('standard', 'standard') then
    raise exception 'a series lost or shared a number';
  end if;
end;
$$;

rollback;
