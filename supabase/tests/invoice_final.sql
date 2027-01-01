-- Schlussrechnungen: a Schlussrechnung deducts exactly every issued, uncancelled Anzahlungs- and
-- Abschlagsrechnung of its Auftrag or Projekt with its net and VAT per rate, copied when it takes its number
-- and never changed; at most one stands per work; no instalment is issued while it stands, and no instalment
-- it deducts is cancelled until it is; a field worker and another organization read and do nothing
-- (migration 20270901100000_deduct_every_instalment_in_a_schlussrechnung.sql). Each guard is tried through
-- the function and by a direct write.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38100000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'final-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38100000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'final-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38100000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'final-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38100000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'final-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38100000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Schluss', '38100000-0000-4000-8000-000000000001', 'FINSQLA'),
('38100000-0000-4000-8000-000000000011', 'Fremde Haustechnik Schluss', '38100000-0000-4000-8000-000000000004', 'FINSQLB');
insert into public.organization_members (organization_id, user_id, role) values
('38100000-0000-4000-8000-000000000010', '38100000-0000-4000-8000-000000000002', 'buero'),
('38100000-0000-4000-8000-000000000010', '38100000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('38100000-0000-4000-8000-000000000020', '38100000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('38100000-0000-4000-8000-000000000021', '38100000-0000-4000-8000-000000000010',
 'Bauträger Sonnenhang GmbH', 'gewerblich', 'Sonnenhang 2, 10117 Berlin');
-- The site's job, a second job, and a project.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38100000-0000-4000-8000-000000000050', '38100000-0000-4000-8000-000000000010', 'Heizung Neubau',
 'K-50', '38100000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38100000-0000-4000-8000-000000000002'),
('38100000-0000-4000-8000-000000000051', '38100000-0000-4000-8000-000000000010', 'Wartung Altbau',
 'K-51', '38100000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38100000-0000-4000-8000-000000000002'),
('38100000-0000-4000-8000-000000000052', '38100000-0000-4000-8000-000000000010', 'Wohnpark Großbaustelle',
 'K-52', '38100000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38100000-0000-4000-8000-000000000002'),
('38100000-0000-4000-8000-000000000053', '38100000-0000-4000-8000-000000000010', 'Bad erneuern',
 'K-53', '38100000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38100000-0000-4000-8000-000000000002'),
('38100000-0000-4000-8000-000000000054', '38100000-0000-4000-8000-000000000010', 'Küche anschließen',
 'K-54', '38100000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38100000-0000-4000-8000-000000000002');
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('38100000-0000-4000-8000-000000000060', '38100000-0000-4000-8000-000000000010', 'Wohnanlage Lindenhof',
 'KP-60', '38100000-0000-4000-8000-000000000020', '38100000-0000-4000-8000-000000000002');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text, p_detail text default null)
returns void
language plpgsql as $$
declare
  v_detail text;
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal and sqlstate is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    get stacked diagnostics v_detail = pg_exception_detail;
    if p_detail is not null and v_detail is distinct from p_detail then
      raise exception '% named % instead of %', p_label, v_detail, p_detail;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text, text) to service_role, authenticated;

-- Grants: the new function and table stay server-only.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role,
        'public.issue_final_invoice(uuid,uuid,uuid,integer,uuid,jsonb,text,date,jsonb,jsonb,uuid,text,text,bigint,text)',
        'EXECUTE')
      or has_function_privilege(v_role, 'app_private.invoice_settling_job(uuid,uuid)', 'EXECUTE')
      or has_table_privilege(v_role, 'public.invoice_deductions', 'SELECT')
      or has_table_privilege(v_role, 'public.invoice_deductions', 'INSERT') then
      raise exception '% reaches a Schlussrechnung function or its deductions', v_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.invoice_deductions', 'UPDATE')
    or has_table_privilege('service_role', 'public.invoice_deductions', 'DELETE') then
    raise exception 'the server may change a frozen deduction';
  end if;
end;
$$;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role, authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

set local role service_role;

insert into ids
select name, public.create_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38100000-0000-4000-8000-000000000020', work_kind, work_id, kind)
from (values
  ('anzahlung', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'anzahlungsrechnung'),
  ('abschlag', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'abschlagsrechnung'),
  ('cancelled', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'abschlagsrechnung'),
  ('late', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'abschlagsrechnung'),
  ('project', 'project', '38100000-0000-4000-8000-000000000060'::uuid, 'abschlagsrechnung'),
  ('readdressed', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'anzahlungsrechnung'),
  ('final', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'schlussrechnung'),
  ('small', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'schlussrechnung'),
  ('second', 'job', '38100000-0000-4000-8000-000000000050'::uuid, 'schlussrechnung'),
  ('visit', 'job', '38100000-0000-4000-8000-000000000051'::uuid, 'rechnung')
) as cases(name, work_kind, work_id, kind);

-- Issues in this transaction share issued_at. Assign the earlier issue the lower id for the tie-break.
with blockers as materialized (
  select public.create_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    gen_random_uuid(), '38100000-0000-4000-8000-000000000020', 'job',
    '38100000-0000-4000-8000-000000000050', 'abschlagsrechnung') as id
  from generate_series(1, 2)
)
insert into ids
select case row_number() over (order by id) when 1 then 'earlier' else 'newer' end, id
from blockers;

-- A Schlussrechnung names an Auftrag or Projekt, as an instalment does.
select pg_temp.expect_refusal('a Schlussrechnung without work', format('select public.create_invoice(%L, %L,
  gen_random_uuid(), %L, null, null, ''schlussrechnung'')', '38100000-0000-4000-8000-000000000002',
  '38100000-0000-4000-8000-000000000010', '38100000-0000-4000-8000-000000000020'), 'invoice_work_required');

-- An Abschlag billed to the job's earlier customer, before the job moved to the present one.
update public.invoices set client_id = '38100000-0000-4000-8000-000000000021'
where id = pg_temp.id('earlier');
-- An Anzahlung and the newer Abschlag addressed to an earlier Rechnungsempfänger.
update public.invoices set recipient_client_id = '38100000-0000-4000-8000-000000000021'
where id in (pg_temp.id('readdressed'), pg_temp.id('newer'));

-- Another work's Abschlag never blocks the job's Schlussrechnung, even with a different recipient.
update public.invoices set recipient_client_id = '38100000-0000-4000-8000-000000000021'
where id = pg_temp.id('project');

