-- „Rechnungen brauchen Freigabe“: while the setting is on, Büro submits and
-- only an Admin issues, cancels and returns (migration
-- 20270902090000_require_an_admin_release_for_invoices.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38120000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'release-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38120000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'release-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38120000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'release-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38120000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'release-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now()),
('38120000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'release-leaver@example.test', '', now(), '{}',
 '{"first_name":"Paula","last_name":"Weggang"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38120000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Freigabe', '38120000-0000-4000-8000-000000000001', 'RELSQLA'),
('38120000-0000-4000-8000-000000000011', 'Fremde Haustechnik Freigabe', '38120000-0000-4000-8000-000000000004', 'RELSQLB');
insert into public.organization_members (organization_id, user_id, role) values
('38120000-0000-4000-8000-000000000010', '38120000-0000-4000-8000-000000000002', 'buero'),
('38120000-0000-4000-8000-000000000010', '38120000-0000-4000-8000-000000000003', 'employee'),
('38120000-0000-4000-8000-000000000010', '38120000-0000-4000-8000-000000000005', 'buero');
insert into public.clients (id, organization_id, name, client_type, address) values
('38120000-0000-4000-8000-000000000020', '38120000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');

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

-- Grants: every new function is server-only.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role, 'public.submit_invoice(uuid,uuid,uuid,integer,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.return_invoice(uuid,uuid,uuid,integer,uuid,text)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.set_invoice_release_required(uuid,uuid,boolean)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_invoice_release(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.invoice_admin(uuid,uuid)', 'EXECUTE')
    then
      raise exception '% reaches a release function', v_role;
    end if;
  end loop;
end;
$$;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role;

set local role service_role;

-- Five complete drafts by Büro and one without lines.
insert into ids
select name, public.create_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38120000-0000-4000-8000-000000000020', null, null)
from unnest(array['off', 'blocked', 'submitted', 'waiting', 'cancelled', 'left', 'empty']) name;
create function pg_temp.fill(p_name text, p_version integer default 1) returns integer language sql as $$
  select public.save_invoice_draft('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), p_version, gen_random_uuid(),
    '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-02","paymentDueDays":14,"discountDays":null,
      "discountBasisPoints":null,"orderReference":"BE-4711","buyerReference":"","openingText":"","closingText":""}',
    '[{"name":"Monteurstunde","description":"","quantity":"1.5","unit":"hour","unitPriceCents":7200,
       "priceQuantity":1,"taxCategory":"S","taxRateBasisPoints":1900,"netCents":10800}]',
    '{"lineNetCents":10800,"taxCents":2052,"grossCents":12852}')
$$;
select pg_temp.fill(name) from unnest(array['off', 'blocked', 'submitted', 'waiting', 'cancelled', 'left']) name;

