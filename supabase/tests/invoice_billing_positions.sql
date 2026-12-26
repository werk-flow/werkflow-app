-- An invoice draft from a frozen billing step: its lines name the step's
-- billable positions; no two non-cancelled invoices bill one position, except
-- a Schlussrechnung beside an Abschlagsrechnung of its buyer, which it
-- deducts, also one issued after it was drafted or submitted; a save keeps or
-- drops only the draft's own positions; a line
-- removed from a draft and a cancelled invoice free it; a correction keeps its
-- original's positions; a Schlussrechnung is refused once a step was frozen
-- after the server counted the work's steps; a field worker and another
-- organization draft nothing; a draft submitted for release says so
-- (migrations 20271003100000_draft_an_invoice_from_a_billing_step.sql and
-- 20271222120062_name_a_waiting_invoice_on_its_billing_positions.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('46200000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'positions-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('46200000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'positions-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('46200000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'positions-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('46200000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'positions-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('46200000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Positionen', '46200000-0000-4000-8000-000000000001', 'BILLPOSA'),
('46200000-0000-4000-8000-000000000011', 'Fremde Haustechnik Positionen', '46200000-0000-4000-8000-000000000004', 'BILLPOSB');
insert into public.organization_members (organization_id, user_id, role) values
('46200000-0000-4000-8000-000000000010', '46200000-0000-4000-8000-000000000002', 'buero'),
('46200000-0000-4000-8000-000000000010', '46200000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('46200000-0000-4000-8000-000000000020', '46200000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('46200000-0000-4000-8000-000000000021', '46200000-0000-4000-8000-000000000011',
 'Fremde Hausverwaltung GmbH', 'gewerblich', 'Fremdweg 1, 10117 Berlin'),
('46200000-0000-4000-8000-000000000022', '46200000-0000-4000-8000-000000000010',
 'Erika Musterfrau', 'privat', 'Lindenweg 2, 10117 Berlin');
-- The reviewed job, a second job of the same customer, and another organization's job.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('46200000-0000-4000-8000-000000000050', '46200000-0000-4000-8000-000000000010', 'Heizung Hofweg 1',
 'W-50', '46200000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '46200000-0000-4000-8000-000000000002'),
('46200000-0000-4000-8000-000000000051', '46200000-0000-4000-8000-000000000010', 'Bad Hofweg 1',
 'W-51', '46200000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '46200000-0000-4000-8000-000000000002'),
('46200000-0000-4000-8000-000000000059', '46200000-0000-4000-8000-000000000011', 'Fremde Baustelle',
 'W-59', '46200000-0000-4000-8000-000000000021', 'nicht_bearbeitet', '46200000-0000-4000-8000-000000000004');

-- The steps as save_billing_step leaves them; their order lines stay unwritten, so the seed bypasses
-- the foreign keys. Step 1 of job 50: 2,5 m pipe, 150 seals at 12 € per 100 (7 %), and 1 m pipe
-- excluded; step 2 of job 50: the Montage, the Inbetriebnahme and the Spülung; job 51's step and
-- another organization's.
set local session_replication_role = replica;
insert into public.billing_steps (id, organization_id, job_id, number, attempt_key, created_by) values
('46200000-0000-4000-8000-000000000070', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000050', 1, gen_random_uuid(), '46200000-0000-4000-8000-000000000002'),
('46200000-0000-4000-8000-000000000071', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000050', 2, gen_random_uuid(), '46200000-0000-4000-8000-000000000002'),
('46200000-0000-4000-8000-000000000072', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000051', 1, gen_random_uuid(), '46200000-0000-4000-8000-000000000002'),
('46200000-0000-4000-8000-000000000079', '46200000-0000-4000-8000-000000000011',
 '46200000-0000-4000-8000-000000000059', 1, gen_random_uuid(), '46200000-0000-4000-8000-000000000004');
insert into public.billing_step_positions (id, organization_id, step_id, position, source_kind, order_line_id,
  name, unit, unit_label, quantity, decision, exclusion_reason, unit_price_cents, price_quantity,
  tax_rate_basis_points, amount_cents) values
('46200000-0000-4000-8000-000000000080', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000070', 1, 'auftragsumfang', gen_random_uuid(), 'Kupferrohr 15 mm', 'meter', 'm',
 2.500, 'billable', null, 1250, 1, 1900, 3125),
('46200000-0000-4000-8000-000000000081', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000070', 2, 'auftragsumfang', gen_random_uuid(), 'Dichtungen', 'piece', 'Stk',
 150.000, 'billable', null, 1200, 100, 700, 1800),
('46200000-0000-4000-8000-000000000082', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000070', 3, 'auftragsumfang', gen_random_uuid(), 'Kupferrohr 15 mm', 'meter', 'm',
 1.000, 'excluded', 'Gewährleistung', 1250, 1, 1900, 1250),
('46200000-0000-4000-8000-000000000083', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000071', 1, 'auftragsumfang', gen_random_uuid(), 'Montagepauschale', 'flat_rate',
 'psch', 1.000, 'billable', null, 80000, 1, 1900, 80000),
('46200000-0000-4000-8000-000000000084', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000072', 1, 'auftragsumfang', gen_random_uuid(), 'Heizkörper', 'piece', 'Stk',
 1.000, 'billable', null, 30000, 1, 1900, 30000),
('46200000-0000-4000-8000-000000000089', '46200000-0000-4000-8000-000000000011',
 '46200000-0000-4000-8000-000000000079', 1, 'auftragsumfang', gen_random_uuid(), 'Fremdes Rohr', 'meter', 'm',
 1.000, 'billable', null, 1000, 1, 1900, 1000),
('46200000-0000-4000-8000-000000000087', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000072', 2, 'auftragsumfang', gen_random_uuid(), 'Thermostatkopf', 'piece', 'Stk',
 2.000, 'billable', null, 2500, 1, 1900, 5000),
('46200000-0000-4000-8000-000000000085', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000071', 2, 'auftragsumfang', gen_random_uuid(), 'Inbetriebnahme', 'flat_rate',
 'psch', 1.000, 'billable', null, 25000, 1, 1900, 25000),
('46200000-0000-4000-8000-000000000086', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000071', 3, 'auftragsumfang', gen_random_uuid(), 'Spülung', 'flat_rate',
 'psch', 1.000, 'billable', null, 15000, 1, 1900, 15000);
set local session_replication_role = origin;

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
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role, authenticated;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role, authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

-- Grants: the create and the readers are server-only, and no role runs the guards.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role,
        'public.create_invoice_from_billing_step(uuid,uuid,uuid,uuid,integer,text,jsonb,jsonb)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_invoice_with_billing_positions(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_work_invoiced_billing_positions(uuid,text,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_invoice_created_by_attempt(uuid,uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.keep_invoice_line_billing_position()', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.guard_invoice_billing_positions()', 'EXECUTE') then
      raise exception '% reaches an invoice position function', v_role;
    end if;
  end loop;
  if not has_function_privilege('service_role',
      'public.create_invoice_from_billing_step(uuid,uuid,uuid,uuid,integer,text,jsonb,jsonb)', 'EXECUTE')
    or has_function_privilege('service_role', 'app_private.guard_invoice_billing_positions()', 'EXECUTE') then
    raise exception 'only the server creates a draft from a step, and nobody runs the guard directly';
  end if;
end;
$$;

-- A line as the server sends it: the position's frozen values and the line rule's amount.
create function pg_temp.line(p_position text) returns jsonb language sql as $$
  select jsonb_build_object('name', position.name, 'description', '', 'quantity', position.quantity::text,
    'unit', position.unit, 'unitPriceCents', position.unit_price_cents, 'priceQuantity', position.price_quantity,
    'taxCategory', 'S', 'taxRateBasisPoints', position.tax_rate_basis_points, 'netCents', position.amount_cents,
    'source', jsonb_build_object('kind', 'billing_position', 'id', position.id))
  from public.billing_step_positions position
  where position.id = ('46200000-0000-4000-8000-0000000000' || p_position)::uuid;
$$;
grant execute on function pg_temp.line(text) to service_role;
-- Totals without VAT: the database stores what the server computed and checks only their sum.
create function pg_temp.totals(p_lines jsonb) returns jsonb language sql as $$
  select jsonb_build_object('lineNetCents', net, 'taxCents', 0, 'grossCents', net)
  from (select coalesce(sum((line ->> 'netCents')::bigint), 0) as net from jsonb_array_elements(p_lines) line) sum;
$$;
grant execute on function pg_temp.totals(jsonb) to service_role;
create function pg_temp.lines(variadic p_positions text[]) returns jsonb language sql as $$
  select jsonb_agg(pg_temp.line(position) order by ordinality)
  from unnest(p_positions) with ordinality as position;
$$;
grant execute on function pg_temp.lines(text[]) to service_role;
-- p_expected: the number of the step's work's steps the server read; by default as many as it holds.
create function pg_temp.from_step(p_step text, p_kind text, p_lines jsonb,
  p_key uuid default gen_random_uuid(), p_actor uuid default '46200000-0000-4000-8000-000000000002',
  p_organization uuid default '46200000-0000-4000-8000-000000000010', p_expected integer default null)
returns uuid language sql as $$
  select public.create_invoice_from_billing_step(p_actor, p_organization, p_key,
    ('46200000-0000-4000-8000-0000000000' || p_step)::uuid,
    coalesce(p_expected, (select count(*)::integer from public.billing_steps step
      join public.billing_steps named on named.id = ('46200000-0000-4000-8000-0000000000' || p_step)::uuid
      where step.job_id = named.job_id)),
    p_kind, p_lines, pg_temp.totals(p_lines));
$$;
grant execute on function pg_temp.from_step(text, text, jsonb, uuid, uuid, uuid, integer) to service_role;
-- The draft's terms with a Leistungszeitraum, and its lines; answers the new version. Without
-- p_current, as the release before this one saves; with it, as this release's editor saves.
create function pg_temp.save(p_name text, p_version integer, p_lines jsonb, p_current boolean default false)
returns integer language sql as $$
  select public.save_invoice_draft('46200000-0000-4000-8000-000000000002', '46200000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), p_version, gen_random_uuid(),
    '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-30","paymentDueDays":14,"discountDays":null,
      "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}'
      || case when p_current then '{"linesCarrySources":true}'::jsonb else '{}'::jsonb end,
    p_lines,
    pg_temp.totals(p_lines));
$$;
grant execute on function pg_temp.save(text, integer, jsonb, boolean) to service_role;
create function pg_temp.snapshot() returns jsonb language sql as $$
  select '{"organizationName":"Haustechnik Sonnenberg","profile":{"companyName":"Haustechnik Sonnenberg GmbH"},
    "files":{"logo":null,"stationery_first":null,"stationery_following":null},
    "buyer":{"name":"Hausverwaltung Lindenhof GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117",
    "city":"Berlin","countryCode":"DE"}}}'::jsonb
$$;
grant execute on function pg_temp.snapshot() to service_role;
create function pg_temp.issue(p_name text, p_version integer,
  p_actor uuid default '46200000-0000-4000-8000-000000000002') returns jsonb language sql as $$
  select public.issue_invoice(p_actor, '46200000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), p_version, gen_random_uuid(), pg_temp.snapshot(),
    public.get_invoice_settings('46200000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date)
$$;
grant execute on function pg_temp.issue(text, integer, uuid) to service_role;
-- Which invoices hold the position, by name, in name order.
create function pg_temp.holders(p_position text) returns text[] language sql as $$
  select coalesce(array_agg(ids.name order by ids.name), '{}')
  from jsonb_array_elements(public.get_work_invoiced_billing_positions('46200000-0000-4000-8000-000000000010',
    'job', '46200000-0000-4000-8000-000000000050')) held
  join ids on ids.id = (held ->> 'invoiceId')::uuid
  where held ->> 'positionId' = '46200000-0000-4000-8000-0000000000' || p_position;
$$;
grant execute on function pg_temp.holders(text) to service_role;

set local role service_role;

-- „Rechnung erstellen“ on step 1: the pipe and the seals, for the job and its customer. A repeated
-- press answers with the same draft.
insert into ids values ('r1', pg_temp.from_step('70', 'rechnung', pg_temp.lines('80', '81'),
  '46200000-0000-4000-8000-000000000101'));
do $$
declare
  v_invoice public.invoices;
  v_lines text[];
begin
  select * into v_invoice from public.invoices where id = pg_temp.id('r1');
  select array_agg(line.position || ' ' || line.name || ' ' || line.quantity || ' ' || line.unit || ' '
      || line.unit_price_cents || '/' || line.price_quantity || ' ' || line.tax_rate_basis_points || ' '
      || line.net_cents || ' ' || line.billing_position_id order by line.position)
  into v_lines from public.invoice_lines line where line.invoice_id = pg_temp.id('r1');
  if (v_invoice.kind, v_invoice.status, v_invoice.job_id, v_invoice.client_id, v_invoice.line_net_cents)
      is distinct from ('rechnung'::text, 'entwurf'::text, '46200000-0000-4000-8000-000000000050'::uuid,
        '46200000-0000-4000-8000-000000000020'::uuid, 4925::bigint)
    or v_lines is distinct from array[
      '1 Kupferrohr 15 mm 2.500 meter 1250/1 1900 3125 46200000-0000-4000-8000-000000000080',
      '2 Dichtungen 150.000 piece 1200/100 700 1800 46200000-0000-4000-8000-000000000081']
    or pg_temp.from_step('70', 'rechnung', pg_temp.lines('80', '81'), '46200000-0000-4000-8000-000000000101')
      is distinct from pg_temp.id('r1')
    or (select count(*) from public.invoices where job_id = '46200000-0000-4000-8000-000000000050') <> 1 then
    raise exception 'the draft from step 1 is % with lines %', to_jsonb(v_invoice), v_lines;
  end if;
  if (public.get_invoice_with_billing_positions('46200000-0000-4000-8000-000000000010', pg_temp.id('r1'))
      -> 'lineSources' -> 0) is distinct from jsonb_build_object('kind', 'billing_position',
        'id', '46200000-0000-4000-8000-000000000080', 'number', '1', 'name', 'Kupferrohr 15 mm', 'archived', false)
    or pg_temp.holders('80') is distinct from array['r1'] then
    raise exception 'the draft''s line must name its step and position';
  end if;
end;
$$;

-- Never twice: a draft holds its positions; a position of another step, job or organization,
-- an excluded one, a field worker, an Anzahlungsrechnung and a malformed line are refused.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('a second Rechnung of the pipe', format('select pg_temp.from_step(''70'', ''rechnung'', %L)',
    pg_temp.lines('80')), 'billing_position_invoiced'),
  ('an Abschlagsrechnung of the pipe', format('select pg_temp.from_step(''70'', ''abschlagsrechnung'', %L)',
    pg_temp.lines('80')), 'billing_position_invoiced'),
  ('the excluded pipe', format('select pg_temp.from_step(''70'', ''rechnung'', %L)', pg_temp.lines('82')),
    'billing_position_not_found'),
  ('step 2''s Montage on step 1', format('select pg_temp.from_step(''70'', ''rechnung'', %L)',
    pg_temp.lines('83')), 'billing_position_not_found'),
  ('job 51''s radiator on job 50''s step', format('select pg_temp.from_step(''70'', ''rechnung'', %L)',
    pg_temp.lines('84')), 'billing_position_not_found'),
  ('another organization''s step', format('select pg_temp.from_step(''79'', ''rechnung'', %L)',
    pg_temp.lines('89')), 'billing_step_not_found'),
  ('a step of the organization from another one', format('select pg_temp.from_step(''70'', ''rechnung'', %L,
    gen_random_uuid(), %L, %L)', pg_temp.lines('82'), '46200000-0000-4000-8000-000000000004',
    '46200000-0000-4000-8000-000000000011'), 'billing_step_not_found'),
  ('a field worker''s draft', format('select pg_temp.from_step(''71'', ''rechnung'', %L, gen_random_uuid(), %L)',
    pg_temp.lines('83'), '46200000-0000-4000-8000-000000000003'), 'not_authorized'),
  ('an Anzahlungsrechnung from a step', format('select pg_temp.from_step(''71'', ''anzahlungsrechnung'', %L)',
    pg_temp.lines('83')), 'invalid_input'),
  ('one position twice', format('select pg_temp.from_step(''71'', ''rechnung'', %L)', pg_temp.lines('83', '83')),
    'invalid_input'),
  ('a line without its position', format('select pg_temp.from_step(''71'', ''rechnung'', %L)',
    pg_temp.lines('83') #- '{0,source}'), 'invalid_input')
) as cases(label, statement, refusal);

-- A line removed from the draft frees its position: the seals go onto a second Rechnung.
select pg_temp.save('r1', 1, pg_temp.lines('80'));
insert into ids values ('r2', pg_temp.from_step('70', 'rechnung', pg_temp.lines('81')));
do $$
begin
  if pg_temp.holders('80') is distinct from array['r1'] or pg_temp.holders('81') is distinct from array['r2'] then
    raise exception 'the seals must move from r1 to r2, they are on %', pg_temp.holders('81');
  end if;
end;
$$;

-- A save keeps or drops only the draft's own positions, each once. A line without a source, saved
-- unchanged at its place, as the release before this one saves it, keeps its position.
select pg_temp.expect_refusal(label, format('select pg_temp.save(''r2'', 1, %L)', lines), 'billing_position_not_found')
from (values
  ('a position the draft never held', pg_temp.lines('81', '80')),
  ('the draft''s position twice', pg_temp.lines('81', '81'))
) as cases(label, lines);
select pg_temp.save('r2', 1, pg_temp.lines('81') #- '{0,source}');
do $$
begin
  if pg_temp.holders('81') is distinct from array['r2'] then
    raise exception 'an unchanged line saved without its source must keep its position, holders %',
      pg_temp.holders('81');
  end if;
end;
$$;

-- The release before this one deletes the radiator from a draft of job 51 and saves the thermostat
-- heads without their source, one place up: they keep their position, the radiator's is freed.
insert into ids values ('r3', pg_temp.from_step('72', 'rechnung', pg_temp.lines('84', '87')));
select pg_temp.save('r3', 1, pg_temp.lines('87') #- '{0,source}');
do $$
begin
  if (select array_agg(billing_position_id) from public.invoice_lines where invoice_id = pg_temp.id('r3'))
    is distinct from array['46200000-0000-4000-8000-000000000087'::uuid] then
    raise exception 'a line moved up and saved without its source must keep its position';
  end if;
end;
$$;

-- This release's editor names every position it keeps: its free line with the heads' values, saved
-- after it removed the heads' line, takes no position, and the heads are free again.
select pg_temp.save('r3', 2, pg_temp.lines('87') || (pg_temp.lines('87') #- '{0,source}'));
select pg_temp.save('r3', 3, pg_temp.lines('87') #- '{0,source}', true);
do $$
begin
  if exists (select 1 from public.invoice_lines where invoice_id = pg_temp.id('r3')
      and billing_position_id is not null)
    or (select count(*) from public.invoice_lines where invoice_id = pg_temp.id('r3')) <> 1 then
    raise exception 'a free line of this release''s editor must not inherit a removed line''s position';
  end if;
end;
$$;

-- Every line keeps only a billable position of its invoice's work, on a plain Rechnung, an Abschlags-
-- or a Schlussrechnung, also when written directly.
insert into ids
select name, public.create_invoice('46200000-0000-4000-8000-000000000002', '46200000-0000-4000-8000-000000000010',
  gen_random_uuid(), '46200000-0000-4000-8000-000000000020', 'job', work_id, kind)
from (values
  ('other_job', '46200000-0000-4000-8000-000000000051'::uuid, 'rechnung'),
  ('anzahlung', '46200000-0000-4000-8000-000000000050'::uuid, 'anzahlungsrechnung'),
  ('d', '46200000-0000-4000-8000-000000000050'::uuid, 'rechnung')
) as cases(name, work_id, kind);
create function pg_temp.insert_line(p_name text, p_position text) returns void language sql as $$
  insert into public.invoice_lines (organization_id, invoice_id, position, name, description, quantity, unit,
    unit_price_cents, price_quantity, tax_category, tax_rate_basis_points, net_cents, billing_position_id)
  values ('46200000-0000-4000-8000-000000000010', pg_temp.id(p_name), 1, 'Kupferrohr 15 mm', '', 2.5, 'meter',
    1250, 1, 'S', 1900, 3125, ('46200000-0000-4000-8000-0000000000' || p_position)::uuid);
$$;
grant execute on function pg_temp.insert_line(text, text) to service_role;
select pg_temp.expect_refusal(label, format('select pg_temp.insert_line(%L, %L)', name, position),
  'billing_position_not_found')
from (values
  ('job 50''s pipe on job 51''s draft', 'other_job', '80'),
  ('the pipe on an Anzahlungsrechnung', 'anzahlung', '80'),
  ('the excluded pipe', 'd', '82'),
  ('another organization''s position', 'd', '89')
) as cases(label, name, position);

-- A draft that names the pipe by a direct write: r1's issue bills it, d's is refused.
select pg_temp.save('d', 1, pg_temp.lines('80') #- '{0,source}');
delete from public.invoice_lines where invoice_id = pg_temp.id('d');
select pg_temp.insert_line('d', '80');
select pg_temp.issue('r1', 2);
select pg_temp.expect_refusal('the pipe issued twice as a Rechnung', 'select pg_temp.issue(''d'', 2)',
  'billing_position_invoiced');

-- „Korrigieren“ on r1: the correction keeps the pipe, the Stornorechnung names none, and the cancelled
-- invoice frees it, so d issues; the correction is then refused at its issue.
do $$
declare
  v_answer jsonb := public.cancel_invoice('46200000-0000-4000-8000-000000000002',
    '46200000-0000-4000-8000-000000000010', pg_temp.id('r1'), gen_random_uuid(), 'Falsche Menge', true,
    public.get_invoice_settings('46200000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date);
begin
  insert into ids values ('storno', (v_answer ->> 'stornoId')::uuid),
    ('correction', (v_answer ->> 'correctionId')::uuid);
  if (select array_agg(billing_position_id) from public.invoice_lines where invoice_id = pg_temp.id('correction'))
      is distinct from array['46200000-0000-4000-8000-000000000080'::uuid]
    or exists (select 1 from public.invoice_lines
      where invoice_id = pg_temp.id('storno') and billing_position_id is not null)
    or pg_temp.holders('80') is distinct from array['correction', 'd'] then
    raise exception 'the correction must keep the pipe and the cancelled invoice free it, holders %',
      pg_temp.holders('80');
  end if;
end;
$$;
select pg_temp.issue('d', 2);
select pg_temp.expect_refusal('the correction of a position billed since', 'select pg_temp.issue(''correction'', 1)',
  'billing_position_invoiced');

-- Abschlagsrechnungen bill the Montage, and the Spülung for another Rechnungsempfänger. A
-- Schlussrechnung takes the Montage, which it deducts, never the Spülung, whose instalment it does not
-- deduct, nor the pipe, which a plain Rechnung bills; once it holds a position, no Rechnung takes it.
insert into ids values ('abschlag', pg_temp.from_step('71', 'abschlagsrechnung', pg_temp.lines('83'))),
  ('abschlag_other', pg_temp.from_step('71', 'abschlagsrechnung', pg_temp.lines('86')));
update public.invoices set recipient_client_id = '46200000-0000-4000-8000-000000000022'
where id = pg_temp.id('abschlag_other');
select pg_temp.save('abschlag', 1, pg_temp.lines('83'));
select pg_temp.save('abschlag_other', 1, pg_temp.lines('86'));
-- One statement per issue, so each reads the number the one before left.
select pg_temp.issue('abschlag', 2);
select pg_temp.issue('abschlag_other', 2);
select pg_temp.expect_refusal(label, format('select pg_temp.from_step(''71'', %L, %L)', kind, lines),
  'billing_position_invoiced')
from (values
  ('the Montage on a Rechnung after its Abschlag', 'rechnung', pg_temp.lines('83')),
  ('a Schlussrechnung of another buyer''s Abschlag', 'schlussrechnung', pg_temp.lines('83', '85', '86')),
  ('a Schlussrechnung of a plain Rechnung''s pipe', 'schlussrechnung', pg_temp.lines('80', '83', '85'))
) as cases(label, kind, lines);

-- The server reads job 50's two steps. Before its Schlussrechnung is created, a correction of step 2 that
-- hands back the Spülung is frozen as step 3: the Schlussrechnung read before that hand-back is refused. A
-- Rechnung also checks corrections under the billing-step lock, without requiring the step count.
reset role;
set local session_replication_role = replica;
insert into public.billing_steps (id, organization_id, job_id, number, corrects_step_id, attempt_key, created_by)
values ('46200000-0000-4000-8000-000000000073', '46200000-0000-4000-8000-000000000010',
  '46200000-0000-4000-8000-000000000050', 3, '46200000-0000-4000-8000-000000000071', gen_random_uuid(),
  '46200000-0000-4000-8000-000000000002');
insert into public.billing_step_positions (id, organization_id, step_id, position, source_kind, order_line_id,
  name, unit, unit_label, quantity, decision, exclusion_reason, unit_price_cents, price_quantity,
  tax_rate_basis_points, amount_cents) values
('46200000-0000-4000-8000-000000000088', '46200000-0000-4000-8000-000000000010',
 '46200000-0000-4000-8000-000000000073', 1, 'auftragsumfang',
 (select order_line_id from public.billing_step_positions where id = '46200000-0000-4000-8000-000000000086'), 'Spülung', 'flat_rate',
 'psch', -1.000, 'billable', null, 15000, 1, 1900, -15000);
set local session_replication_role = origin;
set local role service_role;
select pg_temp.expect_refusal('a Schlussrechnung of the two steps read before step 3',
  format('select pg_temp.from_step(''71'', ''schlussrechnung'', %L, %L, p_expected => 2)', pg_temp.lines('83', '85'),
    '46200000-0000-4000-8000-000000000102'), 'billing_changed');
select pg_temp.expect_refusal('a Schlussrechnung that counts more steps than the work holds',
  format('select pg_temp.from_step(''71'', ''schlussrechnung'', %L, p_expected => 4)', pg_temp.lines('83', '85')),
  'billing_changed');
select pg_temp.expect_refusal('a Schlussrechnung that counts no step', format('select pg_temp.from_step(''71'',
  ''schlussrechnung'', %L, p_expected => 0)', pg_temp.lines('83', '85')), 'invalid_input');
-- The step only names the work: each of the three, the correction too, creates the same Schlussrechnung
-- and refuses the same position. Each draft is undone.
do $$
declare
  v_step text;
  v_id uuid;
  v_draft jsonb;
  v_first jsonb;
begin
  foreach v_step in array array['70', '71', '73'] loop
    begin
      v_id := pg_temp.from_step(v_step, 'schlussrechnung', pg_temp.lines('83', '85'), p_expected => 3);
      select jsonb_build_object(
        'invoice', to_jsonb(invoice) - array['id', 'created_at', 'updated_at'],
        'lines', (select jsonb_agg(to_jsonb(line) - array['id', 'invoice_id', 'created_at', 'updated_at']
          order by line.position) from public.invoice_lines line where line.invoice_id = v_id))
      into v_draft from public.invoices invoice where invoice.id = v_id;
      raise exception 'undo';
    exception when raise_exception then
      if sqlerrm <> 'undo' then raise; end if;
    end;
    v_first := coalesce(v_first, v_draft);
    if v_draft is distinct from v_first or jsonb_array_length(v_draft -> 'lines') is distinct from 2 then
      raise exception 'step % must create the first step''s Schlussrechnung, got %', v_step, v_draft;
    end if;
  end loop;
end;
$$;
select pg_temp.expect_refusal('a Schlussrechnung of a billed pipe through step ' || step,
  format('select pg_temp.from_step(%L, ''schlussrechnung'', %L, p_expected => 3)', step,
    pg_temp.lines('80', '83', '85')), 'billing_position_invoiced')
from unnest(array['70', '71', '73']) as step;
insert into ids values ('one_step', pg_temp.from_step('72', 'rechnung', pg_temp.lines('84'), p_expected => 3));
-- The refused press, repeated with the same key after the steps are read again, creates the draft.
insert into ids values ('schluss', pg_temp.from_step('71', 'schlussrechnung', pg_temp.lines('83', '85'),
  '46200000-0000-4000-8000-000000000102', p_expected => 3));
select pg_temp.expect_refusal(label, format('select pg_temp.from_step(''71'', %L, %L)', kind, lines),
  'billing_position_invoiced')
from (values
  ('a Rechnung of the Schlussrechnung''s Inbetriebnahme', 'rechnung', pg_temp.lines('85')),
  ('a second Schlussrechnung of the Montage', 'schlussrechnung', pg_temp.lines('83'))
) as cases(label, kind, lines);
do $$
begin
  if pg_temp.holders('83') is distinct from array['abschlag', 'schluss']
    or pg_temp.holders('85') is distinct from array['schluss']
    or pg_temp.holders('88') is distinct from array[]::text[]
    or (select kind from public.invoices where id = pg_temp.id('schluss')) is distinct from 'schlussrechnung' then
    raise exception 'the Schlussrechnung must take the deducted Montage and the Inbetriebnahme, never the hand-back, holders %',
      pg_temp.holders('83');
  end if;
  -- A retried press finds the draft it created, only as its own actor.
  if public.get_invoice_created_by_attempt('46200000-0000-4000-8000-000000000010',
      '46200000-0000-4000-8000-000000000002', '46200000-0000-4000-8000-000000000102')
      is distinct from pg_temp.id('schluss')
    or public.get_invoice_created_by_attempt('46200000-0000-4000-8000-000000000010',
      '46200000-0000-4000-8000-000000000001', '46200000-0000-4000-8000-000000000102') is not null then
    raise exception 'a retried press must find its own draft and no other actor''s';
  end if;
end;
$$;

-- A draft of job 51 waits for the Admin's release once Büro submitted it, and no longer once the
-- Admin issued it, which keeps its submitted_at.
create function pg_temp.expect_waiting(p_label text, p_status text, p_submitted boolean) returns void
language plpgsql as $$
declare
  v_held jsonb;
begin
  select held into v_held
  from jsonb_array_elements(public.get_work_invoiced_billing_positions('46200000-0000-4000-8000-000000000010',
    'job', '46200000-0000-4000-8000-000000000051')) held
  where held ->> 'invoiceId' = pg_temp.id('one_step')::text;
  if (v_held ->> 'status', v_held -> 'submitted') is distinct from (p_status, to_jsonb(p_submitted)) then
    raise exception '% must answer status % and submitted %, got %', p_label, p_status, p_submitted, v_held;
  end if;
end;
$$;
grant execute on function pg_temp.expect_waiting(text, text, boolean) to service_role;
select public.set_invoice_release_required('46200000-0000-4000-8000-000000000001',
  '46200000-0000-4000-8000-000000000010', true);
select pg_temp.save('one_step', 1, pg_temp.lines('84'));
select pg_temp.expect_waiting('a draft', 'entwurf', false);
select public.submit_invoice('46200000-0000-4000-8000-000000000002', '46200000-0000-4000-8000-000000000010',
  pg_temp.id('one_step'), 2, gen_random_uuid());
select pg_temp.expect_waiting('a submitted draft', 'entwurf', true);
select pg_temp.issue('one_step', 3, '46200000-0000-4000-8000-000000000001');
do $$
begin
  if (select submitted_at from public.invoices where id = pg_temp.id('one_step')) is null then
    raise exception 'the issued invoice must keep when it was submitted, or the next check proves nothing';
  end if;
end;
$$;
select pg_temp.expect_waiting('a released invoice', 'ausgestellt', false);

-- A fresh original on job 51, returned in two parts. Different people on one job are distinct
-- private sources; the reader must return only correction ids, original ids and quantities.
reset role;
set local session_replication_role = replica;
insert into public.billing_steps (id, organization_id, job_id, number, corrects_step_id, attempt_key, created_by)
select ('46200000-0000-4000-8000-0000000000' || suffix)::uuid,
  '46200000-0000-4000-8000-000000000010', '46200000-0000-4000-8000-000000000051', number,
  case when number > 2 then '46200000-0000-4000-8000-000000000074'::uuid end,
  gen_random_uuid(), '46200000-0000-4000-8000-000000000002'
from (values ('74', 2), ('75', 3), ('76', 4)) seed(suffix, number);
insert into public.billing_step_positions (id, organization_id, step_id, position, source_kind,
  time_job_id, time_user_id, name, unit, unit_label, quantity, decision, unit_price_cents,
  price_quantity, tax_rate_basis_points, amount_cents)
select ('46200000-0000-4000-8000-0000000000' || suffix)::uuid,
  '46200000-0000-4000-8000-000000000010',
  ('46200000-0000-4000-8000-0000000000' || step)::uuid, position, 'time',
  '46200000-0000-4000-8000-000000000051',
  ('46200000-0000-4000-8000-00000000000' || person)::uuid,
  'Arbeitszeit', 'hour', 'Std', quantity, 'billable', 1000, 1, 1900, amount
from (values
  ('91', '74', 1, '1', 2.500, 2500),
  ('92', '74', 2, '2', 2.500, 2500),
  ('93', '75', 1, '1', -0.500, -500),
  ('94', '76', 1, '1', -0.375, -375),
  ('95', '75', 2, '2', -2.500, -2500)
) seed(suffix, step, position, person, quantity, amount);
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_links jsonb;
begin
  v_links := public.get_work_billing_position_corrections('46200000-0000-4000-8000-000000000010',
    'job', '46200000-0000-4000-8000-000000000051');
  if v_links is distinct from '[
    {"positionId":"46200000-0000-4000-8000-000000000093","correctsPositionId":"46200000-0000-4000-8000-000000000091","quantity":"-0.500"},
    {"positionId":"46200000-0000-4000-8000-000000000095","correctsPositionId":"46200000-0000-4000-8000-000000000092","quantity":"-2.500"},
    {"positionId":"46200000-0000-4000-8000-000000000094","correctsPositionId":"46200000-0000-4000-8000-000000000091","quantity":"-0.375"}
  ]'::jsonb then
    raise exception 'corrections must match the private source, with no person or cost in the answer: %', v_links;
  end if;
  if public.get_work_billing_position_corrections('46200000-0000-4000-8000-000000000011',
      'job', '46200000-0000-4000-8000-000000000051') is distinct from '[]'::jsonb
    or public.get_work_billing_position_corrections('46200000-0000-4000-8000-000000000010',
      'job', '46200000-0000-4000-8000-000000000059') is distinct from '[]'::jsonb then
    raise exception 'a foreign organization must read no correction';
  end if;
end;
$$;
select pg_temp.expect_refusal('an original quantity before either correction',
  format('select pg_temp.from_step(''74'', ''rechnung'', %L)', pg_temp.lines('91')), 'billing_changed');
select pg_temp.expect_refusal('a fully returned original',
  format('select pg_temp.from_step(''74'', ''rechnung'', %L)', pg_temp.lines('92')), 'billing_changed');
select pg_temp.expect_refusal('a correction drafted as a standalone credit',
  format('select pg_temp.from_step(''75'', ''rechnung'', %L)', pg_temp.lines('93')), 'billing_position_not_found');
select pg_temp.expect_refusal('a Schlussrechnung billing more than the net quantity',
  format('select pg_temp.from_step(''74'', ''schlussrechnung'', %L)', pg_temp.lines('91')), 'billing_changed');
insert into ids values ('net_of_corrections', pg_temp.from_step('74', 'rechnung',
  jsonb_build_array(pg_temp.line('91') || '{"quantity":"1.625","netCents":1625}'::jsonb)));
do $$
begin
  if (select quantity from public.invoice_lines where invoice_id = pg_temp.id('net_of_corrections')) is distinct from 1.625 then
    raise exception 'a draft must bill only the net quantity';
  end if;
end;
$$;

-- An Abschlagsrechnung drafted and issued after the Schlussrechnung that holds the same position: the
-- Schlussrechnung is never issued at the amount from before it, and then deducts it, so both together bill
-- the work once. Job 52's Schlussrechnung is a draft meanwhile; job 53's waits for the Admin's release.
reset role;
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by)
select ('46200000-0000-4000-8000-0000000000' || job)::uuid, '46200000-0000-4000-8000-000000000010',
  'Bad Hofweg ' || job, 'W-' || job, '46200000-0000-4000-8000-000000000020', 'nicht_bearbeitet',
  '46200000-0000-4000-8000-000000000002'
from unnest(array['52', '53']) as job;
set local session_replication_role = replica;
insert into public.billing_steps (id, organization_id, job_id, number, attempt_key, created_by)
select ('46200000-0000-4000-8000-0000000000' || step)::uuid, '46200000-0000-4000-8000-000000000010',
  ('46200000-0000-4000-8000-0000000000' || job)::uuid, number, gen_random_uuid(),
  '46200000-0000-4000-8000-000000000002'
from (values ('60', '52', 1), ('61', '52', 2), ('64', '52', 3), ('62', '53', 1), ('63', '53', 2))
  seed(step, job, number);
insert into public.billing_step_positions (id, organization_id, step_id, position, source_kind, order_line_id,
  name, unit, unit_label, quantity, decision, unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents)
select ('46200000-0000-4000-8000-0000000000' || suffix)::uuid, '46200000-0000-4000-8000-000000000010',
  ('46200000-0000-4000-8000-0000000000' || step)::uuid, 1, 'auftragsumfang', gen_random_uuid(), name, 'flat_rate',
  'psch', 1.000, 'billable', amount, 1, 1900, amount
from (values
  ('30', '60', 'Rohbau', 100000), ('31', '61', 'Fertigmontage', 50000), ('34', '64', 'Nacharbeit', 20000),
  ('32', '62', 'Rohbau', 100000), ('33', '63', 'Fertigmontage', 50000)
) seed(suffix, step, name, amount);
set local session_replication_role = origin;
set local role service_role;

-- The totals of p_net at 19 %.
create function pg_temp.taxed(p_net bigint) returns jsonb language sql as $$
  select jsonb_build_object('lineNetCents', p_net, 'taxCents', p_net * 19 / 100, 'grossCents', p_net * 119 / 100);
$$;
-- A draft of p_net from the step, saved with its Leistungszeitraum; submitted by Büro when p_submit.
create function pg_temp.ready(p_name text, p_step text, p_kind text, p_lines jsonb, p_net bigint, p_submit boolean)
returns void language plpgsql as $$
declare
  v_org constant uuid := '46200000-0000-4000-8000-000000000010';
  v_buero constant uuid := '46200000-0000-4000-8000-000000000002';
begin
  insert into ids values (p_name, pg_temp.from_step(p_step, p_kind, p_lines));
  perform public.save_invoice_draft(v_buero, v_org, pg_temp.id(p_name), 1, gen_random_uuid(),
    '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-30","paymentDueDays":14,"discountDays":null,
      "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
    p_lines, pg_temp.taxed(p_net));
  if p_submit then
    perform public.submit_invoice(v_buero, v_org, pg_temp.id(p_name), 2, gen_random_uuid());
  end if;
end;
$$;
-- „Ausstellen“ or „Freigeben“ on a Schlussrechnung, with the deductions and totals the server computed.
create function pg_temp.issue_final(p_name text, p_version integer, p_actor uuid, p_deductions jsonb, p_net bigint)
returns jsonb language sql as $$
  select public.issue_final_invoice_with_work_skonto(p_actor, '46200000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), p_version, gen_random_uuid(), pg_temp.snapshot(),
    public.get_invoice_settings('46200000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date, p_deductions, pg_temp.taxed(p_net), '[]', false, '[]')
$$;
create function pg_temp.instalment_beside_final(p_first text, p_second text, p_rough text, p_finish text,
  p_submit boolean)
returns void language plpgsql as $$
declare
  v_org constant uuid := '46200000-0000-4000-8000-000000000010';
  v_admin constant uuid := '46200000-0000-4000-8000-000000000001';
  v_case constant text := case when p_submit then 'submitted' else 'draft' end;
  v_final constant text := v_case || '_final';
  v_instalment constant text := v_case || '_instalment';
  v_late constant text := v_case || '_late';
  v_version constant integer := case when p_submit then 3 else 2 end;
  v_actor constant uuid := case when p_submit then v_admin else '46200000-0000-4000-8000-000000000002' end;
  v_answer jsonb;
  v_billed jsonb;
begin
  perform public.set_invoice_release_required(v_admin, v_org, p_submit);
  perform pg_temp.ready(v_final, p_first, 'schlussrechnung', pg_temp.lines(p_rough, p_finish), 150000, p_submit);
  -- Another draft holds the position already, and the Abschlagsrechnung still takes it and is issued.
  perform pg_temp.ready(v_instalment, p_first, 'abschlagsrechnung', pg_temp.lines(p_rough), 100000, p_submit);
  perform pg_temp.issue(v_instalment, v_version, v_actor);

  -- What was read before the Abschlagsrechnung: no deduction, the whole work's amount.
  perform pg_temp.expect_refusal('the ' || v_case || ' Schlussrechnung at its amount from before the Abschlagsrechnung',
    format('select pg_temp.issue_final(%L, %s, %L, ''[]'', 150000)', v_final, v_version, v_actor),
    'invoice_deductions_moved');

  -- The unchanged draft reads the Abschlagsrechnung as deductible now.
  v_answer := public.get_invoice_with_billing_positions(v_org, pg_temp.id(v_final));
  if (v_answer ->> 'version')::integer is distinct from v_version
    or (select jsonb_agg(jsonb_build_array(entry ->> 'invoiceId', entry -> 'rates'))
        from jsonb_array_elements(v_answer -> 'deductible') entry)
      is distinct from jsonb_build_array(jsonb_build_array(pg_temp.id(v_instalment),
        '[{"netCents":100000,"taxRateBasisPoints":1900}]'::jsonb)) then
    raise exception 'the % Schlussrechnung must read the later Abschlagsrechnung as deductible, got %', v_case,
      v_answer -> 'deductible';
  end if;

  perform pg_temp.issue_final(v_final, v_version, v_actor, jsonb_build_array(jsonb_build_object(
    'invoiceId', pg_temp.id(v_instalment), 'taxCategory', 'S', 'taxRateBasisPoints', 1900,
    'netCents', 100000, 'taxCents', 19000)), 50000);
  select jsonb_object_agg(invoice.kind, invoice.gross_cents) into v_billed
  from public.invoices invoice
  where invoice.organization_id = v_org and invoice.status = 'ausgestellt'
    and invoice.id in (pg_temp.id(v_final), pg_temp.id(v_instalment));
  if v_billed is distinct from '{"abschlagsrechnung":119000,"schlussrechnung":59500}'::jsonb then
    raise exception 'the % Schlussrechnung and the later Abschlagsrechnung must bill the work once, 178500 cents, got %',
      v_case, v_billed;
  end if;

  -- Once the Schlussrechnung is issued, its position still takes an Abschlags draft, which is never issued.
  perform pg_temp.ready(v_late, p_second, 'abschlagsrechnung', pg_temp.lines(p_finish), 50000, false);
  perform pg_temp.expect_refusal('an Abschlagsrechnung issued after the ' || v_case || ' Schlussrechnung was',
    format('select pg_temp.issue(%L, 2, %L)', v_late, v_actor), 'invoice_final_issued');
end;
$$;
select pg_temp.instalment_beside_final('60', '61', '30', '31', false);
select pg_temp.instalment_beside_final('62', '63', '32', '33', true);
-- Work the issued Schlussrechnung does not hold still goes out on a plain Rechnung.
select pg_temp.ready('after_final', '64', 'rechnung', pg_temp.lines('34'), 20000, false);
select pg_temp.issue('after_final', 2, '46200000-0000-4000-8000-000000000001');
-- The deferred checks of the frozen deductions run at commit, which this file never reaches.
reset role;
set constraints invoice_deduction_issued immediate;

-- Client roles, an employee included, cannot call the correction reader at all.
set local role authenticated;
select pg_temp.expect_refusal('an employee correction read',
  'select public.get_work_billing_position_corrections(''46200000-0000-4000-8000-000000000010'',
    ''job'', ''46200000-0000-4000-8000-000000000051'')', '42501');
reset role;
do $$
begin
  if has_function_privilege('anon', 'public.get_work_billing_position_corrections(uuid,text,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.get_work_billing_position_corrections(uuid,text,uuid)', 'EXECUTE') then
    raise exception 'only service_role reads billing correction links';
  end if;
end;
$$;
rollback;