-- Lines at the server's amounts: 19 % only, or 19 % and 7 %.
create function pg_temp.fill(p_name text, p_lines jsonb, p_totals jsonb) returns integer language sql as $$
  select public.save_invoice_draft('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 1, gen_random_uuid(),
    '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-30","paymentDueDays":14,"discountDays":null,
      "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
    p_lines, p_totals)
$$;
create function pg_temp.line(p_net bigint, p_rate integer) returns jsonb language sql as $$
  select jsonb_build_object('name', 'Leistung', 'description', '', 'quantity', '1', 'unit', 'flat_rate',
    'unitPriceCents', p_net, 'priceQuantity', 1, 'taxCategory', 'S', 'taxRateBasisPoints', p_rate, 'netCents', p_net)
$$;
select pg_temp.fill(name, lines, totals) from (values
  ('anzahlung', jsonb_build_array(pg_temp.line(100000, 1900)),
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}'::jsonb),
  ('abschlag', jsonb_build_array(pg_temp.line(200000, 1900), pg_temp.line(10000, 700)),
    '{"lineNetCents":210000,"taxCents":38700,"grossCents":248700}'::jsonb),
  ('cancelled', jsonb_build_array(pg_temp.line(50000, 1900)),
    '{"lineNetCents":50000,"taxCents":9500,"grossCents":59500}'::jsonb),
  ('late', jsonb_build_array(pg_temp.line(30000, 1900)),
    '{"lineNetCents":30000,"taxCents":5700,"grossCents":35700}'::jsonb),
  ('readdressed', jsonb_build_array(pg_temp.line(100000, 1900)),
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}'::jsonb),
  ('earlier', jsonb_build_array(pg_temp.line(100000, 1900)),
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}'::jsonb),
  ('newer', jsonb_build_array(pg_temp.line(100000, 1900)),
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}'::jsonb),
  ('project', jsonb_build_array(pg_temp.line(100000, 1900)),
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}'::jsonb),
  ('visit', jsonb_build_array(pg_temp.line(100000, 1900)),
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}'::jsonb),
  -- The whole work: 5.000,00 € at 19 % and 200,00 € at 7 %.
  ('final', jsonb_build_array(pg_temp.line(500000, 1900), pg_temp.line(20000, 700)),
    '{"lineNetCents":520000,"taxCents":96400,"grossCents":616400}'::jsonb),
  ('second', jsonb_build_array(pg_temp.line(500000, 1900), pg_temp.line(20000, 700)),
    '{"lineNetCents":520000,"taxCents":96400,"grossCents":616400}'::jsonb),
  -- Less than the instalments.
  ('small', jsonb_build_array(pg_temp.line(10000, 1900)),
    '{"lineNetCents":10000,"taxCents":1900,"grossCents":11900}'::jsonb)
) as cases(name, lines, totals);

create function pg_temp.snapshot() returns jsonb language sql as $$
  select '{"organizationName":"Haustechnik Sonnenberg","profile":{"companyName":"Haustechnik Sonnenberg GmbH"},
    "files":{"logo":null,"stationery_first":null,"stationery_following":null},
    "buyer":{"name":"Hausverwaltung Lindenhof GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117",
    "city":"Berlin","countryCode":"DE"}}}'::jsonb
$$;
create function pg_temp.issue(p_name text) returns jsonb language sql as $$
  select public.issue_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 2, gen_random_uuid(), jsonb_set(pg_temp.snapshot(), '{buyer,name}',
      (select to_jsonb(recipient.name) from public.invoices invoice
       join public.clients recipient on recipient.id = invoice.recipient_client_id
         and recipient.organization_id = invoice.organization_id
       where invoice.id = pg_temp.id(p_name) and invoice.organization_id = '38100000-0000-4000-8000-000000000010')),
    public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date)
$$;
create function pg_temp.issue_final(
  p_name text, p_deductions jsonb, p_totals jsonb,
  p_actor uuid default '38100000-0000-4000-8000-000000000002',
  p_organization uuid default '38100000-0000-4000-8000-000000000010'
) returns jsonb language sql as $$
  select public.issue_final_invoice(p_actor, p_organization, pg_temp.id(p_name), 2, gen_random_uuid(),
    pg_temp.snapshot(), public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date, p_deductions, p_totals)
$$;
create function pg_temp.deduction(p_name text, p_rate integer, p_net bigint, p_tax bigint) returns jsonb
language sql as $$
  select jsonb_build_object('invoiceId', pg_temp.id(p_name), 'taxCategory', 'S', 'taxRateBasisPoints', p_rate,
    'netCents', p_net, 'taxCents', p_tax)
$$;
-- What the server computes for the job's issued, uncancelled instalments, and the totals left.
create function pg_temp.copy() returns jsonb language sql as $$
  select jsonb_build_array(pg_temp.deduction('anzahlung', 1900, 100000, 19000),
    pg_temp.deduction('abschlag', 1900, 200000, 38000), pg_temp.deduction('abschlag', 700, 10000, 700))
$$;
create function pg_temp.left_over() returns jsonb language sql as $$
  select '{"lineNetCents":210000,"taxCents":38700,"grossCents":248700}'::jsonb
$$;

-- One statement per issue, so each reads the number the one before left.
do $$
declare
  v_name text;
begin
  foreach v_name in array array['anzahlung', 'abschlag', 'cancelled', 'project', 'earlier', 'readdressed', 'visit'] loop
    perform pg_temp.issue(v_name);
  end loop;
  perform public.cancel_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    pg_temp.id('cancelled'), gen_random_uuid(), 'Doppelt gestellt', false,
    public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date);
end;
$$;

-- The draft reads what it would deduct now: the job's issued, uncancelled instalments with their net per
-- rate and their VAT; no draft, no cancelled one, no project's, none of an earlier customer or Rechnungsempfänger,
-- no Rechnung.
do $$
declare
  v_answer jsonb := public.get_invoice_with_line_sources('38100000-0000-4000-8000-000000000010',
    pg_temp.id('final'));