-- Issues under the series' next number and today's Berlin day, as the server checks it.
create function pg_temp.issue(p_actor uuid, p_name text, p_version integer, p_attempt uuid default gen_random_uuid())
returns jsonb language sql as $$
  select public.issue_invoice(p_actor, '38120000-0000-4000-8000-000000000010', pg_temp.id(p_name), p_version,
    p_attempt,
    '{"organizationName":"Haustechnik Sonnenberg","profile":{"companyName":"Haustechnik Sonnenberg GmbH"},
      "files":{"logo":null,"stationery_first":null,"stationery_following":null},
      "buyer":{"name":"Hausverwaltung Lindenhof GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117",
               "city":"Berlin","countryCode":"DE"}}}',
    public.get_invoice_settings('38120000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date)
$$;
create function pg_temp.cancel(p_actor uuid, p_name text) returns jsonb language sql as $$
  select public.cancel_invoice(p_actor, '38120000-0000-4000-8000-000000000010', pg_temp.id(p_name),
    gen_random_uuid(), 'Falscher Betrag', false,
    public.get_invoice_settings('38120000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date)
$$;
create function pg_temp.next_number() returns text language sql as $$
  select public.get_invoice_settings('38120000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber'
$$;

-- Off by default: nothing waits, a submit is refused, and Büro issues as before.
do $$
begin
  if public.get_invoice_release('38120000-0000-4000-8000-000000000010')
    is distinct from '{"required": false, "waitingCount": 0, "submission": null, "returned": null}'::jsonb
  then
    raise exception 'the default release reads %', public.get_invoice_release('38120000-0000-4000-8000-000000000010');
  end if;
end;
$$;
select pg_temp.expect_refusal('a submit while the setting is off', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('submitted'), 2, gen_random_uuid())
$sql$, 'invoice_release_off');
select pg_temp.issue('38120000-0000-4000-8000-000000000002', 'off', 2);
do $$
begin
  if (select status from public.invoices where id = pg_temp.id('off')) is distinct from 'ausgestellt' then
    raise exception 'Büro''s issue was refused while the setting is off';
  end if;
end;
$$;

-- Only an Admin of the organization turns the setting on or off.
select pg_temp.expect_refusal(label, format(
  'select public.set_invoice_release_required(%L, ''38120000-0000-4000-8000-000000000010'', true)', actor),
  'not_authorized')
from (values
  ('Büro turns it on', '38120000-0000-4000-8000-000000000002'),
  ('a field worker turns it on', '38120000-0000-4000-8000-000000000003'),
  ('another organization''s Admin turns it on', '38120000-0000-4000-8000-000000000004')
) as refused(label, actor);
select public.set_invoice_release_required('38120000-0000-4000-8000-000000000001',
  '38120000-0000-4000-8000-000000000010', true);
do $$
begin
  if (public.get_invoice_release('38120000-0000-4000-8000-000000000010') ->> 'required')::boolean
    is distinct from true
    or (public.get_invoice_settings('38120000-0000-4000-8000-000000000010') ->> 'releaseRequired')::boolean
      is distinct from true
  then
    raise exception 'the Admin''s change left the setting off';
  end if;
  if (public.get_invoice_release('38120000-0000-4000-8000-000000000011') ->> 'required')::boolean
    is distinct from false
  then
    raise exception 'the setting reached another organization';
  end if;
end;
$$;

-- With it on, Büro neither issues nor cancels, and no number is used.
create temp table before_refusals on commit drop as select pg_temp.next_number() as next_number;
grant select on before_refusals to service_role;
select pg_temp.expect_refusal('Büro issues while the setting is on', $sql$
  select pg_temp.issue('38120000-0000-4000-8000-000000000002', 'blocked', 2)
$sql$, 'invoice_release_required');
select pg_temp.expect_refusal('Büro cancels while the setting is on', $sql$
  select pg_temp.cancel('38120000-0000-4000-8000-000000000002', 'off')
$sql$, 'invoice_release_required');
do $$
begin
  if pg_temp.next_number() is distinct from (select next_number from before_refusals) then
    raise exception 'a refused issue used the number %', (select next_number from before_refusals);
  end if;
  if (select (status, submitted_at) from public.invoices where id = pg_temp.id('blocked'))
    is distinct from ('entwurf'::text, null::timestamptz)
  then
    raise exception 'Büro''s refused issue changed the draft';
  end if;
end;
$$;

-- Büro submits a complete draft; an incomplete one, a field worker and another organization are refused.
select pg_temp.expect_refusal('a submit of a draft without lines', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('empty'), 1, gen_random_uuid())
$sql$, 'invoice_incomplete');
select pg_temp.expect_refusal('a field worker submits', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000003', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('submitted'), 2, gen_random_uuid())
$sql$, 'not_authorized');
select pg_temp.expect_refusal('another organization''s Admin submits', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000004', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('submitted'), 2, gen_random_uuid())
$sql$, 'not_authorized');
select pg_temp.expect_refusal('a submit through another organization', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000004', '38120000-0000-4000-8000-000000000011',
    pg_temp.id('submitted'), 2, gen_random_uuid())
$sql$, 'invoice_not_found');
insert into ids values ('submit-key', gen_random_uuid());
select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('submitted'), 2, pg_temp.id('submit-key'));
do $$
declare
  v_release jsonb := public.get_invoice_release('38120000-0000-4000-8000-000000000010', pg_temp.id('submitted'));
begin
  if (select (status, version, submitted_at is not null) from public.invoices where id = pg_temp.id('submitted'))
    is distinct from ('entwurf'::text, 3, true)
  then
    raise exception 'the submit left the invoice as %', (select row(status, version, submitted_at)
      from public.invoices where id = pg_temp.id('submitted'));
  end if;
  if (select count(*) from public.invoice_events
      where invoice_id = pg_temp.id('submitted') and event_type = 'submitted' and version = 3
        and actor_id = '38120000-0000-4000-8000-000000000002') <> 1
  then
    raise exception 'the history does not name who submitted the invoice';
  end if;
  if (v_release ->> 'waitingCount')::integer is distinct from 1
    or v_release #>> '{submission,byName}' is distinct from 'Max Mustermann'
  then
    raise exception 'the release reads %', v_release;
  end if;
