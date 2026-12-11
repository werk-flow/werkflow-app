-- Two issues checked under the same number at the same time issue one
-- invoice under it, and an issue whose transaction rolls back uses no number
-- (migration 20270205090000_issue_invoices_with_gapless_numbers.sql), in
-- each series of the organization
-- (migration 20271204110001_issue_each_invoice_kind_from_its_number_series.sql). The
-- first session issues a draft and keeps its transaction open; the second
-- session's issue, checked under the same number, waits for the series' row
-- lock and, once the first commits, is refused invoice_number_moved without
-- using a number; checked again under the next number, it takes it. A third
-- issue rolls back; the number it took goes to the next issue.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Deleting the organization is the one way an
-- issued invoice goes. The main session only orchestrates and rolls back.
--
-- The series carries no year, so no number depends on the day the test runs;
-- each issue names the Berlin day its own statement starts at, the day
-- issue_invoice takes once the series' lock is held. A run across midnight or
-- New Year changes no expected number; a race that crosses midnight says so.
-- The yearly restart is in invoice_issue.sql.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('issue_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('issue_race_first', 'dbname=postgres user=postgres');
select dblink_connect('issue_race_second', 'dbname=postgres user=postgres');

create temporary table issue_race_cleanup (statement text) on commit drop;
insert into issue_race_cleanup values
  ('delete from public.organizations where id = ''38070000-0000-4000-8000-000000000010'''),
  ('delete from public.organizations where id = ''38070000-0000-4000-8000-000000000011'''),
  ('delete from auth.users where id = ''38070000-0000-4000-8000-000000000001''');
select dblink_exec('issue_race_setup', statement) from issue_race_cleanup;

select dblink_exec('issue_race_setup', $setup$
do $$
declare
  v_draft uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('38070000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'issue-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('38070000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Rechnungsrennen',
   '38070000-0000-4000-8000-000000000001', 'ISSRACE');
  -- „Standard“ without the year: RE-001 on.
  update public.invoice_number_series set number_with_year = false
  where organization_id = '38070000-0000-4000-8000-000000000010';
  insert into public.clients (id, organization_id, name, client_type, address) values
  ('38070000-0000-4000-8000-000000000020', '38070000-0000-4000-8000-000000000010',
   'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
  -- Eight complete drafts, 101 to 108.
  for v_draft in select ('38070000-0000-4000-8000-00000000010' || n)::uuid from generate_series(1, 8) n loop
    insert into public.invoices (id, organization_id, client_id, recipient_client_id, service_start, service_end,
      line_net_cents, tax_cents, gross_cents, created_by, updated_by)
    values (v_draft, '38070000-0000-4000-8000-000000000010', '38070000-0000-4000-8000-000000000020',
      '38070000-0000-4000-8000-000000000020', date '2037-11-02', date '2037-11-02', 7200, 1368, 8568,
      '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000001');
    insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit,
      unit_price_cents, tax_category, tax_rate_basis_points, net_cents)
    values ('38070000-0000-4000-8000-000000000010', v_draft, 1, 'Monteurstunde', 1, 'hour', 7200, 'S', 1900, 7200);
  end loop;
end $$
$setup$);

-- An issue of p_draft checked under the p_sequence-th number of the series
-- with p_prefix, on p_day or else the Berlin day the statement starts at.
create function pg_temp.issue_statement(p_draft text, p_sequence integer, p_day date default null,
  p_prefix text default 'RE-')
returns text language sql as $$
  select format($issue$select public.issue_invoice('38070000-0000-4000-8000-000000000001',
    '38070000-0000-4000-8000-000000000010', %L, 1, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}', %L,
    coalesce(%L::date, (statement_timestamp() at time zone 'Europe/Berlin')::date)) ->> 'invoiceNumber'$issue$,
    p_draft, p_prefix || lpad(p_sequence::text, 3, '0'), p_day);
$$;

-- The first issue holds its transaction open with its number taken.
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select * from dblink('issue_race_first', pg_temp.issue_statement('38070000-0000-4000-8000-000000000101', 1))
  as first(number text);

-- The second issue is checked under the first one's number and its very day,
-- so only the number can make it stale.
create temporary table issue_race_day on commit drop as
select day from dblink('issue_race_first',
  'select issue_date from public.invoices where id = ''38070000-0000-4000-8000-000000000101''') as first(day date);
create temporary table issue_race_second_pid on commit drop as
select pid from dblink('issue_race_second', 'select pg_backend_pid()') as second(pid integer);
select dblink_exec('issue_race_second', 'set role service_role');
select dblink_send_query('issue_race_second',
  pg_temp.issue_statement('38070000-0000-4000-8000-000000000102', 1, (select day from issue_race_day)));

do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the second issue never waited for the first one''s number';
    end if;
  end loop;
end $$;

select dblink_exec('issue_race_first', 'commit');

do $$
declare
  v_message text;
  v_second text;
  v_numbers text[];
begin
  perform * from dblink_get_result('issue_race_second', false) as result(number text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(number text);
  -- The second issue read its day after the first committed, so before now: on
  -- the same Berlin day still, its refusal came from the number.
  if (clock_timestamp() at time zone 'Europe/Berlin')::date is distinct from (select day from issue_race_day) then
    raise exception 'the race crossed Berlin midnight, so its refusal proves nothing; run it again';
  end if;
  if position('invoice_number_moved' in coalesce(v_message, '')) = 0 then
    raise exception 'an issue checked under a number another issue took answered %', v_message;
  end if;
  select number into v_second
  from dblink('issue_race_second', pg_temp.issue_statement('38070000-0000-4000-8000-000000000102', 2))
    as second(number text);
  select array_agg(invoice_number order by invoice_number) into v_numbers
  from dblink('issue_race_setup', $read$
    select invoice_number from public.invoices where organization_id = '38070000-0000-4000-8000-000000000010'
      and invoice_number is not null
  $read$) as issued(invoice_number text);
  if v_second is distinct from 'RE-002' or v_numbers is distinct from array['RE-001', 'RE-002'] then
    raise exception 'two concurrent issues got % (the second, checked again, answered %)', v_numbers, v_second;
  end if;
end $$;

-- An issue that rolls back uses no number: the next issue takes it.
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select * from dblink('issue_race_first', pg_temp.issue_statement('38070000-0000-4000-8000-000000000103', 3))
  as rolled_back(number text);
select dblink_exec('issue_race_first', 'rollback');
do $$
declare
  v_number text;
begin
  select number into v_number
  from dblink('issue_race_second', pg_temp.issue_statement('38070000-0000-4000-8000-000000000103', 3))
    as third(number text);
  if v_number is distinct from 'RE-003' then
    raise exception 'an issue after a rolled-back one got %, a number went missing', v_number;
  end if;
end $$;

-- A direct line delete that races an issue waits for it and is then refused:
-- no line of an issued invoice goes, whoever writes.
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select * from dblink('issue_race_first', pg_temp.issue_statement('38070000-0000-4000-8000-000000000104', 4))
  as issuing(number text);
select dblink_send_query('issue_race_second',
  'delete from public.invoice_lines where invoice_id = ''38070000-0000-4000-8000-000000000104''');
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'a line delete never waited for the issue in flight';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_message text;
  v_lines bigint;
begin
  perform * from dblink_get_result('issue_race_second', false) as result(status text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as result(status text);
  select lines into v_lines from dblink('issue_race_setup', $read$
    select count(*) from public.invoice_lines where invoice_id = '38070000-0000-4000-8000-000000000104'
  $read$) as remaining(lines bigint);
  if position('invoice_issued' in coalesce(v_message, '')) = 0 or v_lines is distinct from 1::bigint then
    raise exception 'a line delete that raced the issue answered % and left % lines', v_message, v_lines;
  end if;
end $$;

-- A second series races the same way and numbers on its own: plain Rechnungen move to „Kundendienst“ (KD-),
-- two issues checked under its first number take KD-001 and KD-002, and „Standard“ keeps its four numbers.
select dblink_exec('issue_race_setup', $setup$
do $$
declare
  v_series uuid;
begin
  insert into public.invoice_number_series (organization_id, name, number_prefix, number_with_year)
  values ('38070000-0000-4000-8000-000000000010', 'Kundendienst', 'KD-', false)
  returning id into v_series;
  update public.invoice_kind_series set series_id = v_series
  where organization_id = '38070000-0000-4000-8000-000000000010' and kind = 'rechnung';
end $$
$setup$);
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select * from dblink('issue_race_first',
  pg_temp.issue_statement('38070000-0000-4000-8000-000000000105', 1, null, 'KD-')) as first(number text);
create temporary table series_race_day on commit drop as
select day from dblink('issue_race_first',
  'select issue_date from public.invoices where id = ''38070000-0000-4000-8000-000000000105''') as first(day date);
select dblink_send_query('issue_race_second', pg_temp.issue_statement('38070000-0000-4000-8000-000000000106', 1,
  (select day from series_race_day), 'KD-'));
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the second issue in a series never waited for the first one''s number';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_message text;
  v_second text;
begin
  perform * from dblink_get_result('issue_race_second', false) as result(number text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(number text);
  if (clock_timestamp() at time zone 'Europe/Berlin')::date is distinct from (select day from series_race_day) then
    raise exception 'the race crossed Berlin midnight, so its refusal proves nothing; run it again';
  end if;
  if position('invoice_number_moved' in coalesce(v_message, '')) = 0 then
    raise exception 'an issue checked under a number another issue of its series took answered %', v_message;
  end if;
  select number into v_second from dblink('issue_race_second',
    pg_temp.issue_statement('38070000-0000-4000-8000-000000000106', 2, null, 'KD-')) as second(number text);
  if v_second is distinct from 'KD-002' then
    raise exception 'the second issue of a series, checked again, got %', v_second;
  end if;
end $$;

-- An issue in one series does not move another's number: a Storno of RE-001, checked under RE-005 while
-- KD-003 is issued, waits for the organization's lock and then takes RE-005 in its original's series.
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select * from dblink('issue_race_first',
  pg_temp.issue_statement('38070000-0000-4000-8000-000000000107', 3, null, 'KD-')) as first(number text);
select dblink_send_query('issue_race_second', format($cancel$select public.cancel_invoice(
    '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000010',
    '38070000-0000-4000-8000-000000000101', gen_random_uuid(), 'Falsche Menge', false, 'RE-005', %L)
    ->> 'stornoNumber'$cancel$, (select day from series_race_day)));
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'a Storno never waited for an issue in another series';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_storno text;
  v_numbers text[];
begin
  select number into v_storno from dblink_get_result('issue_race_second', false) as result(number text);
  perform * from dblink_get_result('issue_race_second', false) as done(number text);
  select array_agg(invoice_number order by invoice_number) into v_numbers
  from dblink('issue_race_setup', $read$
    select invoice.invoice_number from public.invoices invoice
    join public.invoice_number_series series
      on series.id = invoice.series_id and series.organization_id = invoice.organization_id
    where invoice.organization_id = '38070000-0000-4000-8000-000000000010'
      and series.number_prefix = left(invoice.invoice_number, 3)
  $read$) as issued(invoice_number text);
  if v_storno is distinct from 'RE-005' or v_numbers is distinct from
    array['KD-001', 'KD-002', 'KD-003', 'RE-001', 'RE-002', 'RE-003', 'RE-004', 'RE-005'] then
    raise exception 'two series under concurrent issues hold % (the Storno answered %)', v_numbers, v_storno;
  end if;
end $$;

-- Two writers adding overlapping prefixes at once, here directly: the second waits for the first and is
-- refused, so two series never commit prefixes that could print the same number.
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select dblink_exec('issue_race_first', $add$insert into public.invoice_number_series (organization_id, name,
  number_prefix) values ('38070000-0000-4000-8000-000000000010', 'Wartung', 'WA-')$add$);
select dblink_send_query('issue_race_second', $add$insert into public.invoice_number_series (organization_id, name,
  number_prefix) values ('38070000-0000-4000-8000-000000000010', 'Wartung alt', 'wa-')$add$);
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'a second overlapping prefix never waited for the first';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_message text;
begin
  perform * from dblink_get_result('issue_race_second', false) as result(status text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(status text);
  if position('invoice_series_prefix_taken' in coalesce(v_message, '')) = 0 then
    raise exception 'a concurrent overlapping prefix answered %', v_message;
  end if;
end $$;

-- The same race with a second writer under Repeatable Read, whose snapshot predates the first one's
-- commit: it cannot read the other prefix, so it fails to serialize instead of committing beside it.
select dblink_exec('issue_race_second', 'begin isolation level repeatable read');
select * from dblink('issue_race_second', $read$select count(*) from public.invoice_number_series
  where organization_id = '38070000-0000-4000-8000-000000000010'$read$) as snapshot(series bigint);
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select dblink_exec('issue_race_first', $add$insert into public.invoice_number_series (organization_id, name,
  number_prefix) values ('38070000-0000-4000-8000-000000000010', 'Heizung', 'HZ-')$add$);
select dblink_send_query('issue_race_second', $add$insert into public.invoice_number_series (organization_id, name,
  number_prefix) values ('38070000-0000-4000-8000-000000000010', 'Heizung alt', 'hz-')$add$);
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'a second overlapping prefix under Repeatable Read never waited for the first';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_message text;
begin
  perform * from dblink_get_result('issue_race_second', false) as result(status text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(status text);
  if position('could not serialize' in coalesce(v_message, '')) = 0
    and position('invoice_series_prefix_taken' in coalesce(v_message, '')) = 0 then
    raise exception 'a concurrent overlapping prefix under Repeatable Read answered %', v_message;
  end if;
end $$;
select dblink_exec('issue_race_second', 'rollback');

-- A rename of an organization's only series races an insert: the first writer moves a new organization's
-- „Standard“ from RE- to BH-, the second adds bh- meanwhile; it waits for the rename and is refused.
select dblink_exec('issue_race_setup', $setup$insert into public.organizations (id, name, admin_id, unique_code)
  values ('38070000-0000-4000-8000-000000000011', 'Haustechnik Sonnenberg Umbenennung',
    '38070000-0000-4000-8000-000000000001', 'ISSRENA')$setup$);
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select dblink_exec('issue_race_first', $rename$update public.invoice_number_series set number_prefix = 'BH-'
  where organization_id = '38070000-0000-4000-8000-000000000011' and name = 'Standard'$rename$);
select dblink_send_query('issue_race_second', $add$insert into public.invoice_number_series (organization_id, name,
  number_prefix) values ('38070000-0000-4000-8000-000000000011', 'Brenner', 'bh-')$add$);
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'an insert never waited for a rename to the same prefix';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_message text;
begin
  perform * from dblink_get_result('issue_race_second', false) as result(status text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(status text);
  if position('invoice_series_prefix_taken' in coalesce(v_message, '')) = 0 then
    raise exception 'an insert that raced a rename to its prefix answered %', v_message;
  end if;
end $$;

-- Under Repeatable Read, a Storno in „Standard“ whose snapshot predates an issue in „Kundendienst“ fails to
-- serialize instead of committing beside it: every issue writes the organization's row, as one series did.
select dblink_exec('issue_race_second', 'begin isolation level repeatable read');
select * from dblink('issue_race_second', $read$select count(*) from public.invoices
  where organization_id = '38070000-0000-4000-8000-000000000010'$read$) as snapshot(invoices bigint);
select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
select * from dblink('issue_race_first',
  pg_temp.issue_statement('38070000-0000-4000-8000-000000000108', 4, null, 'KD-')) as first(number text);
select dblink_send_query('issue_race_second', format($cancel$select public.cancel_invoice(
    '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000010',
    '38070000-0000-4000-8000-000000000102', gen_random_uuid(), 'Falsche Menge', false, 'RE-006', %L)
    ->> 'stornoNumber'$cancel$, (select day from series_race_day)));
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'a stale Storno never waited for an issue in another series';
    end if;
  end loop;
end $$;
select dblink_exec('issue_race_first', 'commit');
do $$
declare
  v_message text;
begin
  perform * from dblink_get_result('issue_race_second', false) as result(number text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(number text);
  if position('could not serialize' in coalesce(v_message, '')) = 0 then
    raise exception 'a Storno whose snapshot predates an issue in another series answered %', v_message;
  end if;
end $$;
select dblink_exec('issue_race_second', 'rollback');

-- A kind's move onto a series races the series' deactivation: under Repeatable Read, a deactivation whose
-- snapshot predates the move's commit fails to serialize instead of leaving the kind on an inactive series.
-- Once the kind has left again, a fresh deactivation succeeds.
select dblink_exec('issue_race_second', 'begin isolation level repeatable read');
select * from dblink('issue_race_second', $read$select count(*) from public.invoice_kind_series
  where organization_id = '38070000-0000-4000-8000-000000000010'$read$) as snapshot(kinds bigint);
select dblink_exec('issue_race_setup', $move$update public.invoice_kind_series set series_id = (
    select id from public.invoice_number_series
    where organization_id = '38070000-0000-4000-8000-000000000010' and name = 'Wartung')
  where organization_id = '38070000-0000-4000-8000-000000000010' and kind = 'schlussrechnung'$move$);
do $$
declare
  v_message text;
begin
  perform dblink_exec('issue_race_second', $off$update public.invoice_number_series set active = false
    where organization_id = '38070000-0000-4000-8000-000000000010' and name = 'Wartung'$off$, false);
  v_message := dblink_error_message('issue_race_second');
  if position('could not serialize' in coalesce(v_message, '')) = 0 then
    raise exception 'a deactivation whose snapshot predates a kind''s move onto its series answered %', v_message;
  end if;
end $$;
select dblink_exec('issue_race_second', 'rollback');
select dblink_exec('issue_race_setup', $move$update public.invoice_kind_series set series_id = (
    select id from public.invoice_number_series
    where organization_id = '38070000-0000-4000-8000-000000000010' and name = 'Standard')
  where organization_id = '38070000-0000-4000-8000-000000000010' and kind = 'schlussrechnung'$move$);
select dblink_exec('issue_race_second', $off$update public.invoice_number_series set active = false
  where organization_id = '38070000-0000-4000-8000-000000000010' and name = 'Wartung'$off$);
do $$
begin
  if (select active from dblink('issue_race_setup', $read$select active from public.invoice_number_series
      where organization_id = '38070000-0000-4000-8000-000000000010' and name = 'Wartung'$read$)
      as series(active boolean)) is distinct from false then
    raise exception 'a deactivation of a series no kind names did not hold';
  end if;
end $$;

-- The batch's last read sees no conflicting Abschlag. A second session issues one
-- while the Schlussrechnung is waiting to issue. Different number series keep
-- the final's expected number current so only the recipient guard can refuse it.
select dblink_exec('issue_race_setup', $setup$
  insert into public.clients (id, organization_id, name, client_type, address) values
    ('38070000-0000-4000-8000-000000000021', '38070000-0000-4000-8000-000000000010',
      'Erika Musterfrau', 'privat', 'Ringstraße 2, 10115 Berlin');
  insert into public.projects (id, organization_id, name, project_number, client_id, created_by)
  values ('38070000-0000-4000-8000-000000000051', '38070000-0000-4000-8000-000000000010',
    'Heizung Neubau', 'P-51', '38070000-0000-4000-8000-000000000020', '38070000-0000-4000-8000-000000000001');
  insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by, project_id)
  values ('38070000-0000-4000-8000-000000000050', '38070000-0000-4000-8000-000000000010',
    'Heizung Neubau', 'K-50', '38070000-0000-4000-8000-000000000020', 'nicht_bearbeitet',
    '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000051');
  insert into public.invoices (id, organization_id, kind, job_id, client_id, recipient_client_id,
    service_start, service_end, line_net_cents, tax_cents, gross_cents, created_by, updated_by)
  select draft.id, '38070000-0000-4000-8000-000000000010', draft.kind,
    '38070000-0000-4000-8000-000000000050', '38070000-0000-4000-8000-000000000020', draft.recipient,
    date '2037-11-02', date '2037-11-02', 7200, 1368, 8568,
    '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000001'
  from (values
    ('38070000-0000-4000-8000-000000000109'::uuid, 'abschlagsrechnung', '38070000-0000-4000-8000-000000000021'::uuid),
    ('38070000-0000-4000-8000-000000000110'::uuid, 'schlussrechnung', '38070000-0000-4000-8000-000000000020'::uuid)
  ) as draft(id, kind, recipient);
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit,
    unit_price_cents, tax_category, tax_rate_basis_points, net_cents)
  select organization_id, id, 1, 'Monteurstunde', 1, 'hour', 7200, 'S', 1900, 7200
  from public.invoices where id in ('38070000-0000-4000-8000-000000000109', '38070000-0000-4000-8000-000000000110');
  update public.invoice_kind_series set series_id = (
    select id from public.invoice_number_series
    where organization_id = '38070000-0000-4000-8000-000000000010' and name = 'Kundendienst')
  where organization_id = '38070000-0000-4000-8000-000000000010' and kind = 'abschlagsrechnung';
$setup$);

-- update_project_with_jobs takes NO KEY UPDATE on the parent before updating jobs. Issuance must
-- reach the number check without waiting while that lock is held. An order conversion takes UPDATE
-- instead: issuance must refuse promptly so it can re-read the terms after that transaction finishes.
do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz;
  v_lock text;
  v_expected text;
  v_message text;
begin
  for v_lock, v_expected in values ('no key update', 'invoice_number_moved'), ('update', 'invoice_skonto_moved') loop
    perform dblink_exec('issue_race_first', 'begin');
    perform * from dblink('issue_race_first', format(
      'select id from public.projects where id = %L for %s', '38070000-0000-4000-8000-000000000051', v_lock
    )) as parent(id uuid);
    perform dblink_send_query('issue_race_second', $issue$
      select public.issue_final_invoice_with_work_skonto(
        '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000010',
        '38070000-0000-4000-8000-000000000110', 1, gen_random_uuid(),
        '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}',
        'WRONG-001', (clock_timestamp() at time zone 'Europe/Berlin')::date, '[]',
        '{"lineNetCents":7200,"taxCents":1368,"grossCents":8568}', '[]', false, '[]') ->> 'invoiceNumber'
    $issue$);
    v_deadline := clock_timestamp() + interval '10 seconds';
    while dblink_is_busy('issue_race_second') <> 0 loop
      if cardinality(pg_blocking_pids(v_pid)) > 0 then
        raise exception 'issuance waited for the parent project under %', v_lock;
      end if;
      if clock_timestamp() > v_deadline then
        raise exception 'issuance did not finish under the parent project''s % lock', v_lock;
      end if;
    end loop;
    perform * from dblink_get_result('issue_race_second', false) as result(number text);
    v_message := dblink_error_message('issue_race_second');
    perform * from dblink_get_result('issue_race_second', false) as done(number text);
    perform dblink_exec('issue_race_first', 'rollback');
    if position(v_expected in coalesce(v_message, '')) = 0 then
      raise exception 'issuance under the parent project''s % lock answered % instead of %',
        v_lock, v_message, v_expected;
    end if;
  end loop;
end $$;

create temporary table final_recipient_read on commit drop as
select * from dblink('issue_race_second', $read$
  select (public.get_invoice_with_billing_positions('38070000-0000-4000-8000-000000000010',
    '38070000-0000-4000-8000-000000000110') ->> 'nonDeductibleCount')::integer,
    public.get_invoice_next_number('38070000-0000-4000-8000-000000000010',
      '38070000-0000-4000-8000-000000000110') ->> 'nextInvoiceNumber'
$read$) as batch(non_deductible_count integer, next_number text);

select dblink_exec('issue_race_first', 'begin');
select dblink_exec('issue_race_first', 'set local role service_role');
create temporary table other_recipient_issue on commit drop as
select number from dblink('issue_race_first',
  pg_temp.issue_statement('38070000-0000-4000-8000-000000000109', 5, null, 'KD-')) as issued(number text);

create temporary table final_recipient_race_day on commit drop as
select (clock_timestamp() at time zone 'Europe/Berlin')::date as day;

select dblink_send_query('issue_race_second', format($issue$
  select public.issue_final_invoice_with_allowances(
    '38070000-0000-4000-8000-000000000001', '38070000-0000-4000-8000-000000000010',
    '38070000-0000-4000-8000-000000000110', 1, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}',
    %L, %L::date, '[]',
    '{"lineNetCents":7200,"taxCents":1368,"grossCents":8568}', '[]', false, '[]') ->> 'invoiceNumber'
$issue$, (select next_number from final_recipient_read), (select day from final_recipient_race_day)));

do $$
declare
  v_pid integer := (select pid from issue_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  if (select non_deductible_count from final_recipient_read) is distinct from 0 then
    raise exception 'the batch read already saw a conflicting Abschlag';
  end if;
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if dblink_is_busy('issue_race_second') = 0 then
      raise exception 'the Schlussrechnung finished without waiting for the other recipient''s Abschlag';
    end if;
    if clock_timestamp() > v_deadline then
      raise exception 'the Schlussrechnung never waited for the other recipient''s Abschlag';
    end if;
  end loop;
end $$;

select dblink_exec('issue_race_first', 'commit');

do $$
declare
  v_final_number text;
  v_message text;
  v_blocking_number text := (select number from other_recipient_issue);
  v_after record;
begin
  select number into v_final_number from dblink_get_result('issue_race_second', false) as result(number text);
  v_message := dblink_error_message('issue_race_second');
  perform * from dblink_get_result('issue_race_second', false) as done(number text);
  if (clock_timestamp() at time zone 'Europe/Berlin')::date
    is distinct from (select day from final_recipient_race_day) then
    raise exception 'the race crossed Berlin midnight, so its refusal proves nothing; run it again';
  end if;
  if v_final_number is not null or position('invoice_other_recipient_instalment' in coalesce(v_message, '')) = 0
    or v_blocking_number is null or position(v_blocking_number in coalesce(v_message, '')) = 0 then
    raise exception 'the Schlussrechnung took % and answered %, expected a refusal naming %',
      v_final_number, v_message, v_blocking_number;
  end if;

  select * into v_after from dblink('issue_race_setup', $read$
    select status, invoice_number, public.get_invoice_next_number(organization_id, id) ->> 'nextInvoiceNumber'
    from public.invoices where id = '38070000-0000-4000-8000-000000000110'
  $read$) as draft(status text, invoice_number text, next_number text);
  if v_after.status is distinct from 'entwurf' or v_after.invoice_number is not null
    or v_after.next_number is distinct from (select next_number from final_recipient_read) then
    raise exception 'the refused Schlussrechnung left state % with number % and next number %',
      v_after.status, v_after.invoice_number, v_after.next_number;
  end if;
end $$;

select dblink_exec('issue_race_setup', statement) from issue_race_cleanup;

select dblink_disconnect('issue_race_second');
select dblink_disconnect('issue_race_first');
select dblink_disconnect('issue_race_setup');
rollback;