begin
  if v_answer ->> 'kind' is distinct from 'schlussrechnung'
    or (v_answer ->> 'deductibleCount')::integer is distinct from 2
    or v_answer -> 'deductions' is distinct from '[]'::jsonb
    or v_answer -> 'instalments' is distinct from '[]'::jsonb
    or (select jsonb_agg(jsonb_build_array(entry ->> 'invoiceId', entry ->> 'kind', entry ->> 'taxCents',
          entry -> 'rates') order by entry ->> 'kind')
        from jsonb_array_elements(v_answer -> 'deductible') entry)
      is distinct from jsonb_build_array(
        jsonb_build_array(pg_temp.id('abschlag'), 'abschlagsrechnung', '38700',
          '[{"netCents":200000,"taxRateBasisPoints":1900},{"netCents":10000,"taxRateBasisPoints":700}]'::jsonb),
        jsonb_build_array(pg_temp.id('anzahlung'), 'anzahlungsrechnung', '19000',
          '[{"netCents":100000,"taxRateBasisPoints":1900}]'::jsonb)) then
    raise exception 'a Schlussrechnung draft reads % deductible: %', v_answer ->> 'deductibleCount',
      v_answer -> 'deductible';
  end if;
end;
$$;

-- Other customers' and recipients' standing instalments are visible, never deductible.
do $$
declare
  v_answer jsonb := public.get_invoice_with_line_sources('38100000-0000-4000-8000-000000000010',
    pg_temp.id('final'));
  v_expected jsonb;
begin
  select jsonb_agg(jsonb_build_object('invoiceNumber', invoice_number, 'kind', kind,
      'recipientName', issue_snapshot -> 'buyer' ->> 'name') order by issued_at, id)
    into v_expected from public.invoices
    where organization_id = '38100000-0000-4000-8000-000000000010'
      and id in (pg_temp.id('earlier'), pg_temp.id('readdressed'));
  if (v_answer ->> 'nonDeductibleCount')::integer is distinct from 2
    or v_answer -> 'nonDeductible' is distinct from v_expected
    or exists (select 1 from jsonb_array_elements(v_answer -> 'deductible') entry
      where (entry ->> 'invoiceId')::uuid in (pg_temp.id('earlier'), pg_temp.id('readdressed'))) then
    raise exception 'other customers or recipients instalments must be listed as not deducted, never deductible';
  end if;
end;
$$;

-- The oldest standing Abschlag blocks first, whether its customer or recipient differs.
-- Cancel both in turn. The successful issue below still leaves the other recipient's Anzahlung undeducted.
select pg_temp.issue('newer');
select pg_temp.expect_refusal('the lower id when both Abschläge have the same issue time',
  'select pg_temp.issue_final(''final'', pg_temp.copy(), pg_temp.left_over())',
  'invoice_other_recipient_instalment', (
    select invoice_number from public.invoices
    where organization_id = '38100000-0000-4000-8000-000000000010' and id = pg_temp.id('earlier')
  ));

-- Model an earlier transaction in this rolled-back fixture: the higher id was issued first.
reset role;
set local session_replication_role = replica;
update public.invoices set issued_at = issued_at - interval '1 minute'
where organization_id = '38100000-0000-4000-8000-000000000010' and id = pg_temp.id('newer');
set local session_replication_role = origin;
set local role service_role;

do $$
declare
  v_org constant uuid := '38100000-0000-4000-8000-000000000010';
  v_name text;
  v_number text;
begin
  foreach v_name in array array['newer', 'earlier'] loop
    select invoice_number into strict v_number from public.invoices
    where organization_id = v_org and id = pg_temp.id(v_name);
    perform pg_temp.expect_refusal('the oldest standing Abschlag',
      'select pg_temp.issue_final(''final'', pg_temp.copy(), pg_temp.left_over())',
      'invoice_other_recipient_instalment', v_number);
    if public.get_invoice_with_billing_positions(v_org, pg_temp.id('final')) ->> 'blockingInstalmentNumber'
      is distinct from v_number then
      raise exception 'the server read must name the % standing Abschlag (%)', v_name, v_number;
    end if;
    perform public.cancel_invoice('38100000-0000-4000-8000-000000000002', v_org,
      pg_temp.id(v_name), gen_random_uuid(), 'Falscher Rechnungsempfänger', false,
      public.get_invoice_settings(v_org) ->> 'nextInvoiceNumber',
      (clock_timestamp() at time zone 'Europe/Berlin')::date);
  end loop;
  if public.get_invoice_with_billing_positions(v_org, pg_temp.id('final')) ->> 'blockingInstalmentNumber'
    is not null then
    raise exception 'the server read must omit the blocker after both Abschläge are cancelled';
  end if;
end;
$$;

