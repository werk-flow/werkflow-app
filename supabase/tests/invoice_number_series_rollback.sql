-- The previous release's issue and Storno on the schema with several number series
-- (migration 20271204110001_issue_each_invoice_kind_from_its_number_series.sql): that build checks
-- every issue and Storno under the number get_invoice_settings answers, the next number of the series a
-- plain Rechnung takes. While that series serves the invoice, issue and Storno work as before. Where
-- another series serves it, the database refuses invoice_number_moved and takes no number in any series
-- (the accepted rollback residual, werk-flow/werkflow-app#820 decision 10). Every series is
-- without the year, so no number depends on the day.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38140000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'rollback-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38140000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'rollback-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('38140000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Rückrollung',
 '38140000-0000-4000-8000-000000000001', 'SERROLL');
insert into public.organization_members (organization_id, user_id, role) values
('38140000-0000-4000-8000-000000000010', '38140000-0000-4000-8000-000000000002', 'buero');
insert into public.clients (id, organization_id, name, client_type, address) values
('38140000-0000-4000-8000-000000000020', '38140000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38140000-0000-4000-8000-000000000050', '38140000-0000-4000-8000-000000000010', 'Heizung Neubau',
 'K-50', '38140000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38140000-0000-4000-8000-000000000002');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role;
insert into ids values ('standard', (select id from public.invoice_number_series
  where organization_id = '38140000-0000-4000-8000-000000000010'));

set local role service_role;

create function pg_temp.series(p_name text, p_prefix text) returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'numberPrefix', p_prefix, 'numberWithYear', false,
    'numberMinDigits', 3, 'nextNumber', 1, 'numberYear', 2000, 'active', true)
$$;
grant execute on function pg_temp.series(text, text) to service_role;
select public.save_invoice_number_series('38140000-0000-4000-8000-000000000001',
  '38140000-0000-4000-8000-000000000010', pg_temp.id('standard'), 1, pg_temp.series('Standard', 'RE-'));

-- Complete drafts: plain Rechnungen and Abschlagsrechnungen of the job.
insert into ids
select name, public.create_invoice('38140000-0000-4000-8000-000000000002', '38140000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38140000-0000-4000-8000-000000000020', 'job', '38140000-0000-4000-8000-000000000050',
  case when name like 'abschlag%' then 'abschlagsrechnung' else 'rechnung' end)
from unnest(array['rechnung_shared', 'abschlag_shared', 'rechnung_distinct', 'abschlag_distinct']) as name;
select public.save_invoice_draft('38140000-0000-4000-8000-000000000002', '38140000-0000-4000-8000-000000000010',
  pg_temp.id(name), 1, gen_random_uuid(),
  '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-02","paymentDueDays":14,"discountDays":null,
    "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
  '[{"name":"Monteurstunde","description":"","quantity":"1","unit":"hour","unitPriceCents":7200,
     "priceQuantity":1,"taxCategory":"S","taxRateBasisPoints":1900,"netCents":7200}]',
  '{"lineNetCents":7200,"taxCents":1368,"grossCents":8568}')
from unnest(array['rechnung_shared', 'abschlag_shared', 'rechnung_distinct', 'abschlag_distinct']) as name;

