-- A Schlussrechnung created while a billing step is being saved never misses
-- that step (werk-flow/werkflow-planning#462, S12). The server read the job's
-- one step; the second step holds its transaction open; the Schlussrechnung
-- waits for E2a's billing-step lock and, once the step commits, is refused
-- with billing_changed instead of drafting without it
-- (migration 20271003100000_draft_an_invoice_from_a_billing_step.sql).
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('step_invoice_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('step_invoice_race_step', 'dbname=postgres user=postgres');
select dblink_connect('step_invoice_race_invoice', 'dbname=postgres user=postgres');

create temporary table step_invoice_race_cleanup (statement text) on commit drop;
insert into step_invoice_race_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', '46210000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = '46210000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ('delete from auth.users where id in (''46210000-0000-4000-8000-000000000001'', ''46210000-0000-4000-8000-000000000002'')');
select dblink_exec('step_invoice_race_setup', statement) from step_invoice_race_cleanup;

-- Job 50 from an accepted offer of one Montagepauschale, and its step 1 of half of it.
select dblink_exec('step_invoice_race_setup', $setup$
do $$
declare
  v_offer uuid;
  v_document uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('46210000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'step-invoice-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('46210000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'step-invoice-race-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('46210000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Schlussrechnungsrennen',
   '46210000-0000-4000-8000-000000000001', 'STEPINVR');
  insert into public.organization_members (organization_id, user_id, role) values
  ('46210000-0000-4000-8000-000000000010', '46210000-0000-4000-8000-000000000002', 'buero')
  on conflict do nothing;
  insert into public.clients (id, organization_id, name, client_type, address) values
  ('46210000-0000-4000-8000-000000000020', '46210000-0000-4000-8000-000000000010', 'WEG Lindenstraße 5',
   'gewerblich', 'Lindenstraße 5, 10117 Berlin');
  insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by)
  values ('46210000-0000-4000-8000-000000000050', '46210000-0000-4000-8000-000000000010', 'Heizung 1. OG',
    'S-RACE-50', '46210000-0000-4000-8000-000000000020', 'nicht_bearbeitet',
    '46210000-0000-4000-8000-000000000001');
  v_offer := public.create_offer('46210000-0000-4000-8000-000000000002', '46210000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Lindenstraße', '46210000-0000-4000-8000-000000000020', null, null,
    'job', '46210000-0000-4000-8000-000000000050');
  perform public.save_offer_content('46210000-0000-4000-8000-000000000002', '46210000-0000-4000-8000-000000000010',
    v_offer, 1, gen_random_uuid(), jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000,
      'positions', jsonb_build_array(jsonb_build_object('kind', 'free', 'name', 'Montagepauschale',
        'description', '', 'quantity', '1', 'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000,
        'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 80000,
        'positionType', jsonb_build_object('kind', 'normal'))))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
  perform public.send_offer('46210000-0000-4000-8000-000000000002', '46210000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date, 'WEG Lindenstraße 5',
    null, '{"site": null, "positionTypes": true}', v_document,
    '46210000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('46210000-0000-4000-8000-000000000002', '46210000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'email',
    '', '{}', '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
  perform public.convert_offer_to_work('46210000-0000-4000-8000-000000000002',
    '46210000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
end $$
$setup$);

-- Half of the Montagepauschale as a billable step of job 50, while the job holds p_expected steps.
create function pg_temp.step(p_expected integer, p_key text) returns text language sql as $$
  select format('select public.save_billing_step(''46210000-0000-4000-8000-000000000002'',
    ''46210000-0000-4000-8000-000000000010'', ''job'', ''46210000-0000-4000-8000-000000000050'', %s, %L, null,
    %L)::text', p_expected, p_key, jsonb_build_array(jsonb_build_object('sourceKind', 'auftragsumfang',
      'sourceId', line_id, 'quantity', '0.5', 'decision', 'billable', 'unitPriceCents', 80000,
      'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 40000)))
  from dblink('step_invoice_race_setup', $read$
    select line.id from public.order_lines line
    join public.orders work_order on work_order.id = line.order_id
    where work_order.job_id = '46210000-0000-4000-8000-000000000050'
  $read$) as line(line_id uuid);
$$;
select * from dblink('step_invoice_race_setup', pg_temp.step(0, '46210000-0000-4000-8000-000000000201'))
  as step(answer text);

-- The Schlussrechnung the server drafts from the one step it read: step 1's position as its line.
create temporary table step_invoice_race_read on commit drop as
select * from dblink('step_invoice_race_setup', $read$
  select step.id, jsonb_build_array(jsonb_build_object('name', position.name, 'description', '',
      'quantity', position.quantity::text, 'unit', position.unit, 'unitPriceCents', position.unit_price_cents,
      'priceQuantity', position.price_quantity, 'taxCategory', 'S',
      'taxRateBasisPoints', position.tax_rate_basis_points, 'netCents', position.amount_cents,
      'source', jsonb_build_object('kind', 'billing_position', 'id', position.id)))
  from public.billing_steps step
  join public.billing_step_positions position on position.step_id = step.id
  where step.job_id = '46210000-0000-4000-8000-000000000050'
$read$) as read(step_id uuid, lines jsonb);
create temporary table step_invoice_race_pids on commit drop as
select invoice.pid as invoice_pid, step.pid as step_pid
from dblink('step_invoice_race_invoice', 'select pg_backend_pid()') as invoice(pid integer),
  dblink('step_invoice_race_step', 'select pg_backend_pid()') as step(pid integer);
select dblink_exec('step_invoice_race_invoice', 'set role service_role');

-- Step 2 holds its transaction open; the Schlussrechnung of the one step read waits for it.
select dblink_exec('step_invoice_race_step', 'begin');
select dblink_exec('step_invoice_race_step', 'set local role service_role');
select * from dblink('step_invoice_race_step', pg_temp.step(1, '46210000-0000-4000-8000-000000000202'))
  as step(answer text);
select dblink_send_query('step_invoice_race_invoice', format(
  'select public.create_invoice_from_billing_step(''46210000-0000-4000-8000-000000000002'',
    ''46210000-0000-4000-8000-000000000010'', ''46210000-0000-4000-8000-000000000301'', %L, 1,
    ''schlussrechnung'', %L, ''{"lineNetCents": 40000, "taxCents": 0, "grossCents": 40000}'')::text',
  (select step_id from step_invoice_race_read), (select lines from step_invoice_race_read)));

-- It waits for the step's session, not for anything else; the runner owns the time limit.
do $$
declare
  v_invoice integer := (select invoice_pid from step_invoice_race_pids);
  v_step integer := (select step_pid from step_invoice_race_pids);
begin
  while not (v_step = any(pg_blocking_pids(v_invoice))) loop
    if dblink_is_busy('step_invoice_race_invoice') = 0 then
      raise exception 'the Schlussrechnung ended before the step being saved committed';
    end if;
  end loop;
end $$;

select dblink_exec('step_invoice_race_step', 'commit');

do $$
declare
  v_drafts bigint;
begin
  perform * from dblink_get_result('step_invoice_race_invoice', false) as result(answer text);
  if dblink_error_message('step_invoice_race_invoice') !~ 'billing_changed' then
    raise exception 'the Schlussrechnung ended with % instead of billing_changed',
      dblink_error_message('step_invoice_race_invoice');
  end if;
  perform * from dblink_get_result('step_invoice_race_invoice', false) as result(answer text);
  select drafts into v_drafts from dblink('step_invoice_race_setup', $read$
    select count(*) from public.invoices where organization_id = '46210000-0000-4000-8000-000000000010'
  $read$) as counted(drafts bigint);
  if v_drafts is distinct from 0 then
    raise exception 'the refused Schlussrechnung left % drafts', v_drafts;
  end if;
end $$;

-- A Rechnung and an Abschlagsrechnung also wait for a correction being saved. Neither
-- may create a draft with the original 0.5 after the hand-back commits.
do $$
declare
  v_kind text;
  v_expected integer := 2;
  v_invoice integer := (select invoice_pid from step_invoice_race_pids);
  v_step integer := (select step_pid from step_invoice_race_pids);
  v_positions jsonb;
begin
  select positions into v_positions from dblink('step_invoice_race_setup', $read$
    select jsonb_build_array(jsonb_build_object('sourceKind', 'auftragsumfang',
      'sourceId', order_line_id, 'quantity', '-0.125', 'decision', 'billable',
      'unitPriceCents', unit_price_cents, 'priceQuantity', price_quantity,
      'taxRateBasisPoints', tax_rate_basis_points, 'amountCents', -10000))
    from public.billing_step_positions where step_id = (
      select id from public.billing_steps where job_id = '46210000-0000-4000-8000-000000000050' and number = 1)
  $read$) as row(positions jsonb);
  foreach v_kind in array array['rechnung', 'abschlagsrechnung'] loop
    perform dblink_exec('step_invoice_race_step', 'begin');
    perform dblink_exec('step_invoice_race_step', 'set local role service_role');
    perform * from dblink('step_invoice_race_step', format(
      'select public.save_billing_step(''46210000-0000-4000-8000-000000000002'',
        ''46210000-0000-4000-8000-000000000010'', ''job'', ''46210000-0000-4000-8000-000000000050'',
        %s, %L, %L, %L)::text', v_expected, gen_random_uuid(),
        (select step_id from step_invoice_race_read), v_positions)) as result(answer text);
    perform dblink_send_query('step_invoice_race_invoice', format(
      'select public.create_invoice_from_billing_step(''46210000-0000-4000-8000-000000000002'',
        ''46210000-0000-4000-8000-000000000010'', %L, %L, %s, %L, %L,
        ''{"lineNetCents":40000,"taxCents":0,"grossCents":40000}'')::text',
      gen_random_uuid(), (select step_id from step_invoice_race_read), v_expected,
      v_kind, (select lines from step_invoice_race_read)));
    while not (v_step = any(pg_blocking_pids(v_invoice))) loop
      if dblink_is_busy('step_invoice_race_invoice') = 0 then
        raise exception '% ended before the correction committed', v_kind;
      end if;
    end loop;
    perform dblink_exec('step_invoice_race_step', 'commit');
    perform * from dblink_get_result('step_invoice_race_invoice', false) as result(answer text);
    if dblink_error_message('step_invoice_race_invoice') !~ 'billing_changed' then
      raise exception '% must refuse the quantity handed back meanwhile: %', v_kind,
        dblink_error_message('step_invoice_race_invoice');
    end if;
    perform * from dblink_get_result('step_invoice_race_invoice', false) as result(answer text);
    v_expected := v_expected + 1;
  end loop;
end $$;

select dblink_exec('step_invoice_race_setup', statement) from step_invoice_race_cleanup;
select dblink_disconnect('step_invoice_race_invoice');
select dblink_disconnect('step_invoice_race_step');
select dblink_disconnect('step_invoice_race_setup');
rollback;
