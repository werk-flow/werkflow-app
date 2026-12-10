-- „Annahme erfassen“ attaches the signed copy or the customer's email as a
-- document linked to the offer and its customer only, filed in the ten-year
-- class (migration 20271001100000_attach_a_signed_copy_to_an_offer_acceptance.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38625000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'copy-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38625000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'copy-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38625000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'copy-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38625000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'copy-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38625000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Beleg', '38625000-0000-4000-8000-000000000001', 'OFFCOPY'),
('38625000-0000-4000-8000-000000000011', 'Fremde Haustechnik Beleg', '38625000-0000-4000-8000-000000000004', 'OFFCOPO');
insert into public.organization_members (organization_id, user_id, role) values
('38625000-0000-4000-8000-000000000010', '38625000-0000-4000-8000-000000000002', 'buero'),
('38625000-0000-4000-8000-000000000010', '38625000-0000-4000-8000-000000000003', 'employee');

insert into public.clients (id, organization_id, name, client_type, address) values
('38625000-0000-4000-8000-000000000020', '38625000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- The employee works on a job of the same customer.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38625000-0000-4000-8000-000000000050', '38625000-0000-4000-8000-000000000010', 'Heizung tauschen',
 'B-625', '38625000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38625000-0000-4000-8000-000000000002');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('38625000-0000-4000-8000-000000000010', '38625000-0000-4000-8000-000000000050',
 '38625000-0000-4000-8000-000000000003', '38625000-0000-4000-8000-000000000002');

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

create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from ids where name = p_name;
$$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

-- Revision 1 of an offer: one Montagepauschale of 800,00 € net, sent by Büro as version 2.
create function pg_temp.sent_offer(p_name text) returns uuid language plpgsql as $$
declare
  v_offer uuid := public.create_offer('38625000-0000-4000-8000-000000000002',
    '38625000-0000-4000-8000-000000000010', gen_random_uuid(), p_name, '38625000-0000-4000-8000-000000000020',
    null, null, null, null);
  v_document uuid := gen_random_uuid();
begin
  perform public.save_offer_content('38625000-0000-4000-8000-000000000002',
    '38625000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
      jsonb_build_object('kind', 'free', 'name', 'Montagepauschale', 'description', '', 'quantity', '1',
        'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000, 'priceQuantity', 1,
        'taxRateBasisPoints', 1900, 'amountCents', 80000, 'positionType', '{"kind": "normal"}'::jsonb)))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
  perform public.send_offer('38625000-0000-4000-8000-000000000002', '38625000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}',
    v_document, '38625000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf',
    'Angebot ' || p_name || '.pdf', 2048, repeat('c', 64));
  insert into ids values (p_name, v_offer);
  return v_offer;
end;
$$;
grant execute on function pg_temp.sent_offer(text) to service_role;

-- The document the server stored under its own id, in p_organization's key space.
create function pg_temp.document(p_id uuid, p_organization uuid default '38625000-0000-4000-8000-000000000010')
returns jsonb language sql as $$
  select jsonb_build_object('documentId', p_id,
    'storagePath', p_organization || '/' || p_id || '/38625000-0000-4000-8000-000000000002/'
      || p_id || '-Annahme Lindenhof.pdf',
    'fileName', 'Annahme Lindenhof.pdf', 'mimeType', 'application/pdf', 'sizeBytes', 4096);
$$;
grant execute on function pg_temp.document(uuid, uuid) to service_role;