end;
$$;
-- A retry under the same key answers the first submit; another submit of it is refused.
do $$
begin
  if public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
      pg_temp.id('submitted'), 2, pg_temp.id('submit-key')) is distinct from 3
  then
    raise exception 'a retried submit did not answer the first one';
  end if;
end;
$$;
select pg_temp.expect_refusal('a second submit', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('submitted'), 3, gen_random_uuid())
$sql$, 'invoice_submitted');

-- A submitted invoice is read-only: no save, no line, no delete, no field, no submission by a direct write.
select pg_temp.expect_refusal('a save of a submitted invoice', $sql$ select pg_temp.fill('submitted', 3) $sql$,
  'invoice_submitted');
select pg_temp.expect_refusal('a delete of a submitted invoice', $sql$
  select public.delete_invoice_draft('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('submitted'), 3, gen_random_uuid())
$sql$, 'invoice_submitted');
select pg_temp.expect_refusal('a direct line on a submitted invoice', $sql$
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  values ('38120000-0000-4000-8000-000000000010', pg_temp.id('submitted'), 2, 'Material', 1, 'piece', 100, 'S',
    1900, 100)
$sql$, 'invoice_submitted');
select pg_temp.expect_refusal('a direct line change on a submitted invoice', $sql$
  delete from public.invoice_lines where invoice_id = pg_temp.id('submitted')
    and organization_id = '38120000-0000-4000-8000-000000000010'
$sql$, 'invoice_submitted');
select pg_temp.expect_refusal('a direct field change on a submitted invoice', $sql$
  update public.invoices set opening_text = 'Geändert'
  where id = pg_temp.id('submitted') and organization_id = '38120000-0000-4000-8000-000000000010'
$sql$, 'invoice_submitted');
select pg_temp.expect_refusal('a direct return without its history', $sql$
  update public.invoices set submitted_at = null, version = version + 1
  where id = pg_temp.id('submitted') and organization_id = '38120000-0000-4000-8000-000000000010'
$sql$, 'invoice_submitted');
select pg_temp.expect_refusal('a direct submission without its history', $sql$
  update public.invoices set submitted_at = now(), version = version + 1,
    updated_by = '38120000-0000-4000-8000-000000000002'
  where id = pg_temp.id('blocked') and organization_id = '38120000-0000-4000-8000-000000000010'
$sql$, 'invoice_submitted');

-- Only the Admin returns it, with a note; Büro edits and submits it again.
select pg_temp.expect_refusal('Büro returns', $sql$
  select public.return_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('submitted'), 3, gen_random_uuid(), null)
$sql$, 'not_authorized');
select pg_temp.expect_refusal('another organization''s Admin returns', $sql$
  select public.return_invoice('38120000-0000-4000-8000-000000000004', '38120000-0000-4000-8000-000000000011',
    pg_temp.id('submitted'), 3, gen_random_uuid(), null)
$sql$, 'invoice_not_found');
select pg_temp.expect_refusal('a return of a draft that waits for nothing', $sql$
  select public.return_invoice('38120000-0000-4000-8000-000000000001', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('blocked'), 2, gen_random_uuid(), null)
$sql$, 'invoice_not_submitted');
insert into ids values ('return-key', gen_random_uuid());
select public.return_invoice('38120000-0000-4000-8000-000000000001', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('submitted'), 3, pg_temp.id('return-key'), '  Bitte den Leistungszeitraum prüfen.  ');
do $$
declare
  v_release jsonb := public.get_invoice_release('38120000-0000-4000-8000-000000000010', pg_temp.id('submitted'));
begin
  if (select (status, version, submitted_at) from public.invoices where id = pg_temp.id('submitted'))
    is distinct from ('entwurf'::text, 4, null::timestamptz)
  then
    raise exception 'the return left the invoice submitted';
  end if;
  if v_release -> 'submission' is distinct from 'null'::jsonb
    or v_release #>> '{returned,note}' is distinct from 'Bitte den Leistungszeitraum prüfen.'
    or v_release #>> '{returned,byName}' is distinct from 'Erika Musterfrau'
    or (v_release ->> 'waitingCount')::integer is distinct from 0
  then
    raise exception 'the returned invoice reads %', v_release;
  end if;
end;
$$;