-- a. The copy is exactly the work's instalments as issued, through the function and by a direct issue.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('a Schlussrechnung issued without its deductions', format('select pg_temp.issue(%L)', 'final'),
    'invoice_deductions_moved'),
  ('a copy without the Abschlag', format('select pg_temp.issue_final(%L, jsonb_build_array(%L::jsonb), %L)',
    'final', pg_temp.deduction('anzahlung', 1900, 100000, 19000),
    '{"lineNetCents":410000,"taxCents":77400,"grossCents":487400}'), 'invoice_deductions_moved'),
  ('a copy with another net', format('select pg_temp.issue_final(%L, %L::jsonb || jsonb_build_array(%L::jsonb), %L)',
    'final', jsonb_build_array(pg_temp.deduction('anzahlung', 1900, 100000, 19000),
      pg_temp.deduction('abschlag', 700, 10000, 700)), pg_temp.deduction('abschlag', 1900, 199999, 38000),
    '{"lineNetCents":210001,"taxCents":38700,"grossCents":248701}'), 'invoice_deductions_moved'),
  ('a copy whose VAT is not the instalment''s', format('select pg_temp.issue_final(%L, %L::jsonb || jsonb_build_array(%L::jsonb), %L)',
    'final', jsonb_build_array(pg_temp.deduction('anzahlung', 1900, 100000, 19000),
      pg_temp.deduction('abschlag', 700, 10000, 700)), pg_temp.deduction('abschlag', 1900, 200000, 37999),
    '{"lineNetCents":210000,"taxCents":38701,"grossCents":248701}'), 'invoice_deductions_moved'),
  ('a copy with the cancelled Abschlag', format('select pg_temp.issue_final(%L, pg_temp.copy() || jsonb_build_array(%L::jsonb), %L)',
    'final', pg_temp.deduction('cancelled', 1900, 50000, 9500),
    '{"lineNetCents":160000,"taxCents":29200,"grossCents":189200}'), 'invoice_deductions_moved'),
  ('a copy with the project''s Abschlag', format('select pg_temp.issue_final(%L, pg_temp.copy() || jsonb_build_array(%L::jsonb), %L)',
    'final', pg_temp.deduction('project', 1900, 100000, 19000),
    '{"lineNetCents":110000,"taxCents":19700,"grossCents":129700}'), 'invoice_deductions_moved'),
  ('a copy with the earlier customer''s Abschlag', format('select pg_temp.issue_final(%L, pg_temp.copy() || jsonb_build_array(%L::jsonb), %L)',
    'final', pg_temp.deduction('earlier', 1900, 100000, 19000),
    '{"lineNetCents":110000,"taxCents":19700,"grossCents":129700}'), 'invoice_deductions_moved'),
  ('a copy with the Anzahlung to an earlier Rechnungsempfänger', format('select pg_temp.issue_final(%L, pg_temp.copy() || jsonb_build_array(%L::jsonb), %L)',
    'final', pg_temp.deduction('readdressed', 1900, 100000, 19000),
    '{"lineNetCents":110000,"taxCents":19700,"grossCents":129700}'), 'invoice_deductions_moved'),
  ('totals that are not the lines less the deductions', format('select pg_temp.issue_final(%L, pg_temp.copy(), %L)',
    'final', '{"lineNetCents":520000,"taxCents":96400,"grossCents":616400}'), 'invoice_deductions_moved'),
  ('more deducted than billed', format('select pg_temp.issue_final(%L, pg_temp.copy(), %L)', 'small',
    '{"lineNetCents":-300000,"taxCents":-55800,"grossCents":-355800}'), 'invoice_final_negative'),
  ('an Abschlag through the Schlussrechnung''s issue', format('select pg_temp.issue_final(%L, ''[]'', %L)',
    'late', '{"lineNetCents":30000,"taxCents":5700,"grossCents":35700}'), 'invalid_input'),
  ('a field worker''s Schlussrechnung', format('select pg_temp.issue_final(%L, pg_temp.copy(), pg_temp.left_over(), %L)',
    'final', '38100000-0000-4000-8000-000000000003'), 'not_authorized'),
  ('another organization''s Schlussrechnung', format('select pg_temp.issue_final(%L, pg_temp.copy(), pg_temp.left_over(), %L, %L)',
    'final', '38100000-0000-4000-8000-000000000004', '38100000-0000-4000-8000-000000000011'), 'invoice_not_found'),
  ('a deduction inserted onto a plain draft', format('insert into public.invoice_deductions (organization_id,
    invoice_id, deducted_invoice_id, invoice_number, issue_date, kind, tax_category, tax_rate_basis_points,
    net_cents, tax_cents) select organization_id, %L, id, invoice_number, issue_date, kind, ''S'', 1900, 100000,
    19000 from public.invoices where id = %L', pg_temp.id('late'), pg_temp.id('anzahlung')), 'invoice_issued')
) as cases(label, statement, refusal);

-- Bypass issue_final_invoice: even a direct service-role issue must preserve VAT at each rate and in total.
create function pg_temp.issue_final_direct(p_deductions jsonb, p_tax bigint) returns void language plpgsql as $$
declare
  v_number text := public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber';
  v_date date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
begin
  insert into public.invoice_deductions (organization_id, invoice_id, deducted_invoice_id, invoice_number,
    issue_date, kind, tax_category, tax_rate_basis_points, net_cents, tax_cents)
  select instalment.organization_id, pg_temp.id('final'), instalment.id, instalment.invoice_number,
    instalment.issue_date, instalment.kind, entry ->> 'taxCategory',
    (entry ->> 'taxRateBasisPoints')::integer, (entry ->> 'netCents')::bigint, (entry ->> 'taxCents')::bigint
  from jsonb_array_elements(p_deductions) entry
  join public.invoices instalment on instalment.id = (entry ->> 'invoiceId')::uuid
    and instalment.organization_id = '38100000-0000-4000-8000-000000000010';
  update public.invoices set line_net_cents = 210000, tax_cents = p_tax, gross_cents = 210000 + p_tax
  where id = pg_temp.id('final') and organization_id = '38100000-0000-4000-8000-000000000010';
  insert into public.invoice_events (organization_id, invoice_id, event_type, status, version, payload,
    actor_id, attempt_key)
  values ('38100000-0000-4000-8000-000000000010', pg_temp.id('final'), 'issued', 'ausgestellt', 3,
    jsonb_build_object('invoiceNumber', v_number, 'issueDate', v_date, 'grossCents', 210000 + p_tax),
    '38100000-0000-4000-8000-000000000002', gen_random_uuid());
  update public.invoices set status = 'ausgestellt', invoice_number = v_number, issue_date = v_date,
    issued_at = now(), issued_by = '38100000-0000-4000-8000-000000000002',
    updated_by = '38100000-0000-4000-8000-000000000002', version = 3, issue_snapshot = pg_temp.snapshot()
  where id = pg_temp.id('final') and organization_id = '38100000-0000-4000-8000-000000000010';
end;
$$;
do $$
declare
  v_case record;
  v_failures text[] := '{}';
begin
  for v_case in select * from (values
    ('one cent moved between the Abschlag''s VAT rates', jsonb_build_array(
      pg_temp.deduction('anzahlung', 1900, 100000, 19000),
      pg_temp.deduction('abschlag', 1900, 200000, 38001),
      pg_temp.deduction('abschlag', 700, 10000, 699)), 38700),
    ('remaining VAT off by one cent with gross adjusted', pg_temp.copy(), 38701)
  ) as cases(label, deductions, tax) loop
    begin
      perform pg_temp.expect_refusal(v_case.label, format('select pg_temp.issue_final_direct(%L, %L)',
        v_case.deductions, v_case.tax), 'invoice_deductions_moved');
    exception when others then
      -- Each attempt rolls back independently, so both gaps are reported on the broken guard.
      v_failures := array_append(v_failures, sqlerrm);
    end;
  end loop;
  if cardinality(v_failures) > 0 then
    raise exception 'direct issue violated VAT invariants: %', array_to_string(v_failures, '; ');
  end if;
end;
$$;

-- „Korrigieren“ on a Schlussrechnung opens a draft with the totals of its lines, the whole work, never with
-- what the instalments left (migration 20271222120166_total_a_correction_draft_from_its_lines.sql).
create function pg_temp.draft(p_name text, p_job uuid, p_kind text, p_lines jsonb, p_totals jsonb) returns void
language plpgsql as $$
begin
  insert into ids values (p_name, public.create_invoice('38100000-0000-4000-8000-000000000002',
    '38100000-0000-4000-8000-000000000010', gen_random_uuid(), '38100000-0000-4000-8000-000000000020', 'job', p_job,
    p_kind));
  perform pg_temp.fill(p_name, p_lines, p_totals);
