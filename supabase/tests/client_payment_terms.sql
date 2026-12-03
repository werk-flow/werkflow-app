-- A customer's own Zahlungsziel and Skonto start its invoice drafts
-- (migration 20270902100000_start_invoice_drafts_with_the_customers_payment_terms.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38270000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'terms-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38270000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'terms-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38270000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'terms-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38270000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'terms-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38270000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Zahlungen', '38270000-0000-4000-8000-000000000001', 'PAYTRMA'),
('38270000-0000-4000-8000-000000000011', 'Fremde Haustechnik Zahlungen', '38270000-0000-4000-8000-000000000004', 'PAYTRMB');
insert into public.organization_members (organization_id, user_id, role) values
('38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000002', 'buero'),
('38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000003', 'employee');

-- 20: the customer, 21: its Hausverwaltung, 22: archived, 29: another organization's.
insert into public.clients (id, organization_id, name, client_type, address, archived_at) values
('38270000-0000-4000-8000-000000000020', '38270000-0000-4000-8000-000000000010',
 'Erika Musterfrau', 'privat', 'Lindenstraße 5, 10115 Berlin', null),
('38270000-0000-4000-8000-000000000021', '38270000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin', null),
('38270000-0000-4000-8000-000000000022', '38270000-0000-4000-8000-000000000010',
 'Alte Kundin', 'privat', null, now()),
('38270000-0000-4000-8000-000000000029', '38270000-0000-4000-8000-000000000011',
 'Fremde Kundin', 'privat', null, null);
-- 50: the customer's job, billed to its Hausverwaltung (E10).
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38270000-0000-4000-8000-000000000050', '38270000-0000-4000-8000-000000000010', 'Heizung tauschen',
 'Z-80', '38270000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38270000-0000-4000-8000-000000000002');
select app_private.record_work_billing_parties('38270000-0000-4000-8000-000000000010', 'job',
  '38270000-0000-4000-8000-000000000050', '38270000-0000-4000-8000-000000000020',
  '38270000-0000-4000-8000-000000000021', 'buero', '38270000-0000-4000-8000-000000000002');
-- The organization's terms: 21 days, 2 % Skonto in 7 days.
insert into public.invoice_settings (organization_id, payment_due_days, discount_days, discount_basis_points)
values ('38270000-0000-4000-8000-000000000010', 21, 7, 200);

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

-- The terms of an invoice, for a NULL-safe comparison.
create function pg_temp.draft_terms(p_attempt_key uuid) returns integer[]
language sql as $$
  select array[invoice.payment_due_days, invoice.discount_days, invoice.discount_basis_points]
  from public.invoices invoice
  join public.invoice_events event on event.invoice_id = invoice.id
  where event.attempt_key = p_attempt_key
    and invoice.organization_id = '38270000-0000-4000-8000-000000000010';
$$;
grant execute on function pg_temp.draft_terms(uuid) to service_role;

-- No signed-in role, the field worker included, reads or writes a customer's terms or calls a function of them.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_role, 'public.client_payment_terms', 'SELECT')
      or has_table_privilege(v_role, 'public.client_payment_terms', 'INSERT')
      or has_table_privilege(v_role, 'public.client_payment_terms', 'UPDATE')
      or has_table_privilege(v_role, 'public.client_payment_terms', 'DELETE') then
      raise exception '% holds a privilege on client_payment_terms', v_role;
    end if;
    if has_function_privilege(v_role, 'public.get_client_payment_terms(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.save_client_payment_terms(uuid,uuid,uuid,integer,jsonb)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.client_payment_terms(uuid,uuid)', 'EXECUTE') then
      raise exception '% can execute a payment terms function', v_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.client_payment_terms', 'DELETE') then
    raise exception 'service_role can delete a customer''s terms and their last change';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_payment_terms'::regclass) then
    raise exception 'client_payment_terms runs without RLS';
  end if;
end;
$$;

set local role service_role;