-- An Annahme of revision 1 at version 2 with p_document.
create function pg_temp.accept(
  p_offer uuid, p_key uuid, p_document jsonb,
  p_actor uuid default '38625000-0000-4000-8000-000000000002',
  p_organization uuid default '38625000-0000-4000-8000-000000000010'
) returns jsonb language sql as $$
  select public.accept_offer_with_document(p_actor, p_organization, p_offer, 2, p_key, 1, 'Erika Musterfrau',
    (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '', '{}',
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}', p_document);
$$;
grant execute on function pg_temp.accept(uuid, uuid, jsonb, uuid, uuid) to service_role;

set local role service_role;
select pg_temp.sent_offer(name) from unnest(array['attached', 'plain', 'refused']) name;

-- Büro attaches the signed copy: the Annahme and its document commit together. The document is
-- a filed contract of the ten-year class, dated the day of the Annahme, linked to the offer and
-- its customer and to nothing else, and the offer page names it.
do $$
declare
  v_answer jsonb := pg_temp.accept(pg_temp.id('attached'), '38625000-0000-4000-8000-000000000101',
    pg_temp.document('38625000-0000-4000-8000-000000000301'));
  v_document public.documents;
  v_decisions jsonb;
begin
  if v_answer ->> 'replay' is distinct from 'false' then
    raise exception 'the Annahme with a document answered %', v_answer;
  end if;
  select * into v_document from public.documents
  where organization_id = '38625000-0000-4000-8000-000000000010' and id = '38625000-0000-4000-8000-000000000301';
  if v_document.category is distinct from 'contract'
    or v_document.retention_class is distinct from 'ten_years'
    or v_document.filed_at is null
    or v_document.document_date is distinct from (now() at time zone 'Europe/Berlin')::date
    or v_document.display_name is distinct from 'Annahme Lindenhof.pdf'
    or v_document.folder_id is not null
    or v_document.uploaded_by is distinct from '38625000-0000-4000-8000-000000000002' then
    raise exception 'the attached document was registered as %', to_jsonb(v_document);
  end if;
  if (select jsonb_agg(jsonb_build_object('offer', link.offer_id, 'client', link.client_id)
        order by link.offer_id nulls last)
      from public.document_links link where link.document_id = v_document.id)
    is distinct from jsonb_build_array(
      jsonb_build_object('offer', pg_temp.id('attached'), 'client', null),
      jsonb_build_object('offer', null, 'client', '38625000-0000-4000-8000-000000000020')) then
    raise exception 'the attached document is linked to more than its offer and customer';
  end if;
  if not exists (
    select 1 from public.offer_acceptance_documents attached
    join public.offer_acceptances acceptance on acceptance.id = attached.acceptance_id
    where attached.document_id = v_document.id and acceptance.id::text = v_answer ->> 'acceptanceId'
  ) then
    raise exception 'the Annahme does not name its document';
  end if;
  v_decisions := public.get_offer_decisions('38625000-0000-4000-8000-000000000010', pg_temp.id('attached'));
  if v_decisions #> '{acceptances,0,document}' is distinct from
    jsonb_build_object('id', v_document.id, 'name', 'Annahme Lindenhof.pdf') then
    raise exception 'the offer page reads the Annahme''s document as %', v_decisions #> '{acceptances,0,document}';
  end if;
end;
$$;

-- A repeated press answers the first Annahme and registers no second document.
do $$
begin
  if pg_temp.accept(pg_temp.id('attached'), '38625000-0000-4000-8000-000000000101',
      pg_temp.document('38625000-0000-4000-8000-000000000301')) ->> 'replay' is distinct from 'true'
    or pg_temp.accept(pg_temp.id('attached'), '38625000-0000-4000-8000-000000000101', null)
      ->> 'replay' is distinct from 'true'
    or exists (select 1 from public.documents where id = '38625000-0000-4000-8000-000000000302') then
    raise exception 'a repeated Annahme registered its document';
  end if;
end;
$$;

select pg_temp.expect_refusal('a repeated Annahme with a different document',
  format('select pg_temp.accept(%L, %L, pg_temp.document(%L))', pg_temp.id('attached'),
    '38625000-0000-4000-8000-000000000101', '38625000-0000-4000-8000-000000000302'), 'attempt_changed');

-- An Annahme without a document stays valid and names none.
do $$
begin
  perform pg_temp.accept(pg_temp.id('plain'), '38625000-0000-4000-8000-000000000102', null);
  if (select status from public.offers where id = pg_temp.id('plain')) is distinct from 'angenommen'
    or public.get_offer_decisions('38625000-0000-4000-8000-000000000010', pg_temp.id('plain'))
      #> '{acceptances,0,document}' is distinct from 'null'::jsonb then
    raise exception 'an Annahme without a document was not recorded as one';
  end if;
end;
$$;

-- The employee, another organization's admin, a key outside the organization or the
-- document's own id, and a file without a name are refused, and leave neither the Annahme
-- nor the document behind.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('the employee attaches a document', format('select pg_temp.accept(%L, gen_random_uuid(), pg_temp.document(%L), %L)',
    pg_temp.id('refused'), '38625000-0000-4000-8000-000000000303', '38625000-0000-4000-8000-000000000003'),
    'not_authorized'),
  ('another organization attaches to this offer', format(
    'select pg_temp.accept(%L, gen_random_uuid(), pg_temp.document(%L, %L), %L, %L)',
    pg_temp.id('refused'), '38625000-0000-4000-8000-000000000303', '38625000-0000-4000-8000-000000000011',
    '38625000-0000-4000-8000-000000000004', '38625000-0000-4000-8000-000000000011'), 'offer_not_found'),
  ('a key of another organization', format('select pg_temp.accept(%L, gen_random_uuid(), pg_temp.document(%L, %L))',
    pg_temp.id('refused'), '38625000-0000-4000-8000-000000000303', '38625000-0000-4000-8000-000000000011'),
    'invalid_input'),
  ('a key of another document', format(
    'select pg_temp.accept(%L, gen_random_uuid(), jsonb_set(pg_temp.document(%L), ''{documentId}'', to_jsonb(%L::text)))',
    pg_temp.id('refused'), '38625000-0000-4000-8000-000000000303', '38625000-0000-4000-8000-000000000304'),
    'invalid_input'),
  ('a file without a name', format(
    'select pg_temp.accept(%L, gen_random_uuid(), jsonb_set(pg_temp.document(%L), ''{fileName}'', ''" "''))',
    pg_temp.id('refused'), '38625000-0000-4000-8000-000000000303'), 'invalid_input')
) as cases(label, statement, refusal);
do $$
begin
  if exists (select 1 from public.offer_acceptances where offer_id = pg_temp.id('refused'))
    or exists (select 1 from public.documents
      where id in ('38625000-0000-4000-8000-000000000303', '38625000-0000-4000-8000-000000000304')) then
    raise exception 'a refused Annahme left its Annahme or document behind';
  end if;
