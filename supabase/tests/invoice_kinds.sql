-- Anzahlungs- and Abschlagsrechnungen: every invoice has a kind, a plain
-- Rechnung by default; the kind never changes; an instalment names exactly one
-- Auftrag or Projekt; a Stornorechnung and a correction keep the kind; an
-- instalment's page lists every issued instalment of its work; a field worker
-- and another organization read none
-- (migration 20270901090000_issue_anzahlungs_and_abschlagsrechnungen_for_work.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38090000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'kinds-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38090000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'kinds-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38090000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'kinds-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38090000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'kinds-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38090000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Abschlag', '38090000-0000-4000-8000-000000000001', 'KINSQLA'),
('38090000-0000-4000-8000-000000000011', 'Fremde Haustechnik Abschlag', '38090000-0000-4000-8000-000000000004', 'KINSQLB');
insert into public.organization_members (organization_id, user_id, role) values
('38090000-0000-4000-8000-000000000010', '38090000-0000-4000-8000-000000000002', 'buero'),
('38090000-0000-4000-8000-000000000010', '38090000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('38090000-0000-4000-8000-000000000020', '38090000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('38090000-0000-4000-8000-000000000021', '38090000-0000-4000-8000-000000000011',
 'Fremde Hausverwaltung GmbH', 'gewerblich', 'Fremdweg 1, 10117 Berlin');
-- The site's job, a second job that is deleted later, a project, and another organization's job.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38090000-0000-4000-8000-000000000050', '38090000-0000-4000-8000-000000000010', 'Heizung Neubau',
 'K-50', '38090000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38090000-0000-4000-8000-000000000002'),
('38090000-0000-4000-8000-000000000051', '38090000-0000-4000-8000-000000000010', 'Bad Altbau',
 'K-51', '38090000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38090000-0000-4000-8000-000000000002'),
('38090000-0000-4000-8000-000000000059', '38090000-0000-4000-8000-000000000011', 'Fremde Baustelle',
 'K-59', '38090000-0000-4000-8000-000000000021', 'nicht_bearbeitet', '38090000-0000-4000-8000-000000000004');
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('38090000-0000-4000-8000-000000000060', '38090000-0000-4000-8000-000000000010', 'Wohnanlage Lindenhof',
 'KP-60', '38090000-0000-4000-8000-000000000020', '38090000-0000-4000-8000-000000000002');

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

-- Grants: the new create and the readers stay server-only.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role, 'public.create_invoice(uuid,uuid,uuid,uuid,text,uuid,text)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_invoice_with_line_sources(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.list_invoice_page(uuid,text,text,integer,integer)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.guard_invoice_kind()', 'EXECUTE') then
      raise exception '% reaches an invoice kind function', v_role;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.create_invoice(uuid,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.create_invoice(uuid,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.create_invoice(uuid,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
  then
    raise exception 'the earlier create_invoice signature is not kept for the server alone';
  end if;
end;
$$;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role, authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

set local role service_role;

-- A call without the kind, as the earlier release makes it, creates a plain Rechnung.
insert into ids values ('plain', public.create_invoice('38090000-0000-4000-8000-000000000002',
  '38090000-0000-4000-8000-000000000010', gen_random_uuid(), '38090000-0000-4000-8000-000000000020', 'job',
  '38090000-0000-4000-8000-000000000050'));
-- Instalments of the job: two Abschläge, an Anzahlung; one of the project; one of the second job.
insert into ids
select name, public.create_invoice('38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38090000-0000-4000-8000-000000000020', work_kind, work_id, kind)
from (values
  ('anzahlung', 'job', '38090000-0000-4000-8000-000000000050'::uuid, 'anzahlungsrechnung'),
  ('abschlag', 'job', '38090000-0000-4000-8000-000000000050'::uuid, 'abschlagsrechnung'),
  ('abschlag_draft', 'job', '38090000-0000-4000-8000-000000000050'::uuid, 'abschlagsrechnung'),
  ('project_abschlag', 'project', '38090000-0000-4000-8000-000000000060'::uuid, 'abschlagsrechnung'),
  ('other_job', 'job', '38090000-0000-4000-8000-000000000051'::uuid, 'abschlagsrechnung'),
  ('orphan', 'job', '38090000-0000-4000-8000-000000000051'::uuid, 'abschlagsrechnung')
) as cases(name, work_kind, work_id, kind);

do $$
begin
  if (select kind from public.invoices where id = pg_temp.id('plain')) is distinct from 'rechnung'
    or (select kind from public.invoices where id = pg_temp.id('anzahlung')) is distinct from 'anzahlungsrechnung'
    or (select kind from public.invoices where id = pg_temp.id('abschlag')) is distinct from 'abschlagsrechnung'
    or (select project_id from public.invoices where id = pg_temp.id('project_abschlag'))
      is distinct from '38090000-0000-4000-8000-000000000060'::uuid then
    raise exception 'a created invoice does not keep its kind or its work';
  end if;
end;
$$;

-- An instalment without an Auftrag or Projekt, or with a Servicefall, is refused; so is an unknown kind.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('an Abschlag without work', format('select public.create_invoice(%L, %L, gen_random_uuid(), %L, null, null,
    ''abschlagsrechnung'')', '38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
    '38090000-0000-4000-8000-000000000020'), 'invoice_work_required'),
  ('an Anzahlung inserted without work', format('insert into public.invoices (organization_id, client_id,
    recipient_client_id, kind) values (%L, %L, %L, ''anzahlungsrechnung'')', '38090000-0000-4000-8000-000000000010',
    '38090000-0000-4000-8000-000000000020', '38090000-0000-4000-8000-000000000020'), 'invoice_work_required'),
  ('an Abschlag inserted for a Servicefall', format('insert into public.invoices (organization_id, client_id,
    recipient_client_id, service_case_id, kind) values (%L, %L, %L, gen_random_uuid(), ''abschlagsrechnung'')',
    '38090000-0000-4000-8000-000000000010', '38090000-0000-4000-8000-000000000020',
    '38090000-0000-4000-8000-000000000020'), 'invoice_work_required'),
  ('an instalment moved off its work', format('update public.invoices set job_id = null where id = %L',
    pg_temp.id('abschlag')), 'invoice_work_required'),
  ('an unknown kind', format('select public.create_invoice(%L, %L, gen_random_uuid(), %L, ''job'', %L,
    ''schlussrechnung'')', '38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
    '38090000-0000-4000-8000-000000000020', '38090000-0000-4000-8000-000000000050'), 'invalid_input'),
  ('an unknown kind inserted', format('insert into public.invoices (organization_id, client_id,
    recipient_client_id, job_id, kind) values (%L, %L, %L, %L, ''schlussrechnung'')',
    '38090000-0000-4000-8000-000000000010', '38090000-0000-4000-8000-000000000020',
    '38090000-0000-4000-8000-000000000020', '38090000-0000-4000-8000-000000000050'), '23514'),
  ('a field worker''s instalment', format('select public.create_invoice(%L, %L, gen_random_uuid(), %L, ''job'', %L,
    ''abschlagsrechnung'')', '38090000-0000-4000-8000-000000000003', '38090000-0000-4000-8000-000000000010',
    '38090000-0000-4000-8000-000000000020', '38090000-0000-4000-8000-000000000050'), 'not_authorized'),
  ('an instalment for another organization''s job', format('select public.create_invoice(%L, %L, gen_random_uuid(),
    %L, ''job'', %L, ''abschlagsrechnung'')', '38090000-0000-4000-8000-000000000002',
    '38090000-0000-4000-8000-000000000010', '38090000-0000-4000-8000-000000000020',
    '38090000-0000-4000-8000-000000000059'), 'work_not_found')
) as cases(label, statement, refusal);