-- A field worker, an outsider, another organization's customer and an archived customer are refused.
select pg_temp.expect_refusal('an employee saving terms', $sql$
  select public.save_client_payment_terms('38270000-0000-4000-8000-000000000003',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 0,
    '{"paymentDueDays": 30, "discountDays": null, "discountBasisPoints": null}')
$sql$, 'not_authorized');
select pg_temp.expect_refusal('another organization''s admin saving terms', $sql$
  select public.save_client_payment_terms('38270000-0000-4000-8000-000000000004',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 0,
    '{"paymentDueDays": 30, "discountDays": null, "discountBasisPoints": null}')
$sql$, 'not_authorized');
select pg_temp.expect_refusal('saving terms of another organization''s customer', $sql$
  select public.save_client_payment_terms('38270000-0000-4000-8000-000000000002',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000029', 0,
    '{"paymentDueDays": 30, "discountDays": null, "discountBasisPoints": null}')
$sql$, 'client_not_found');
select pg_temp.expect_refusal('reading terms of another organization''s customer', $sql$
  select public.get_client_payment_terms('38270000-0000-4000-8000-000000000010',
    '38270000-0000-4000-8000-000000000029')
$sql$, 'client_not_found');
select pg_temp.expect_refusal('saving terms of an archived customer', $sql$
  select public.save_client_payment_terms('38270000-0000-4000-8000-000000000002',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000022', 0,
    '{"paymentDueDays": 30, "discountDays": null, "discountBasisPoints": null}')
$sql$, 'client_archived');
select pg_temp.expect_refusal('a Skonto longer than the Zahlungsziel', $sql$
  select public.save_client_payment_terms('38270000-0000-4000-8000-000000000002',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 0,
    '{"paymentDueDays": 10, "discountDays": 14, "discountBasisPoints": 200}')
$sql$, '23514');
do $$
begin
  if exists (select 1 from public.client_payment_terms terms
    where terms.organization_id in ('38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000011'))
  then
    raise exception 'a refused save stored terms';
  end if;
end;
$$;

-- Without own terms, a draft to the customer takes the organization's.
select public.create_invoice('38270000-0000-4000-8000-000000000002', '38270000-0000-4000-8000-000000000010',
  '38270000-0000-4000-8000-000000000101', '38270000-0000-4000-8000-000000000020', null, null, 'rechnung');
do $$
declare
  v_read jsonb := public.get_client_payment_terms('38270000-0000-4000-8000-000000000010',
    '38270000-0000-4000-8000-000000000020');
begin
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000101') is distinct from array[21, 7, 200] then
    raise exception 'a draft without own terms took %, not the organization''s',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000101');
  end if;
  if v_read is distinct from jsonb_build_object('version', 0, 'own', null,
    'organization', jsonb_build_object('paymentDueDays', 21, 'discountDays', 7, 'discountBasisPoints', 200),
    'applying', jsonb_build_object('paymentDueDays', 21, 'discountDays', 7, 'discountBasisPoints', 200))
  then
    raise exception 'a customer without own terms reads %', v_read;
  end if;
end;
$$;

-- Büro sets the customer's own terms; the save touches the customer's row for open pages and keeps who saved.
select public.save_client_payment_terms('38270000-0000-4000-8000-000000000002',
  '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 0,
  '{"paymentDueDays": 30, "discountDays": 10, "discountBasisPoints": 300}');
do $$
declare
  v_terms public.client_payment_terms;
  v_read jsonb := public.get_client_payment_terms('38270000-0000-4000-8000-000000000010',
    '38270000-0000-4000-8000-000000000020');
begin
  select * into v_terms from public.client_payment_terms terms
  where terms.organization_id = '38270000-0000-4000-8000-000000000010'
    and terms.client_id = '38270000-0000-4000-8000-000000000020';
  if v_terms.version is distinct from 1
    or v_terms.updated_by is distinct from '38270000-0000-4000-8000-000000000002'::uuid then
    raise exception 'the saved terms are %', to_jsonb(v_terms);
  end if;
  if v_read -> 'own' is distinct from
      jsonb_build_object('paymentDueDays', 30, 'discountDays', 10, 'discountBasisPoints', 300)
    or v_read -> 'applying' is distinct from v_read -> 'own' then
    raise exception 'a customer with own terms reads %', v_read;
  end if;
end;
$$;

-- A press repeated after a lost answer answers the saved version; an older form is refused.
do $$
declare
  v_again jsonb := public.save_client_payment_terms('38270000-0000-4000-8000-000000000002',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 0,
    '{"paymentDueDays": 30, "discountDays": 10, "discountBasisPoints": 300}');