end;
$$;

-- The document and a library copy of it are never linked to a job, and the link to the
-- Annahme is never changed or deleted.
reset role;
insert into public.documents (
  id, organization_id, storage_path, original_file_name, display_name, category, size_bytes, uploaded_by,
  copied_from_document_id, metadata
)
select '38625000-0000-4000-8000-000000000320', '38625000-0000-4000-8000-000000000010',
  '38625000-0000-4000-8000-000000000010/38625000-0000-4000-8000-000000000320/Kopie.pdf', 'Kopie.pdf',
  'Kopie von Annahme Lindenhof.pdf', 'contract', 4096, '38625000-0000-4000-8000-000000000002', null,
  attached.metadata
from public.documents attached
where attached.organization_id = '38625000-0000-4000-8000-000000000010'
  and attached.id = '38625000-0000-4000-8000-000000000301';
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('link the document to a job', format(
    'select public.update_document_links(%L, %L, %L, null, %L, null, null, null, null, null, null)',
    '38625000-0000-4000-8000-000000000002', '38625000-0000-4000-8000-000000000010',
    '38625000-0000-4000-8000-000000000301', '{38625000-0000-4000-8000-000000000050}'), 'document_is_offer_original'),
  ('insert a job link directly', $direct$insert into public.document_links
    (organization_id, document_id, job_id, created_by) values ('38625000-0000-4000-8000-000000000010',
    '38625000-0000-4000-8000-000000000301', '38625000-0000-4000-8000-000000000050',
    '38625000-0000-4000-8000-000000000002')$direct$, 'document_is_offer_original'),
  ('link a library copy to a job', $direct$insert into public.document_links
    (organization_id, document_id, job_id, created_by) values ('38625000-0000-4000-8000-000000000010',
    '38625000-0000-4000-8000-000000000320', '38625000-0000-4000-8000-000000000050',
    '38625000-0000-4000-8000-000000000002')$direct$, 'document_is_offer_original'),
  ('turn the customer link to a job', $direct$update public.document_links
    set client_id = null, job_id = '38625000-0000-4000-8000-000000000050'
    where document_id = '38625000-0000-4000-8000-000000000301' and client_id is not null$direct$,
    'document_is_offer_original'),
  ('delete the document', 'delete from public.documents where id = ''38625000-0000-4000-8000-000000000301''',
    'document_filed'),
  ('point the Annahme at another document', $direct$update public.offer_acceptance_documents
    set document_id = '38625000-0000-4000-8000-000000000320'
    where organization_id = '38625000-0000-4000-8000-000000000010'
      and document_id = '38625000-0000-4000-8000-000000000301'$direct$, 'event_ledger_history_immutable'),
  ('remove the Annahme''s document', $direct$delete from public.offer_acceptance_documents
    where organization_id = '38625000-0000-4000-8000-000000000010'
      and document_id = '38625000-0000-4000-8000-000000000301'$direct$,
    'event_ledger_history_immutable')
) as cases(label, statement, refusal);

-- The employee assigned to a job of the same customer neither reads the document nor gets
-- access to its bytes; no signed-in role reads the table or runs the function.
create function pg_temp.document_seen_by(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.documents
  where organization_id = '38625000-0000-4000-8000-000000000010' and id = '38625000-0000-4000-8000-000000000301';
  perform pg_temp.expect_refusal('read an Annahme''s document row',
    'select count(*) from public.offer_acceptance_documents', '42501');
  execute 'reset role';
  return v_count;
end;
$$;
do $$
declare
  v_role text;
begin
  if pg_temp.document_seen_by('38625000-0000-4000-8000-000000000003') is distinct from 0::bigint
    or pg_temp.document_seen_by('38625000-0000-4000-8000-000000000004') is distinct from 0::bigint
    or pg_temp.document_seen_by('38625000-0000-4000-8000-000000000002') is distinct from 1::bigint then
    raise exception 'the attached document reached a field worker or another organization, or not the office';
  end if;
  if app_private.can_access_document('38625000-0000-4000-8000-000000000301', '38625000-0000-4000-8000-000000000003') then
    raise exception 'the employee on the customer''s job may access the attached document';
  end if;
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role, 'public.accept_offer_with_document(uuid,uuid,uuid,integer,uuid,integer,text,date,text,text,text[],jsonb,jsonb)', 'EXECUTE')
      or has_table_privilege(v_role, 'public.offer_acceptance_documents', 'SELECT') then
      raise exception '% reaches the Annahme''s documents', v_role;
    end if;
  end loop;
end;
$$;

rollback;
