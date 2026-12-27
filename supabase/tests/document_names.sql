-- A document whose name is taken gets a free number inside the write
-- (werk-flow/werkflow-planning#1303, migration
-- 20271222120031_number_a_taken_document_name_in_the_write.sql). An upload, a
-- move, a copy, a restore and a protected personnel document all store the
-- wished name, or a free `name (n)`. The rows read stay few in a folder with
-- 12,000 documents of one name. Another refusal keeps its answer.
-- document_names_concurrency.sql proves two uploads at once.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('13030000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'document-names-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('13030000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'document-names-outsider@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('13030000-0000-4000-8000-000000000010', 'Document names SQL', '13030000-0000-4000-8000-000000000001', 'DOCNAMEA'),
('13030000-0000-4000-8000-000000000011', 'Document names SQL other', '13030000-0000-4000-8000-000000000002', 'DOCNAMEB');
insert into public.employee_records (id, organization_id) values
('13030000-0000-4000-8000-000000000020', '13030000-0000-4000-8000-000000000010'),
('13030000-0000-4000-8000-000000000021', '13030000-0000-4000-8000-000000000010');
insert into public.document_folders (id, organization_id, name, created_by) values
('13030000-0000-4000-8000-000000000030', '13030000-0000-4000-8000-000000000010', 'Fotos',
 '13030000-0000-4000-8000-000000000001'),
('13030000-0000-4000-8000-000000000031', '13030000-0000-4000-8000-000000000010', 'Pläne',
 '13030000-0000-4000-8000-000000000001');

-- Stores one live document under the name as it is, without the write functions.
create function pg_temp.keep_document(p_name text, p_folder_id uuid default null) returns uuid
language sql as $$
  insert into public.documents (
    id, organization_id, folder_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by
  )
  select new_id, '13030000-0000-4000-8000-000000000010', p_folder_id,
    '13030000-0000-4000-8000-000000000010/' || new_id || '/datei', p_name, p_name, 10,
    '13030000-0000-4000-8000-000000000001'
  from (select gen_random_uuid() as new_id) generated
  returning id;
$$;

-- Uploads one file with the actual function and returns the stored name.
create function pg_temp.upload(p_name text, p_folder_id uuid default null, p_id uuid default gen_random_uuid())
returns text language sql as $$
  select (public.finalize_document_upload(
    '13030000-0000-4000-8000-000000000001', '13030000-0000-4000-8000-000000000010', p_id, p_folder_id,
    '13030000-0000-4000-8000-000000000010/' || p_id || '/' || gen_random_uuid(), p_name, p_name,
    'photo', 'image/jpeg', 10, null, null)).display_name;
$$;

create function pg_temp.expect_name(p_label text, p_actual text, p_expected text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: the document is called "%" instead of "%"', p_label, p_actual, p_expected;
  end if;
end;
$$;

-- The number goes before the extension: the part from the last dot, unless
-- that dot starts or ends the name. Case and outer spaces do not make a name
-- free, and another folder, the trash or another organization do not take it.
do $$
declare
  v_plans constant uuid := '13030000-0000-4000-8000-000000000031';
  v_long constant text := repeat('ü', 996) || '.pdf';
  v_trashed uuid;
begin
  perform pg_temp.expect_name('a free name', pg_temp.upload('Plan.pdf', v_plans), 'Plan.pdf');
  perform pg_temp.expect_name('a taken name', pg_temp.upload('Plan.pdf', v_plans), 'Plan (1).pdf');
  perform pg_temp.expect_name('another case', pg_temp.upload(' PLAN.PDF ', v_plans), 'PLAN (2).PDF');
  perform pg_temp.expect_name('another folder', pg_temp.upload('Plan.pdf'), 'Plan.pdf');
  perform pg_temp.upload('.env', v_plans);
  perform pg_temp.expect_name('a leading dot', pg_temp.upload('.env', v_plans), '.env (1)');
  perform pg_temp.upload('Notiz', v_plans);
  perform pg_temp.expect_name('no extension', pg_temp.upload('Notiz', v_plans), 'Notiz (1)');
  perform pg_temp.upload('Notiz.', v_plans);
  perform pg_temp.expect_name('a trailing dot', pg_temp.upload('Notiz.', v_plans), 'Notiz. (1)');
  perform pg_temp.upload('Bau 1.2', v_plans);
  perform pg_temp.expect_name('a dot in the name', pg_temp.upload('Bau 1.2', v_plans), 'Bau 1 (1).2');
  perform pg_temp.upload('100%_a.pdf', v_plans);
  perform pg_temp.expect_name('pattern characters', pg_temp.upload('100%_a.pdf', v_plans), '100%_a (1).pdf');

  -- The longest file name the upload accepts has 1,000 characters; the number makes it longer.
  perform pg_temp.upload(v_long, v_plans);
  perform pg_temp.expect_name('the longest name', pg_temp.upload(v_long, v_plans),
    repeat('ü', 996) || ' (1).pdf');

  -- A free number follows a taken one: a gap may stay, and the number never jumps ahead.
  perform pg_temp.keep_document('Gap.pdf', v_plans);
  perform pg_temp.keep_document('Gap (1).pdf', v_plans);
  perform pg_temp.keep_document('Gap (2).pdf', v_plans);
  perform pg_temp.keep_document('Gap (4).pdf', v_plans);
  perform pg_temp.expect_name('a gap below a taken number', pg_temp.upload('Gap.pdf', v_plans), 'Gap (5).pdf');

  -- Every power of two that a bigint holds is taken: the doubling goes past them.
  perform pg_temp.keep_document('Potenz.pdf', v_plans);
  perform pg_temp.keep_document('Potenz (' || (1::bigint << exponent) || ').pdf', v_plans)
  from generate_series(0, 62) as exponent;
  perform pg_temp.expect_name('numbers past the bigint range', pg_temp.upload('Potenz.pdf', v_plans),
    'Potenz (4611686018427387905).pdf');

  v_trashed := pg_temp.keep_document('Weg.pdf', v_plans);
  update public.documents set deleted_at = now() where id = v_trashed;
  perform pg_temp.expect_name('a name in the trash', pg_temp.upload('Weg.pdf', v_plans), 'Weg.pdf');
  insert into public.documents (organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
  values ('13030000-0000-4000-8000-000000000011', '13030000-0000-4000-8000-000000000011/fremd', 'Fremd.pdf',
    'Fremd.pdf', 10, '13030000-0000-4000-8000-000000000002');
  perform pg_temp.expect_name('another organization''s name', pg_temp.upload('Fremd.pdf'), 'Fremd.pdf');
end;
$$;

-- 12,000 documents of one name: the upload succeeds and reads few of them.
insert into public.documents (
  id, organization_id, folder_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by
)
select gen_random_uuid(), '13030000-0000-4000-8000-000000000010', '13030000-0000-4000-8000-000000000030',
  '13030000-0000-4000-8000-000000000010/fotos/' || n, 'image.jpg',
  case when n = 0 then 'image.jpg' else 'image (' || n || ').jpg' end, 10,
  '13030000-0000-4000-8000-000000000001'
from generate_series(0, 11999) n;
-- Autovacuum keeps these statistics in a running database. Without them the
-- planner takes the table for tiny and reads all documents of the organization.
analyze public.documents;

create function pg_temp.documents_read() returns bigint language sql volatile as $$
  select coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0)
  from pg_stat_xact_user_tables where relid = 'public.documents'::regclass;
$$;
do $$
declare
  v_photos constant uuid := '13030000-0000-4000-8000-000000000030';
  v_before bigint;
  v_read bigint;
begin
  v_before := pg_temp.documents_read();
  perform pg_temp.expect_name('12,000 taken names', pg_temp.upload('image.jpg', v_photos), 'image (12000).jpg');
  v_read := pg_temp.documents_read() - v_before;
  if v_read = 0 then raise exception 'the read count of the documents did not move, so it proves nothing'; end if;
  if v_read > 100 then raise exception 'an upload into 12,000 documents read % of them', v_read; end if;
end;
$$;

-- A move, a copy and a restore onto a taken name number it, and the history
-- says that the name changed. Undoing a move keeps the numbered name.
do $$
declare
  v_admin constant uuid := '13030000-0000-4000-8000-000000000001';
  v_org constant uuid := '13030000-0000-4000-8000-000000000010';
  v_plans constant uuid := '13030000-0000-4000-8000-000000000031';
  v_moved uuid := pg_temp.keep_document('Vertrag.pdf');
  v_trashed uuid;
  v_copy uuid := gen_random_uuid();
  v_document public.documents;
begin
  perform pg_temp.keep_document('Vertrag.pdf', v_plans);
  v_document := public.move_document(v_admin, v_org, v_moved, v_plans, 'Vertrag.pdf');
  perform pg_temp.expect_name('a move onto a taken name', v_document.display_name, 'Vertrag (1).pdf');
  v_document := public.move_document(v_admin, v_org, v_moved, null, v_document.display_name);
  perform pg_temp.expect_name('the move back', v_document.display_name, 'Vertrag (1).pdf');
  if (select array_agg((event_payload ->> 'displayNameChanged')::boolean order by (event_payload ->> 'toFolderId') nulls last)
      from public.document_audit_events where document_id = v_moved and event_type = 'moved')
    is distinct from array[true, false]
  then raise exception 'the history of the two moves does not say which one changed the name'; end if;

  perform pg_temp.keep_document('Kopie von Vertrag.pdf');
  v_document := public.copy_document(v_admin, v_org, v_moved, v_copy, null, v_org || '/' || v_copy || '/kopie',
    'Kopie von Vertrag.pdf');
  perform pg_temp.expect_name('a copy onto a taken name', v_document.display_name, 'Kopie von Vertrag (1).pdf');

  v_trashed := pg_temp.keep_document('Rechnung.pdf');
  update public.documents set deleted_at = now(), deleted_by = v_admin where id = v_trashed;
  perform pg_temp.keep_document('Rechnung.pdf');
  perform public.restore_document(v_admin, v_org, v_trashed, 'Rechnung.pdf');
  perform pg_temp.expect_name('a restore onto a taken name',
    (select display_name from public.documents where id = v_trashed), 'Rechnung (1).pdf');
  if (select (event_payload ->> 'displayNameChanged')::boolean from public.document_audit_events
      where document_id = v_trashed and event_type = 'restored') is not true
  then raise exception 'the history does not say that the restore changed the name'; end if;
end;
$$;

-- Two people's protected documents may share a file name, also with a file of
-- the library. The history keeps the stored and the original name.
do $$
declare
  v_admin constant uuid := '13030000-0000-4000-8000-000000000001';
  v_org constant uuid := '13030000-0000-4000-8000-000000000010';
  v_employee uuid;
  v_id uuid;
  v_expected text;
begin
  perform pg_temp.keep_document('Arbeitsvertrag.pdf');
  foreach v_employee in array array['13030000-0000-4000-8000-000000000020'::uuid, '13030000-0000-4000-8000-000000000021'] loop
    v_id := gen_random_uuid();
    v_expected := case when v_expected is null then 'Arbeitsvertrag (1).pdf' else 'Arbeitsvertrag (2).pdf' end;
    perform public.finalize_personnel_document_metadata(
      v_admin, v_org, v_employee, v_id, 'organization-documents', v_org || '/' || v_id || '/arbeitsvertrag.pdf',
      'Arbeitsvertrag.pdf', 'Arbeitsvertrag.pdf', 'other', 'application/pdf', 10, 'Vertrag',
      'personnel_standard', 'valid', null, gen_random_uuid(), repeat('1', 64)
    );
    perform pg_temp.expect_name('a personnel document', (select display_name from public.documents where id = v_id), v_expected);
    if (select event_payload ->> 'displayName' || '/' || (event_payload ->> 'originalFileName')
        from public.document_audit_events where document_id = v_id and event_type = 'uploaded')
      is distinct from v_expected || '/Arbeitsvertrag.pdf'
    then raise exception 'the history of a personnel upload names another file'; end if;
  end loop;
end;
$$;

-- Only the name leads to another turn: a used document id or stored file
-- stays `already_finalized`, also with a taken name, and writes nothing.
do $$
declare
  v_admin constant uuid := '13030000-0000-4000-8000-000000000001';
  v_org constant uuid := '13030000-0000-4000-8000-000000000010';
  v_id constant uuid := gen_random_uuid();
  v_documents bigint;
  v_call text;
begin
  perform pg_temp.upload('Doppelt.pdf', null, v_id);
  select count(*) into v_documents from public.documents where organization_id = v_org;
  foreach v_call in array array[
    format('select pg_temp.upload(%L, null, %L)', 'Doppelt.pdf', v_id),
    format('select public.finalize_document_upload(%L, %L, gen_random_uuid(), null, %L, %L, %L, %L, %L, 10, null, null)',
      v_admin, v_org, (select storage_path from public.documents where id = v_id), 'Doppelt.pdf', 'Doppelt.pdf',
      'photo', 'image/jpeg')
  ] loop
    begin
      execute v_call;
      raise exception 'a used id or stored file registered again';
    exception when others then
      if sqlerrm is distinct from 'already_finalized' then raise; end if;
    end;
  end loop;
  if (select count(*) from public.documents where organization_id = v_org) is distinct from v_documents then
    raise exception 'a refused registration wrote a document';
  end if;
end;
$$;

-- Only the service role may run the lookups directly, to file photos a customer sent.
do $$
declare
  v_function text;
  v_role text;
begin
  foreach v_function in array array[
    'app_private.is_document_name_taken(uuid, uuid, text)', 'app_private.free_document_name(uuid, uuid, text)'
  ] loop
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(v_role, v_function, 'execute') is distinct from (v_role = 'service_role') then
        raise exception 'unexpected execute privilege on % for %', v_function, v_role;
      end if;
    end loop;
  end loop;
end;
$$;

rollback;