end;
$$;
create function pg_temp.correct(p_name text, p_correction text) returns void language plpgsql as $$
begin
  insert into ids values (p_correction, (public.cancel_invoice('38100000-0000-4000-8000-000000000002',
    '38100000-0000-4000-8000-000000000010', pg_temp.id(p_name), gen_random_uuid(), 'Falsche Menge', true,
    public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date) ->> 'correctionId')::uuid);
  -- What the commit checks of the cancel's history entry and the rows it names.
  set constraints invoice_history_kept immediate;
  set constraints invoice_history_kept deferred;
end;
$$;
create function pg_temp.totals(p_name text) returns text language sql as $$
  select (status, line_net_cents, tax_cents, gross_cents)::text from public.invoices where id = pg_temp.id(p_name)
$$;
-- Two lines and a discount at 19 %, whose VAT rounds to another cent per line, one line at 7 % and one at 0 %.
create function pg_temp.mixed_lines() returns jsonb language sql as $$
  select jsonb_build_array(pg_temp.line(50003, 1900), pg_temp.line(50003, 1900),
    pg_temp.line(10000, 1900) || '{"name":"Nachlass","quantity":"-1","netCents":-10000}', pg_temp.line(20005, 700),
    pg_temp.line(5000, 0) || '{"taxCategory":"Z"}')
$$;
do $$
declare
  v_kind text;
begin
  -- 1.190,00 € of work, 238,00 € billed before, 952,00 € left.
  perform pg_temp.draft('bath_deposit', '38100000-0000-4000-8000-000000000053', 'anzahlungsrechnung',
    jsonb_build_array(pg_temp.line(20000, 1900)), '{"lineNetCents":20000,"taxCents":3800,"grossCents":23800}');
  perform pg_temp.issue('bath_deposit');
  perform pg_temp.draft('bath', '38100000-0000-4000-8000-000000000053', 'schlussrechnung',
    jsonb_build_array(pg_temp.line(100000, 1900)), '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}');
  perform pg_temp.issue_final('bath', jsonb_build_array(pg_temp.deduction('bath_deposit', 1900, 20000, 3800)),
    '{"lineNetCents":80000,"taxCents":15200,"grossCents":95200}');
  perform pg_temp.correct('bath', 'bath_correction');
  if pg_temp.totals('bath_correction') is distinct from '(entwurf,100000,19000,119000)' then
    raise exception 'the correction draft of a Schlussrechnung stores % instead of its lines'' totals',
      pg_temp.totals('bath_correction');
  end if;
  if pg_temp.totals('bath') is distinct from '(storniert,80000,15200,95200)'
    or (select (line_net_cents, tax_cents, gross_cents)::text from public.invoices
        where cancels_invoice_id = pg_temp.id('bath')) is distinct from '(-80000,-15200,-95200)' then
    raise exception 'the correction moved the cancelled Schlussrechnung or its Stornorechnung';
  end if;

  -- Issued without a save, the correction asks for the same rest.
  perform public.issue_final_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    pg_temp.id('bath_correction'), 1, gen_random_uuid(), pg_temp.snapshot(),
    public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date,
    jsonb_build_array(pg_temp.deduction('bath_deposit', 1900, 20000, 3800)),
    '{"lineNetCents":80000,"taxCents":15200,"grossCents":95200}');
  if pg_temp.totals('bath_correction') is distinct from '(ausgestellt,80000,15200,95200)' then
    raise exception 'the unsaved correction was issued as %', pg_temp.totals('bath_correction');
  end if;

  perform pg_temp.draft('kitchen_deposit', '38100000-0000-4000-8000-000000000054', 'abschlagsrechnung',
    jsonb_build_array(pg_temp.line(20001, 1900), pg_temp.line(5001, 700)),
    '{"lineNetCents":25002,"taxCents":4150,"grossCents":29152}');
  perform pg_temp.issue('kitchen_deposit');
  perform pg_temp.draft('kitchen', '38100000-0000-4000-8000-000000000054', 'schlussrechnung', pg_temp.mixed_lines(),
    '{"lineNetCents":115011,"taxCents":18501,"grossCents":133512}');
  perform pg_temp.issue_final('kitchen', jsonb_build_array(pg_temp.deduction('kitchen_deposit', 1900, 20001, 3800),
    pg_temp.deduction('kitchen_deposit', 700, 5001, 350)),
    '{"lineNetCents":90009,"taxCents":14351,"grossCents":104360}');
  perform pg_temp.correct('kitchen', 'kitchen_correction');
  if pg_temp.totals('kitchen_correction') is distinct from '(entwurf,115011,18501,133512)' then
    raise exception 'the correction draft with several VAT rates stores %', pg_temp.totals('kitchen_correction');
  end if;

  -- Every other kind stores its lines' totals at issue too, so its correction keeps the original's.
  foreach v_kind in array array['rechnung', 'anzahlungsrechnung', 'abschlagsrechnung'] loop
    perform pg_temp.draft(v_kind, '38100000-0000-4000-8000-000000000054', v_kind, pg_temp.mixed_lines(),
      '{"lineNetCents":115011,"taxCents":18501,"grossCents":133512}');
    perform pg_temp.issue(v_kind);
    perform pg_temp.correct(v_kind, v_kind || '_correction');
    if pg_temp.totals(v_kind || '_correction') is distinct from '(entwurf,115011,18501,133512)' then
      raise exception 'the correction draft of a % stores %', v_kind, pg_temp.totals(v_kind || '_correction');
    end if;
  end loop;
end;
$$;

-- The migration's repair, as it ran: only an unsaved correction draft of a Schlussrechnung with what was left
-- takes its lines' totals. Every other row stays, and so do that draft's version and its open page's save.
create function pg_temp.repair_correction_drafts() returns void language plpgsql as $$
begin
  perform draft.id from public.invoices draft
  where draft.status = 'entwurf' and draft.kind = 'schlussrechnung'
    and draft.corrects_invoice_id is not null and draft.submitted_at is null
    and draft.organization_id = '38100000-0000-4000-8000-000000000010'
  order by draft.id
  for update;
  update public.invoices draft set
    line_net_cents = totals.line_net_cents, tax_cents = totals.tax_cents, gross_cents = totals.gross_cents
  from public.invoices source
  cross join lateral app_private.invoice_line_totals(source.organization_id, source.id) totals
  where source.status = 'entwurf' and source.kind = 'schlussrechnung'
    and source.corrects_invoice_id is not null and source.submitted_at is null
    and source.organization_id = '38100000-0000-4000-8000-000000000010'
    and draft.id = source.id
    and (draft.line_net_cents, draft.tax_cents, draft.gross_cents)
      is distinct from (totals.line_net_cents, totals.tax_cents, totals.gross_cents);
