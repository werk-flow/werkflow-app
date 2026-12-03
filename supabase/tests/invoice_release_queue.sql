-- The Admin's release list reads every submitted draft of its own
-- organization, oldest submission first, and nothing else; a press reads
-- which invoices its own attempt keys issued (migration
-- 20271004090000_list_the_invoices_waiting_for_release.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38130000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'queue-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38130000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'queue-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38130000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'queue-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38130000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Liste', '38130000-0000-4000-8000-000000000001', 'RELQUEA'),
('38130000-0000-4000-8000-000000000011', 'Fremde Haustechnik Liste', '38130000-0000-4000-8000-000000000004', 'RELQUEB');
insert into public.organization_members (organization_id, user_id, role) values
('38130000-0000-4000-8000-000000000010', '38130000-0000-4000-8000-000000000002', 'buero');
insert into public.clients (id, organization_id, name, client_type, address) values
('38130000-0000-4000-8000-000000000020', '38130000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('38130000-0000-4000-8000-000000000021', '38130000-0000-4000-8000-000000000011',
 'Erika Musterfrau', 'privat', 'Ringstraße 2, 10115 Berlin');

-- Server-only, as every invoice reader.
do $$
begin
  if has_function_privilege('anon', 'public.list_submitted_invoices(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.list_submitted_invoices(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.list_invoice_issue_attempts(uuid,uuid,uuid[])', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.list_invoice_issue_attempts(uuid,uuid,uuid[])', 'EXECUTE')
  then
    raise exception 'a browser role reaches the release list';
  end if;
end;
$$;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role;

set local role service_role;

-- Five complete drafts of the organization by Büro, one of the other organization by its Admin.
insert into ids
select name, public.create_invoice('38130000-0000-4000-8000-000000000002', '38130000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38130000-0000-4000-8000-000000000020', null, null)
from unnest(array['first', 'second', 'draft', 'issued', 'returned']) name;
insert into ids values ('foreign', public.create_invoice('38130000-0000-4000-8000-000000000004',
  '38130000-0000-4000-8000-000000000011', gen_random_uuid(), '38130000-0000-4000-8000-000000000021', null, null));
select public.save_invoice_draft(
  case name when 'foreign' then '38130000-0000-4000-8000-000000000004'::uuid
    else '38130000-0000-4000-8000-000000000002'::uuid end,
  case name when 'foreign' then '38130000-0000-4000-8000-000000000011'::uuid
    else '38130000-0000-4000-8000-000000000010'::uuid end,
  pg_temp.id(name), 1, gen_random_uuid(),
  '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-02","paymentDueDays":14,"discountDays":null,
    "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
  '[{"name":"Monteurstunde","description":"","quantity":"1.5","unit":"hour","unitPriceCents":7200,
     "priceQuantity":1,"taxCategory":"S","taxRateBasisPoints":1900,"netCents":10800}]',
  '{"lineNetCents":10800,"taxCents":2052,"grossCents":12852}')
from ids;

select public.set_invoice_release_required('38130000-0000-4000-8000-000000000001',
  '38130000-0000-4000-8000-000000000010', true);
select public.set_invoice_release_required('38130000-0000-4000-8000-000000000004',
  '38130000-0000-4000-8000-000000000011', true);
select public.submit_invoice(
  case name when 'foreign' then '38130000-0000-4000-8000-000000000004'::uuid
    else '38130000-0000-4000-8000-000000000002'::uuid end,
  case name when 'foreign' then '38130000-0000-4000-8000-000000000011'::uuid
    else '38130000-0000-4000-8000-000000000010'::uuid end,
  pg_temp.id(name), 2, gen_random_uuid())
from unnest(array['second', 'first', 'issued', 'returned', 'foreign']) name;

-- The Admin releases one and returns one: neither waits any more.
select public.issue_invoice('38130000-0000-4000-8000-000000000001', '38130000-0000-4000-8000-000000000010',
  pg_temp.id('issued'), 3, '38130000-0000-4000-8000-0000000000a1',
  '{"organizationName":"Haustechnik Sonnenberg","profile":{"companyName":"Haustechnik Sonnenberg GmbH"},
    "files":{"logo":null,"stationery_first":null,"stationery_following":null},
    "buyer":{"name":"Hausverwaltung Lindenhof GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117",
             "city":"Berlin","countryCode":"DE"}}}',
  public.get_invoice_settings('38130000-0000-4000-8000-000000000010') ->> 'nextInvoiceNumber',
  (clock_timestamp() at time zone 'Europe/Berlin')::date);
select public.return_invoice('38130000-0000-4000-8000-000000000001', '38130000-0000-4000-8000-000000000010',
  pg_temp.id('returned'), 3, gen_random_uuid(), 'Bitte prüfen');

-- 'first' was submitted an hour before 'second'; one transaction gives both the same instant otherwise.
reset role;
set local session_replication_role = replica;
update public.invoices set submitted_at = submitted_at - interval '1 hour' where id = pg_temp.id('first');
set local session_replication_role = origin;
set local role service_role;

do $$
declare
  v_listed jsonb := (
    select jsonb_agg(jsonb_build_object('id', listed.id, 'version', listed.version, 'by', listed.submitted_by_name))
    from public.list_submitted_invoices('38130000-0000-4000-8000-000000000010') listed);
begin
  if v_listed is distinct from jsonb_build_array(
    jsonb_build_object('id', pg_temp.id('first'), 'version', 3, 'by', 'Max Mustermann'),
    jsonb_build_object('id', pg_temp.id('second'), 'version', 3, 'by', 'Max Mustermann'))
  then
    raise exception 'the release list reads % instead of the two waiting drafts, oldest submission first', v_listed;
  end if;
  if (select count(*) from public.list_submitted_invoices('38130000-0000-4000-8000-000000000011')) <> 1
    or exists (select 1 from public.list_submitted_invoices('38130000-0000-4000-8000-000000000011') listed
      where listed.id <> pg_temp.id('foreign'))
  then
    raise exception 'the release list crossed an organization';
  end if;
end;
$$;

-- A press names the invoices its own keys issued, and nothing another actor, key or organization did.
do $$
declare
  v_keys constant uuid[] := array['38130000-0000-4000-8000-0000000000a1', '38130000-0000-4000-8000-0000000000a2']::uuid[];
begin
  if (select jsonb_agg(jsonb_build_object('invoice', attempt.invoice_id, 'key', attempt.attempt_key))
      from public.list_invoice_issue_attempts('38130000-0000-4000-8000-000000000010',
        '38130000-0000-4000-8000-000000000001', v_keys) attempt)
    is distinct from jsonb_build_array(jsonb_build_object('invoice', pg_temp.id('issued'),
      'key', '38130000-0000-4000-8000-0000000000a1'))
  then
    raise exception 'the press''s own issue was not named';
  end if;
  if exists (select 1 from public.list_invoice_issue_attempts('38130000-0000-4000-8000-000000000010',
      '38130000-0000-4000-8000-000000000002', v_keys))
    or exists (select 1 from public.list_invoice_issue_attempts('38130000-0000-4000-8000-000000000011',
      '38130000-0000-4000-8000-000000000001', v_keys))
    or exists (select 1 from public.list_invoice_issue_attempts('38130000-0000-4000-8000-000000000010',
      '38130000-0000-4000-8000-000000000001', array['38130000-0000-4000-8000-0000000000a2']::uuid[]))
  then
    raise exception 'another actor, organization or key named the issue';
  end if;
end;
$$;

rollback;