-- The previous release's calls: the number it checks comes from get_invoice_settings, the day is
-- Berlin's today.
create function pg_temp.legacy_number() returns text language sql as $$
  select public.get_invoice_settings('38140000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber'
$$;
grant execute on function pg_temp.legacy_number() to service_role;
create function pg_temp.legacy_issue(p_name text) returns text language sql as $$
  select public.issue_invoice('38140000-0000-4000-8000-000000000002', '38140000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 2, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}',
    pg_temp.legacy_number(), (clock_timestamp() at time zone 'Europe/Berlin')::date) ->> 'invoiceNumber'
$$;
grant execute on function pg_temp.legacy_issue(text) to service_role;
create function pg_temp.legacy_cancel(p_name text) returns text language sql as $$
  select public.cancel_invoice('38140000-0000-4000-8000-000000000002', '38140000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), gen_random_uuid(), 'Falsche Menge', false, pg_temp.legacy_number(),
    (clock_timestamp() at time zone 'Europe/Berlin')::date) ->> 'stornoNumber'
$$;
grant execute on function pg_temp.legacy_cancel(text) to service_role;
-- What a refusal must leave as it was: each series' next number and every issued number.
create function pg_temp.numbering() returns text language sql as $$
  select (
    (select array_agg((series.number_prefix, series.next_number)::text order by series.number_prefix)
      from public.invoice_number_series series
      where series.organization_id = '38140000-0000-4000-8000-000000000010'),
    (select array_agg((invoice.invoice_number, invoice.status)::text order by invoice.invoice_number)
      from public.invoices invoice
      where invoice.organization_id = '38140000-0000-4000-8000-000000000010' and invoice.status <> 'entwurf')
  )::text
$$;
grant execute on function pg_temp.numbering() to service_role;

-- One series for every kind: the previous release issues and cancels each kind as before.
do $$
declare
  v_numbers text[];
begin
  v_numbers := array[pg_temp.legacy_issue('rechnung_shared')];
  v_numbers := v_numbers || pg_temp.legacy_issue('abschlag_shared');
  v_numbers := v_numbers || pg_temp.legacy_cancel('abschlag_shared');
  if v_numbers is distinct from array['RE-001', 'RE-002', 'RE-003'] then
    raise exception 'with one series the previous release took %', v_numbers;
  end if;
end;
$$;

-- Abschlagsrechnungen take their own series „Abschlag“: plain Rechnungen still issue as before, an
-- Abschlagsrechnung is refused, and its refusal takes no number in either series.
insert into ids values ('abschlag', (public.save_invoice_number_series('38140000-0000-4000-8000-000000000001',
  '38140000-0000-4000-8000-000000000010', null, null, pg_temp.series('Abschlag', 'AB-')) ->> 'id')::uuid);
select public.set_invoice_kind_series('38140000-0000-4000-8000-000000000001', '38140000-0000-4000-8000-000000000010',
  jsonb_build_object('rechnung', pg_temp.id('standard'), 'anzahlungsrechnung', pg_temp.id('standard'),
    'abschlagsrechnung', pg_temp.id('abschlag'), 'schlussrechnung', pg_temp.id('standard')));
do $$
declare
  v_number text := pg_temp.legacy_issue('rechnung_distinct');
  v_before text := pg_temp.numbering();
begin
  if v_number is distinct from 'RE-004' then
    raise exception 'a plain Rechnung beside a second series took %', v_number;
  end if;
  perform pg_temp.expect_refusal('the previous release''s issue of an Abschlagsrechnung in its own series',
    $sql$select pg_temp.legacy_issue('abschlag_distinct')$sql$, 'invoice_number_moved');
  if pg_temp.numbering() is distinct from v_before
    or (select status from public.invoices where id = pg_temp.id('abschlag_distinct')) is distinct from 'entwurf' then
    raise exception 'a refused issue changed the numbering from % to %', v_before, pg_temp.numbering();
  end if;
end;
$$;

-- The current release issues it as AB-001; the previous release's Storno of it is refused and takes no
-- number. So is its Storno of an earlier „Standard“ Rechnung once plain Rechnungen take „Abschlag“ too,
-- while a Storno in the series a plain Rechnung takes still works.
do $$
declare
  v_number text := public.issue_invoice('38140000-0000-4000-8000-000000000002',
    '38140000-0000-4000-8000-000000000010', pg_temp.id('abschlag_distinct'), 2, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}',
    public.get_invoice_next_number('38140000-0000-4000-8000-000000000010', pg_temp.id('abschlag_distinct'))
      ->> 'nextInvoiceNumber', (clock_timestamp() at time zone 'Europe/Berlin')::date) ->> 'invoiceNumber';
  v_before text := pg_temp.numbering();
begin
  if v_number is distinct from 'AB-001' then
    raise exception 'the current release issued the Abschlagsrechnung as %', v_number;
  end if;
  perform pg_temp.expect_refusal('the previous release''s Storno of an invoice of another series',
    $sql$select pg_temp.legacy_cancel('abschlag_distinct')$sql$, 'invoice_number_moved');
  if pg_temp.numbering() is distinct from v_before then
    raise exception 'a refused Storno changed the numbering from % to %', v_before, pg_temp.numbering();
  end if;
  if pg_temp.legacy_cancel('rechnung_distinct') is distinct from 'RE-005' then
    raise exception 'the previous release''s Storno in the plain Rechnung''s series did not take RE-005';
  end if;
end;
$$;
select public.set_invoice_kind_series('38140000-0000-4000-8000-000000000001', '38140000-0000-4000-8000-000000000010',
  jsonb_build_object('rechnung', pg_temp.id('abschlag'), 'anzahlungsrechnung', pg_temp.id('standard'),
    'abschlagsrechnung', pg_temp.id('abschlag'), 'schlussrechnung', pg_temp.id('standard')));
do $$
declare
  v_before text := pg_temp.numbering();
begin
  perform pg_temp.expect_refusal('the previous release''s Storno of a „Standard“ Rechnung after plain Rechnungen moved',
    $sql$select pg_temp.legacy_cancel('rechnung_shared')$sql$, 'invoice_number_moved');
  if pg_temp.numbering() is distinct from v_before then
    raise exception 'a refused Storno changed the numbering from % to %', v_before, pg_temp.numbering();
  end if;
  -- Each series gapless over every call above, the refused ones included.
  if (select array_agg((series.number_prefix, series.next_number)::text order by series.number_prefix)
      from public.invoice_number_series series
      where series.organization_id = '38140000-0000-4000-8000-000000000010')
      is distinct from array['(AB-,2)', '(RE-,6)']
    or (select array_agg((invoice.invoice_number, invoice.status)::text order by invoice.invoice_number)
      from public.invoices invoice
      where invoice.organization_id = '38140000-0000-4000-8000-000000000010' and invoice.status <> 'entwurf')
      is distinct from array['(AB-001,ausgestellt)', '(RE-001,ausgestellt)', '(RE-002,storniert)',
        '(RE-003,ausgestellt)', '(RE-004,storniert)', '(RE-005,ausgestellt)'] then
    raise exception 'the previous release''s calls left %', pg_temp.numbering();
  end if;
end;
$$;

rollback;