-- A draft's kind is fixed from its creation.
select pg_temp.expect_refusal('a draft''s kind changed', format(
  'update public.invoices set kind = ''anzahlungsrechnung'' where id = %L', pg_temp.id('abschlag_draft')),
  'invoice_kind_fixed');

-- Fill and issue: one line each, the Berlin day, the series' next number.
create function pg_temp.fill(p_name text) returns integer language sql as $$
  select public.save_invoice_draft('38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 1, gen_random_uuid(),
    '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-30","paymentDueDays":14,"discountDays":null,
      "discountBasisPoints":null,"orderReference":"ANG-2037-014","buyerReference":"","openingText":"",
      "closingText":""}',
    '[{"name":"Abschlag Heizungsverteilung","description":"","quantity":"1","unit":"flat_rate",
       "unitPriceCents":100000,"priceQuantity":1,"taxCategory":"S","taxRateBasisPoints":1900,"netCents":100000}]',
    '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}')
$$;
select pg_temp.fill(name)
from unnest(array['plain', 'anzahlung', 'abschlag', 'abschlag_draft', 'project_abschlag', 'other_job', 'orphan'])
  as name;
create function pg_temp.issue(p_name text) returns jsonb language sql as $$
  select public.issue_invoice('38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
    pg_temp.id(p_name), 2, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{"companyName":"Haustechnik Sonnenberg GmbH"},
    "files":{"logo":null,"stationery_first":null,"stationery_following":null},
    "buyer":{"name":"Hausverwaltung Lindenhof GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117",
    "city":"Berlin","countryCode":"DE"}}}',
    public.get_invoice_settings('38090000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date)
$$;
-- One statement per issue, so each reads the number the one before left.
do $$
declare
  v_name text;
begin
  foreach v_name in array array['plain', 'anzahlung', 'abschlag', 'project_abschlag', 'other_job'] loop
    perform pg_temp.issue(v_name);
  end loop;
end;
$$;

-- An issued invoice keeps its kind, a plain one too.
select pg_temp.expect_refusal(label, format('update public.invoices set kind = %L where id = %L', kind,
  pg_temp.id(name)), 'invoice_kind_fixed')
from (values
  ('an issued Abschlag made a Rechnung', 'abschlag', 'rechnung'),
  ('an issued Rechnung made an Anzahlung', 'plain', 'anzahlungsrechnung')
) as cases(label, name, kind);

-- „Korrigieren“ on the Abschlag: the Stornorechnung and the correction keep its kind and its job.
do $$
declare
  v_answer jsonb := public.cancel_invoice('38090000-0000-4000-8000-000000000002',
    '38090000-0000-4000-8000-000000000010', pg_temp.id('abschlag'), gen_random_uuid(), 'Falscher Betrag', true,
    public.get_invoice_settings('38090000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date);
begin
  insert into ids values ('storno', (v_answer ->> 'stornoId')::uuid), ('correction', (v_answer ->> 'correctionId')::uuid);
  if (select (kind, job_id, status) from public.invoices where id = pg_temp.id('storno'))
      is distinct from ('abschlagsrechnung'::text, '38090000-0000-4000-8000-000000000050'::uuid, 'ausgestellt'::text)
    or (select (kind, job_id, status) from public.invoices where id = pg_temp.id('correction'))
      is distinct from ('abschlagsrechnung'::text, '38090000-0000-4000-8000-000000000050'::uuid, 'entwurf'::text)
    or (select status from public.invoices where id = pg_temp.id('abschlag')) is distinct from 'storniert' then
    raise exception 'a Stornorechnung or correction of an Abschlag lost its kind or work (answer %)', v_answer;
  end if;
end;
$$;

-- The instalment's page lists the job's issued instalments, the cancelled one marked: no draft, no
-- Stornorechnung, no plain Rechnung, no project's or other job's instalment. One transaction issues them
-- all at the same time, so the comparison orders them by id.
do $$
declare
  v_answer jsonb := public.get_invoice_with_line_sources('38090000-0000-4000-8000-000000000010',
    pg_temp.id('abschlag_draft'));
  v_plain jsonb := public.get_invoice_with_line_sources('38090000-0000-4000-8000-000000000010', pg_temp.id('plain'));
  v_project jsonb := public.get_invoice_with_line_sources('38090000-0000-4000-8000-000000000010',
    pg_temp.id('project_abschlag'));
begin
  if v_answer ->> 'kind' is distinct from 'abschlagsrechnung'
    or (select jsonb_agg(jsonb_build_array(entry ->> 'id', entry ->> 'kind', entry ->> 'status',
          entry ->> 'lineNetCents', entry ->> 'grossCents', entry ->> 'issueDate' is not null,
          entry ->> 'invoiceNumber' is not null) order by entry ->> 'id')
        from jsonb_array_elements(v_answer -> 'instalments') entry)
      is distinct from (select jsonb_agg(expected order by expected ->> 0) from (values
        (jsonb_build_array(pg_temp.id('anzahlung'), 'anzahlungsrechnung', 'ausgestellt', '100000', '119000', true,
          true)),
        (jsonb_build_array(pg_temp.id('abschlag'), 'abschlagsrechnung', 'storniert', '100000', '119000', true, true))
      ) as cases(expected))
    or (v_answer ->> 'instalmentCount')::integer is distinct from 2
    or v_answer -> 'lineSources' is distinct from '[null]'::jsonb then
    raise exception 'the job''s instalments read %', v_answer -> 'instalments';
  end if;
  if v_plain ->> 'kind' is distinct from 'rechnung' or v_plain -> 'instalments' is distinct from '[]'::jsonb then
    raise exception 'a plain Rechnung reads % with instalments %', v_plain ->> 'kind', v_plain -> 'instalments';
  end if;
  if (select jsonb_agg(entry ->> 'id') from jsonb_array_elements(v_project -> 'instalments') entry)
      is distinct from jsonb_build_array(pg_temp.id('project_abschlag')) then
    raise exception 'the project''s instalments read %', v_project -> 'instalments';
  end if;
  if public.get_invoice_with_line_sources('38090000-0000-4000-8000-000000000011', pg_temp.id('abschlag')) is not null then
    raise exception 'another organization read an instalment';
  end if;
end;
$$;

-- The list names each row's kind.
do $$
declare
  v_page jsonb := public.list_invoice_page('38090000-0000-4000-8000-000000000010', null, '', 1, 100);
begin
  if (select jsonb_object_agg(entry ->> 'id', entry ->> 'kind') from jsonb_array_elements(v_page -> 'rows') entry
      where (entry ->> 'id')::uuid in (pg_temp.id('plain'), pg_temp.id('anzahlung'), pg_temp.id('storno')))
    is distinct from jsonb_build_object(pg_temp.id('plain'), 'rechnung', pg_temp.id('anzahlung'),
      'anzahlungsrechnung', pg_temp.id('storno'), 'abschlagsrechnung') then
    raise exception 'the list''s kinds read %', v_page -> 'rows';
  end if;
end;
$$;

-- A deleted work clears its instalments' job, as for any invoice: the issued one is still cancelled but
-- not corrected, and the draft is refused at issue.
reset role;
delete from public.jobs where id = '38090000-0000-4000-8000-000000000051';
set local role service_role;
do $$
declare
  v_answer jsonb;
begin
  if (select array_agg((kind, job_id)::text order by id) from public.invoices
      where id in (pg_temp.id('orphan'), pg_temp.id('other_job')))
    is distinct from array['(abschlagsrechnung,)', '(abschlagsrechnung,)'] then
    raise exception 'a deleted job left its instalments %',
      (select jsonb_agg(to_jsonb(invoice)) from public.invoices invoice
       where invoice.id in (pg_temp.id('orphan'), pg_temp.id('other_job')));
  end if;
  -- „Korrigieren“ would open a draft that can never be issued: refused, and the original stays issued.
  begin
    perform public.cancel_invoice('38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
      pg_temp.id('other_job'), gen_random_uuid(), 'Auftrag entfällt', true,
      public.get_invoice_settings('38090000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
      (now() at time zone 'Europe/Berlin')::date);
    raise exception 'a correction of an instalment without its work was not refused';
  exception when others then
    if sqlerrm is distinct from 'invoice_work_required' then raise; end if;
  end;
  if (select status from public.invoices where id = pg_temp.id('other_job')) is distinct from 'ausgestellt' then
    raise exception 'a refused correction changed the original';
  end if;
  v_answer := public.cancel_invoice('38090000-0000-4000-8000-000000000002', '38090000-0000-4000-8000-000000000010',
    pg_temp.id('other_job'), gen_random_uuid(), 'Auftrag entfällt', false,
    public.get_invoice_settings('38090000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
    (now() at time zone 'Europe/Berlin')::date);
  if (select status from public.invoices where id = pg_temp.id('other_job')) is distinct from 'storniert'
    or (select (kind, job_id, status)::text from public.invoices where id = (v_answer ->> 'stornoId')::uuid)
      is distinct from '(abschlagsrechnung,,ausgestellt)' then
    raise exception 'an instalment of a deleted job was not cancelled (answer %)', v_answer;
  end if;
end;
$$;
select pg_temp.expect_refusal('an instalment without its work issued',
  format('select pg_temp.issue(%L)', 'orphan'), 'invoice_work_required');
reset role;

-- A signed-in session: the office sees its instalments; a field worker and another organization none.
create function pg_temp.instalments_seen_by(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.invoices where kind <> 'rechnung';
  execute 'reset role';
  return v_count;
end;
$$;
do $$
begin
  -- Anzahlung, Abschlag with its Stornorechnung and correction, the draft, the project's, and the deleted
  -- job's two with the Stornorechnung of the issued one.
  if pg_temp.instalments_seen_by('38090000-0000-4000-8000-000000000002') is distinct from 9::bigint
    or pg_temp.instalments_seen_by('38090000-0000-4000-8000-000000000003') is distinct from 0::bigint
    or pg_temp.instalments_seen_by('38090000-0000-4000-8000-000000000004') is distinct from 0::bigint then
    raise exception 'an instalment read crossed a role or an organization';
  end if;
end;
$$;

rollback;