end;
$$;
select pg_temp.correct('bath_correction', 'bath_waiting');
select pg_temp.draft('by_hand', '38100000-0000-4000-8000-000000000054', 'schlussrechnung', pg_temp.mixed_lines(),
  '{"lineNetCents":115011,"taxCents":18501,"grossCents":133512}');
-- The totals drafts took before: what was left. Two rows the repair must not reach hold them too.
update public.invoices set line_net_cents = 80000, tax_cents = 15200, gross_cents = 95200
where id = pg_temp.id('bath_waiting');
update public.invoices set line_net_cents = 90009, tax_cents = 14351, gross_cents = 104360
where id in (pg_temp.id('kitchen_correction'), pg_temp.id('by_hand'), pg_temp.id('rechnung_correction'));
select public.set_invoice_release_required('38100000-0000-4000-8000-000000000001',
  '38100000-0000-4000-8000-000000000010', true);
select public.submit_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
  pg_temp.id('bath_waiting'), 1, gen_random_uuid());
reset role;
create temp table before_repair on commit drop as
select invoice.id, to_jsonb(invoice) as stored from public.invoices invoice
where invoice.organization_id = '38100000-0000-4000-8000-000000000010';
select pg_temp.repair_correction_drafts();
do $$
declare
  v_changed jsonb := (select jsonb_agg(before_repair.id) from before_repair
    join public.invoices invoice on invoice.id = before_repair.id
    where to_jsonb(invoice) is distinct from before_repair.stored);
begin
  if v_changed is distinct from jsonb_build_array(pg_temp.id('kitchen_correction'))
    or (select to_jsonb(invoice) from public.invoices invoice where invoice.id = pg_temp.id('kitchen_correction'))
      is distinct from (select stored || '{"line_net_cents":115011,"tax_cents":18501,"gross_cents":133512}'
        from before_repair where id = pg_temp.id('kitchen_correction')) then
    raise exception 'the repair changed %, the unsaved correction reads %', v_changed,
      pg_temp.totals('kitchen_correction');
  end if;
end;
$$;
set local role service_role;
select pg_temp.fill('kitchen_correction', pg_temp.mixed_lines(),
  '{"lineNetCents":115011,"taxCents":18501,"grossCents":133512}');
select public.set_invoice_release_required('38100000-0000-4000-8000-000000000001',
  '38100000-0000-4000-8000-000000000010', false);

-- A Stornorechnung of the Abschlag drafted by a direct write before the Schlussrechnung stands; it may not
-- issue once the Schlussrechnung deducts the Abschlag.
insert into ids values ('early_storno', gen_random_uuid());
insert into public.invoice_events (organization_id, invoice_id, event_type, status, version, payload, actor_id,
  attempt_key)
select organization_id, id, 'cancelled', 'storniert', version, jsonb_build_object('stornoId', pg_temp.id('early_storno')),
  '38100000-0000-4000-8000-000000000002', gen_random_uuid()
from public.invoices where id = pg_temp.id('abschlag');
insert into public.invoices (id, organization_id, client_id, recipient_client_id, job_id, cancels_invoice_id,
  cancellation_reason)
values (pg_temp.id('early_storno'), '38100000-0000-4000-8000-000000000010', '38100000-0000-4000-8000-000000000020',
  '38100000-0000-4000-8000-000000000020', '38100000-0000-4000-8000-000000000050', pg_temp.id('abschlag'), 'Zu hoch');

-- Issued: the number, the copy from each instalment's own row, the totals left.
do $$
declare
  v_answer jsonb := pg_temp.issue_final('final', pg_temp.copy(), pg_temp.left_over());
begin
  if (select (status, line_net_cents, tax_cents, gross_cents)::text from public.invoices
      where id = pg_temp.id('final')) is distinct from '(ausgestellt,210000,38700,248700)'
    or v_answer ->> 'grossCents' is distinct from '248700' then
    raise exception 'the Schlussrechnung was issued as % (answer %)',
      (select to_jsonb(invoice) from public.invoices invoice where invoice.id = pg_temp.id('final')), v_answer;
  end if;
  if (select jsonb_agg(jsonb_build_array(deduction.deducted_invoice_id, deduction.invoice_number,
        deduction.issue_date, deduction.kind, deduction.tax_rate_basis_points, deduction.net_cents,
        deduction.tax_cents) order by deduction.kind, deduction.tax_rate_basis_points)
      from public.invoice_deductions deduction where deduction.invoice_id = pg_temp.id('final'))
    is distinct from (select jsonb_agg(jsonb_build_array(instalment.id, instalment.invoice_number,
        instalment.issue_date, instalment.kind, rate, net, tax) order by instalment.kind, rate)
      from public.invoices instalment
      join (values ('abschlag', 700, 10000, 700), ('abschlag', 1900, 200000, 38000),
        ('anzahlung', 1900, 100000, 19000)) as expected(name, rate, net, tax)
        on instalment.id = pg_temp.id(expected.name)) then
    raise exception 'the frozen deductions read %',
      (select jsonb_agg(to_jsonb(deduction)) from public.invoice_deductions deduction
       where deduction.invoice_id = pg_temp.id('final'));
  end if;
end;
$$;

-- Validate the successful issue's deferred events outside a refusal assertion.
set constraints invoice_deduction_issued immediate;