begin
  if (v_again ->> 'version')::integer is distinct from 1 then
    raise exception 'a repeated press answered %', v_again;
  end if;
end;
$$;
select pg_temp.expect_refusal('a save from an older form', $sql$
  select public.save_client_payment_terms('38270000-0000-4000-8000-000000000001',
    '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 0,
    '{"paymentDueDays": 60, "discountDays": null, "discountBasisPoints": null}')
$sql$, 'stale_version');

-- A new draft to the customer takes its own terms; the earlier draft keeps the organization's.
select public.create_invoice('38270000-0000-4000-8000-000000000001', '38270000-0000-4000-8000-000000000010',
  '38270000-0000-4000-8000-000000000102', '38270000-0000-4000-8000-000000000020', null, null, 'rechnung');
do $$
begin
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000102') is distinct from array[30, 10, 300] then
    raise exception 'a draft to a customer with own terms took %',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000102');
  end if;
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000101') is distinct from array[21, 7, 200] then
    raise exception 'an existing draft changed its terms to %',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000101');
  end if;
end;
$$;

-- A draft for the job goes to the Hausverwaltung: without own terms it takes the organization's, not the
-- customer's; with own terms, the Hausverwaltung's.
select public.create_invoice('38270000-0000-4000-8000-000000000002', '38270000-0000-4000-8000-000000000010',
  '38270000-0000-4000-8000-000000000103', '38270000-0000-4000-8000-000000000020', 'job',
  '38270000-0000-4000-8000-000000000050', 'rechnung');
select public.save_client_payment_terms('38270000-0000-4000-8000-000000000002',
  '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000021', 0,
  '{"paymentDueDays": 45, "discountDays": null, "discountBasisPoints": null}');
select public.create_invoice('38270000-0000-4000-8000-000000000002', '38270000-0000-4000-8000-000000000010',
  '38270000-0000-4000-8000-000000000104', '38270000-0000-4000-8000-000000000020', 'job',
  '38270000-0000-4000-8000-000000000050', 'abschlagsrechnung');
do $$
begin
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000103') is distinct from array[21, 7, 200] then
    raise exception 'a draft to a Rechnungsempfänger without own terms took %',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000103');
  end if;
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000104') is distinct from array[45, null, null] then
    raise exception 'a draft to a Rechnungsempfänger with own terms took %',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000104');
  end if;
end;
$$;

-- „Wie in den Einstellungen“ again: the next draft takes the organization's, and the row keeps the change.
select public.save_client_payment_terms('38270000-0000-4000-8000-000000000001',
  '38270000-0000-4000-8000-000000000010', '38270000-0000-4000-8000-000000000020', 1, null);
select public.create_invoice('38270000-0000-4000-8000-000000000002', '38270000-0000-4000-8000-000000000010',
  '38270000-0000-4000-8000-000000000105', '38270000-0000-4000-8000-000000000020', null, null, 'rechnung');
do $$
declare
  v_read jsonb := public.get_client_payment_terms('38270000-0000-4000-8000-000000000010',
    '38270000-0000-4000-8000-000000000020');
begin
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000105') is distinct from array[21, 7, 200] then
    raise exception 'a draft after „wie in den Einstellungen“ took %',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000105');
  end if;
  if (v_read ->> 'version')::integer is distinct from 2 or v_read -> 'own' is distinct from 'null'::jsonb then
    raise exception 'a customer back on the organization''s terms reads %', v_read;
  end if;
  if not exists (select 1 from public.client_payment_terms terms
    where terms.organization_id = '38270000-0000-4000-8000-000000000010'
      and terms.client_id = '38270000-0000-4000-8000-000000000020'
      and terms.updated_by = '38270000-0000-4000-8000-000000000001')
  then
    raise exception 'the change back keeps no actor';
  end if;
end;
$$;

-- The draft of 102 still has the customer's terms of its day.
do $$
begin
  if pg_temp.draft_terms('38270000-0000-4000-8000-000000000102') is distinct from array[30, 10, 300] then
    raise exception 'a draft followed the customer''s later change to %',
      pg_temp.draft_terms('38270000-0000-4000-8000-000000000102');
  end if;
end;
$$;

rollback;