-- A repeated return answers the first one only with its note, whatever spaces surround it. An empty note
-- and none are the same. Another note is refused and writes nothing.
insert into ids select 'unnoted', public.create_invoice('38120000-0000-4000-8000-000000000002',
  '38120000-0000-4000-8000-000000000010', gen_random_uuid(), '38120000-0000-4000-8000-000000000020', null, null);
select pg_temp.fill('unnoted');
select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('unnoted'), 2, gen_random_uuid());
insert into ids values ('unnoted-key', gen_random_uuid());
create function pg_temp.return_again(p_name text, p_key text, p_note text) returns integer language sql as $$
  select public.return_invoice('38120000-0000-4000-8000-000000000001', '38120000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 3, pg_temp.id(p_key), p_note)
$$;
select pg_temp.return_again('unnoted', 'unnoted-key', null);
do $$
declare
  v_case record;
begin
  for v_case in select * from (values
    ('submitted', 'return-key', 'Bitte den Leistungszeitraum prüfen.'),
    ('unnoted', 'unnoted-key', null), ('unnoted', 'unnoted-key', ''), ('unnoted', 'unnoted-key', '  ')
  ) as cases(name, key, note) loop
    if pg_temp.return_again(v_case.name, v_case.key, v_case.note) is distinct from 4 then
      raise exception 'a return of % repeated with the note "%" did not answer the first one', v_case.name, v_case.note;
    end if;
  end loop;
end;
$$;
select pg_temp.expect_refusal(label, format('select pg_temp.return_again(%L, %L, %L)', name, key, note),
  'attempt_changed')
from (values
  ('a repeated return with another note', 'submitted', 'return-key', 'Bitte die Menge prüfen.'),
  ('a repeated return without its note', 'submitted', 'return-key', null),
  ('a repeated return with a note the first one lacked', 'unnoted', 'unnoted-key', 'Bitte die Menge prüfen.')
) as cases(label, name, key, note);
do $$
begin
  if (select array_agg(invoice.version || ':' || coalesce(event.payload ->> 'note', 'none') order by ids.name)
      from ids
      join public.invoices invoice on invoice.id = ids.id
        and invoice.organization_id = '38120000-0000-4000-8000-000000000010'
      join public.invoice_events event on event.invoice_id = invoice.id
        and event.organization_id = invoice.organization_id and event.event_type = 'returned'
      where ids.name in ('submitted', 'unnoted'))
    is distinct from array['4:Bitte den Leistungszeitraum prüfen.', '4:none']
  then
    raise exception 'a repeated return changed the first one';
  end if;
end;
$$;
select public.delete_invoice_draft('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('unnoted'), 4, gen_random_uuid());
select pg_temp.fill('submitted', 4);
select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('submitted'), 5, gen_random_uuid());

-- The Admin's issue releases it exactly once: a retry answers the same number, another press is refused.
insert into ids values ('release-key', gen_random_uuid());
create temp table released on commit drop as
select pg_temp.issue('38120000-0000-4000-8000-000000000001', 'submitted', 6, pg_temp.id('release-key')) as answer;
grant select on released to service_role;
do $$
begin
  if pg_temp.issue('38120000-0000-4000-8000-000000000001', 'submitted', 6, pg_temp.id('release-key')) ->> 'invoiceNumber'
    is distinct from (select answer ->> 'invoiceNumber' from released)
  then
    raise exception 'a retried release answered another number';
  end if;
  if (select (status, issued_by, invoice_number) from public.invoices where id = pg_temp.id('submitted'))
    is distinct from ('ausgestellt'::text, '38120000-0000-4000-8000-000000000001'::uuid,
      (select answer ->> 'invoiceNumber' from released))
  then
    raise exception 'the release did not issue the invoice under the Admin';
  end if;
  if (select count(*) from public.invoice_events
      where invoice_id = pg_temp.id('submitted') and event_type = 'issued'
        and actor_id = '38120000-0000-4000-8000-000000000001') <> 1
  then
    raise exception 'the history does not name the releaser once';
  end if;
end;
$$;
select pg_temp.expect_refusal('a second release', $sql$
  select pg_temp.issue('38120000-0000-4000-8000-000000000001', 'submitted', 6)
$sql$, 'invoice_not_draft');

-- A Büro member submits, the Admin releases, and the member's account is then deleted: the issued
-- invoice names no submitter a deleted account would have to clear.
select public.submit_invoice('38120000-0000-4000-8000-000000000005', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('left'), 2, gen_random_uuid());
select pg_temp.issue('38120000-0000-4000-8000-000000000001', 'left', 3);
reset role;
delete from auth.users where id = '38120000-0000-4000-8000-000000000005';
set local role service_role;
do $$
begin
  if (select (status, submitted_at is not null) from public.invoices where id = pg_temp.id('left'))
    is distinct from ('ausgestellt'::text, true)
  then
    raise exception 'deleting the submitter''s account changed the released invoice';
  end if;
end;
$$;

-- The Admin issues a draft directly and cancels.
select pg_temp.issue('38120000-0000-4000-8000-000000000001', 'cancelled', 2);
select pg_temp.cancel('38120000-0000-4000-8000-000000000001', 'cancelled');
do $$
begin
  if (select status from public.invoices where id = pg_temp.id('cancelled')) is distinct from 'storniert' then
    raise exception 'the Admin''s cancel was refused while the setting is on';
  end if;
end;
$$;

-- The list filters the waiting invoices, and the Entwurf filter the others.
select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
  pg_temp.id('waiting'), 2, gen_random_uuid());