-- The copy never changes and stays with its Schlussrechnung.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('a frozen deduction changed', format('update public.invoice_deductions set net_cents = 1 where invoice_id = %L',
    pg_temp.id('final')), '42501'),
  ('a frozen deduction deleted', format('delete from public.invoice_deductions where invoice_id = %L',
    pg_temp.id('final')), '42501'),
  ('a deduction added to an issued Schlussrechnung', format('insert into public.invoice_deductions
    (organization_id, invoice_id, deducted_invoice_id, invoice_number, issue_date, kind, tax_category,
    tax_rate_basis_points, net_cents, tax_cents) select organization_id, %L, id, invoice_number, issue_date, kind,
    ''S'', 1900, 50000, 9500 from public.invoices where id = %L', pg_temp.id('final'), pg_temp.id('cancelled')),
    'invoice_issued')
) as cases(label, statement, refusal);
reset role;
-- Even a role that may write the table: the trigger keeps every row.
select pg_temp.expect_refusal(label, statement, 'invoice_issued')
from (values
  ('a frozen deduction changed by the owner', format('update public.invoice_deductions set net_cents = 1
    where invoice_id = %L', pg_temp.id('final'))),
  ('a frozen deduction deleted by the owner', format('delete from public.invoice_deductions where invoice_id = %L',
    pg_temp.id('final')))
) as cases(label, statement);
set local role service_role;

-- A deduction stands only beside its issued Schlussrechnung: one left on a draft fails at commit.
set constraints invoice_deduction_issued deferred;
create function pg_temp.leave_deduction_on_draft() returns void language plpgsql as $$
begin
  insert into public.invoice_deductions (organization_id, invoice_id, deducted_invoice_id, invoice_number,
    issue_date, kind, tax_category, tax_rate_basis_points, net_cents, tax_cents)
  select organization_id, pg_temp.id('second'), id, invoice_number, issue_date, kind, 'S', 1900, 100000, 19000
  from public.invoices where id = pg_temp.id('anzahlung');
  set constraints invoice_deduction_issued immediate;
end;
$$;
select pg_temp.expect_refusal('a deduction left on a draft', 'select pg_temp.leave_deduction_on_draft()',
  'invoice_deductions_moved');
set constraints invoice_deduction_issued deferred;

-- The issued Schlussrechnung reads its frozen deductions and nothing deductible.
do $$
declare
  v_answer jsonb := public.get_invoice_with_line_sources('38100000-0000-4000-8000-000000000010',
    pg_temp.id('final'));
begin
  if jsonb_array_length(v_answer -> 'deductions') is distinct from 3 or v_answer -> 'deductible' is distinct from '[]'::jsonb
    or v_answer -> 'nonDeductible' is distinct from '[]'::jsonb
    or (v_answer ->> 'nonDeductibleCount')::integer is distinct from 0
    -- One transaction issues them all at the same time, so the order falls to the ids.
    or not exists (select 1 from jsonb_array_elements(v_answer -> 'deductions') entry
      where (entry ->> 'invoiceId')::uuid = pg_temp.id('anzahlung')) then
    raise exception 'an issued Schlussrechnung reads % and %', v_answer -> 'deductions', v_answer -> 'deductible';
  end if;
  if public.get_invoice_with_line_sources('38100000-0000-4000-8000-000000000011', pg_temp.id('final')) is not null then
    raise exception 'another organization read a Schlussrechnung';
  end if;
end;
$$;

-- While invoices need release, Büro submits no instalment the Admin could never release.
select public.set_invoice_release_required('38100000-0000-4000-8000-000000000001',
  '38100000-0000-4000-8000-000000000010', true);
select pg_temp.expect_refusal('an Abschlag submitted while the Schlussrechnung stands', format(
  'select public.submit_invoice(%L, %L, %L, (select version from public.invoices where id = %L), gen_random_uuid())',
  '38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010', pg_temp.id('late'),
  pg_temp.id('late')), 'invoice_final_issued');
select public.set_invoice_release_required('38100000-0000-4000-8000-000000000001',
  '38100000-0000-4000-8000-000000000010', false);

-- b. No instalment, and a. no second Schlussrechnung, while it stands: through the function and directly.
-- c. No Stornorechnung of an instalment it deducts: through cancel_invoice and directly.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('an Abschlag issued after the Schlussrechnung', format('select pg_temp.issue(%L)', 'late'),
    'invoice_final_issued'),
  ('an Abschlag turned Ausgestellt directly', format('update public.invoices set status = ''ausgestellt'',
    invoice_number = ''RE-X'', issue_date = (now() at time zone ''Europe/Berlin'')::date where id = %L',
    pg_temp.id('late')), 'invoice_final_issued'),
  ('a second Schlussrechnung', format('select pg_temp.issue_final(%L, pg_temp.copy(), pg_temp.left_over())',
    'second'), 'invoice_final_issued'),
  ('a deducted Anzahlung cancelled', format('select public.cancel_invoice(%L, %L, %L, gen_random_uuid(),
    ''Zu hoch'', false, public.get_invoice_settings(%L) ->> ''nextInvoiceNumber'',
    (now() at time zone ''Europe/Berlin'')::date)', '38100000-0000-4000-8000-000000000002',
    '38100000-0000-4000-8000-000000000010', pg_temp.id('anzahlung'), '38100000-0000-4000-8000-000000000010'),
    'invoice_deducted'),
  ('a Stornorechnung drafted before the Schlussrechnung, issued after it', format('update public.invoices
    set status = ''ausgestellt'' where id = %L', pg_temp.id('early_storno')), 'invoice_deducted'),
  ('a deducted Anzahlung turned Storniert directly', format('update public.invoices set status = ''storniert''
    where id = %L', pg_temp.id('anzahlung')), 'invoice_deducted'),
  ('a Stornorechnung of a deducted Abschlag inserted', format('insert into public.invoices (organization_id,
    client_id, recipient_client_id, job_id, cancels_invoice_id, cancellation_reason) values (%L, %L, %L, %L, %L,
    ''Zu hoch'')', '38100000-0000-4000-8000-000000000010', '38100000-0000-4000-8000-000000000020',
    '38100000-0000-4000-8000-000000000020', '38100000-0000-4000-8000-000000000050', pg_temp.id('abschlag')),
    'invoice_deducted')
) as cases(label, statement, refusal);

-- E11's settled visit job: an issued, uncancelled Rechnung or Schlussrechnung on it.
do $$
begin
  if (select invoice_id from app_private.invoice_settling_job('38100000-0000-4000-8000-000000000010',
      '38100000-0000-4000-8000-000000000050')) is distinct from pg_temp.id('final')
    or (select invoice_id from app_private.invoice_settling_job('38100000-0000-4000-8000-000000000010',
      '38100000-0000-4000-8000-000000000051')) is distinct from pg_temp.id('visit')
    or exists (select 1 from app_private.invoice_settling_job('38100000-0000-4000-8000-000000000011',
      '38100000-0000-4000-8000-000000000050')) then
    raise exception 'the settling invoice of a job is read wrong';
  end if;
end;
$$;

-- Cancelling the Schlussrechnung frees its instalments: its Stornorechnung reads the deductions it reverses,
-- the Anzahlung can be cancelled and the late Abschlag issued, and the job is no longer settled.
do $$
declare
  v_storno uuid := (public.cancel_invoice('38100000-0000-4000-8000-000000000002',
    '38100000-0000-4000-8000-000000000010', pg_temp.id('final'), gen_random_uuid(), 'Falscher Betrag', false,
    public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date) ->> 'stornoId')::uuid;
  v_answer jsonb := public.get_invoice_with_line_sources('38100000-0000-4000-8000-000000000010', v_storno);
begin
  if (select (kind, status, gross_cents)::text from public.invoices where id = v_storno)
      is distinct from '(schlussrechnung,ausgestellt,-248700)'
    or jsonb_array_length(v_answer -> 'deductions') is distinct from 3 then
    raise exception 'the Schlussrechnung''s Stornorechnung reads %', v_answer -> 'deductions';
  end if;
  perform public.cancel_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    pg_temp.id('anzahlung'), gen_random_uuid(), 'Zu hoch', false,
    public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date);
  perform pg_temp.issue('late');
  if (select status from public.invoices where id = pg_temp.id('late')) is distinct from 'ausgestellt'
    or exists (select 1 from app_private.invoice_settling_job('38100000-0000-4000-8000-000000000010',
      '38100000-0000-4000-8000-000000000050')) then
    raise exception 'a cancelled Schlussrechnung still holds its work';
  end if;
end;
$$;
reset role;

-- At most 100 instalments per Schlussrechnung: with 101 standing it takes no number; one cancelled, it issues.
set local role service_role;
do $$
declare
  v_index integer;
  v_number text;
  v_name text;
  v_answer jsonb;
begin
  insert into ids values ('many', public.create_invoice('38100000-0000-4000-8000-000000000002',
    '38100000-0000-4000-8000-000000000010', gen_random_uuid(), '38100000-0000-4000-8000-000000000020', 'job',
    '38100000-0000-4000-8000-000000000052', 'schlussrechnung'));
  perform pg_temp.fill('many', jsonb_build_array(pg_temp.line(200000, 1900)),
    '{"lineNetCents":200000,"taxCents":38000,"grossCents":238000}');
  for v_index in 1..101 loop
    v_name := 'many_' || v_index;
    insert into ids values (v_name, public.create_invoice('38100000-0000-4000-8000-000000000002',
      '38100000-0000-4000-8000-000000000010', gen_random_uuid(), '38100000-0000-4000-8000-000000000020', 'job',
      '38100000-0000-4000-8000-000000000052', 'abschlagsrechnung'));
    perform pg_temp.fill(v_name, jsonb_build_array(pg_temp.line(1000, 1900)),
      '{"lineNetCents":1000,"taxCents":190,"grossCents":1190}');
    perform pg_temp.issue(v_name);
  end loop;
  -- The warning is capped too, but its count and oldest-first order reveal the overflow.
  update public.invoices set recipient_client_id = '38100000-0000-4000-8000-000000000021'
    where id = pg_temp.id('many');
  v_answer := public.get_invoice_with_line_sources('38100000-0000-4000-8000-000000000010', pg_temp.id('many'));
  if (v_answer ->> 'nonDeductibleCount')::integer is distinct from 101
    or (v_answer ->> 'deductibleCount')::integer is distinct from 0
    or v_answer -> 'nonDeductible' is distinct from (
      select jsonb_agg(jsonb_build_object('invoiceNumber', page.invoice_number, 'kind', page.kind,
          'recipientName', page.issue_snapshot -> 'buyer' ->> 'name') order by page.issued_at, page.id)
      from (select * from public.invoices
        where organization_id = '38100000-0000-4000-8000-000000000010'
          and job_id = '38100000-0000-4000-8000-000000000052' and status = 'ausgestellt'
        order by issued_at, id limit 100) page
    ) then
    raise exception 'not deducted instalments must be capped oldest first and counted in full';
  end if;
  update public.invoices set recipient_client_id = '38100000-0000-4000-8000-000000000020'
    where id = pg_temp.id('many');
  v_number := public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber';
  begin
    perform pg_temp.issue_final('many', (select jsonb_agg(pg_temp.deduction('many_' || index, 1900, 1000, 190))
      from generate_series(1, 101) index), '{"lineNetCents":99000,"taxCents":18810,"grossCents":117810}');
    raise exception 'a Schlussrechnung deducting 101 instalments was issued';
  exception when others then
    if sqlerrm is distinct from 'invoice_deductions_exceeded' then raise; end if;
  end;
  if public.get_invoice_settings('38100000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber'
    is distinct from v_number then
    raise exception 'a refused Schlussrechnung took a number';
  end if;
  perform public.cancel_invoice('38100000-0000-4000-8000-000000000002', '38100000-0000-4000-8000-000000000010',
    pg_temp.id('many_101'), gen_random_uuid(), 'Doppelt gestellt', false, v_number,
    (now() at time zone 'Europe/Berlin')::date);
  perform pg_temp.issue_final('many', (select jsonb_agg(pg_temp.deduction('many_' || index, 1900, 1000, 190))
    from generate_series(1, 100) index), '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}');
  if (select count(*) from public.invoice_deductions where invoice_id = pg_temp.id('many')) is distinct from 100::bigint
  then
    raise exception 'a Schlussrechnung of 100 instalments froze % deductions',
      (select count(*) from public.invoice_deductions where invoice_id = pg_temp.id('many'));
  end if;
end;
$$;
reset role;

-- Deleting the organization removes its frozen deductions with its invoices.
delete from public.organizations where id = '38100000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.invoice_deductions
      where organization_id = '38100000-0000-4000-8000-000000000010') then
    raise exception 'an organization''s deletion left its deductions';
  end if;
end;
$$;

-- A signed-in session reads no deduction, whatever its role.
create function pg_temp.deductions_readable_by(p_user uuid) returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform count(*) from public.invoice_deductions;
  exception when insufficient_privilege then
    execute 'reset role';
    return false;
  end;
  execute 'reset role';
  return true;
end;
$$;
do $$
begin
  if pg_temp.deductions_readable_by('38100000-0000-4000-8000-000000000001')
    or pg_temp.deductions_readable_by('38100000-0000-4000-8000-000000000003')
    or pg_temp.deductions_readable_by('38100000-0000-4000-8000-000000000004') then
    raise exception 'a signed-in session reads the deductions';
  end if;
end;
$$;

rollback;