do $$
declare
  v_waiting jsonb := public.list_invoice_page('38120000-0000-4000-8000-000000000010', 'zur_freigabe');
  v_drafts jsonb := public.list_invoice_page('38120000-0000-4000-8000-000000000010', 'entwurf');
begin
  if (v_waiting ->> 'total')::integer is distinct from 1
    or (v_drafts ->> 'waitingCount')::integer is distinct from 1
    or v_waiting #>> '{rows,0,id}' is distinct from pg_temp.id('waiting')::text
    or (v_waiting #>> '{rows,0,submitted}')::boolean is distinct from true
  then
    raise exception 'the waiting filter reads %', v_waiting;
  end if;
  if (v_drafts ->> 'total')::integer is distinct from 2
    or exists (select 1 from jsonb_array_elements(v_drafts -> 'rows') entry
      where (entry ->> 'submitted')::boolean is distinct from false)
  then
    raise exception 'the Entwurf filter reads %', v_drafts;
  end if;
end;
$$;

-- A waiting invoice keeps a reference whose person still exists, and no draft is inserted submitted.
select pg_temp.expect_refusal('a direct clear of a waiting invoice''s creator', $sql$
  update public.invoices set created_by = null
  where id = pg_temp.id('waiting') and organization_id = '38120000-0000-4000-8000-000000000010'
$sql$, 'invoice_submitted');
select pg_temp.expect_refusal('a draft inserted submitted', $sql$
  insert into public.invoices (organization_id, client_id, recipient_client_id, submitted_at)
  values ('38120000-0000-4000-8000-000000000010', '38120000-0000-4000-8000-000000000020',
    '38120000-0000-4000-8000-000000000020', now())
$sql$, 'invoice_submitted');

-- Turning the setting off returns each waiting invoice to a draft with its history, and Büro issues again.
do $$
begin
  if public.set_invoice_release_required('38120000-0000-4000-8000-000000000001',
      '38120000-0000-4000-8000-000000000010', false) is distinct from 1
  then
    raise exception 'turning the setting off did not return the one waiting invoice';
  end if;
  if (select (status, version, submitted_at) from public.invoices where id = pg_temp.id('waiting'))
    is distinct from ('entwurf'::text, 4, null::timestamptz)
  then
    raise exception 'the waiting invoice stayed submitted';
  end if;
  if (select count(*) from public.invoice_events
      where invoice_id = pg_temp.id('waiting') and event_type = 'returned' and version = 4
        and actor_id = '38120000-0000-4000-8000-000000000001' and payload ->> 'releaseOff' = 'true') <> 1
  then
    raise exception 'the return on turning the setting off wrote no history';
  end if;
  if (public.get_invoice_release('38120000-0000-4000-8000-000000000010', pg_temp.id('waiting'))
      #>> '{returned,releaseOff}')::boolean is distinct from true
  then
    raise exception 'the returned invoice does not say the setting was turned off';
  end if;
end;
$$;
select pg_temp.issue('38120000-0000-4000-8000-000000000002', 'waiting', 4);
select pg_temp.expect_refusal('a submit after the setting was turned off', $sql$
  select public.submit_invoice('38120000-0000-4000-8000-000000000002', '38120000-0000-4000-8000-000000000010',
    pg_temp.id('blocked'), 2, gen_random_uuid())
$sql$, 'invoice_release_off');

reset role;
rollback;
