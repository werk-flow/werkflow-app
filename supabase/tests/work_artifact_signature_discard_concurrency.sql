-- Three registered drawings for one revision. Discard wins against the decision for the
-- first and loses for the second. For the third it wins against a late duplicate
-- registration, which must not bring the drawing back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('ink_first', 'dbname=postgres user=postgres');
select dblink_connect('ink_second', 'dbname=postgres user=postgres');

-- Both sessions need committed rows. Clean up this fixture also after an interrupted run.
create temporary table ink_cleanup (statement text) on commit drop;
insert into ink_cleanup values ($cleanup$
  delete from public.work_artifacts where organization_id = '72420000-0000-4000-8000-000000000010';
  delete from public.organizations where id = '72420000-0000-4000-8000-000000000010';
  delete from public.storage_purge_queue where organization_id = '72420000-0000-4000-8000-000000000010';
  delete from auth.users where id = '72420000-0000-4000-8000-000000000001';
$cleanup$);
select dblink_exec('ink_first', statement) from ink_cleanup;
select dblink_exec('ink_first', $setup$
do $$
declare
  actor constant uuid := '72420000-0000-4000-8000-000000000001';
  org constant uuid := '72420000-0000-4000-8000-000000000010';
  job constant uuid := '72420000-0000-4000-8000-000000000020';
  artifact constant uuid := '72420000-0000-4000-8000-000000000030';
  revision constant uuid := '72420000-0000-4000-8000-000000000031';
  photo uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (actor, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'signature-race@example.test', '', now(), '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Heizung West', actor, 'INKRACE');
  insert into public.jobs (id, organization_id, title, job_number, created_by)
  values (job, org, 'Wartung', 'INK-1', actor);
  perform public.create_work_artifact_revision(org, actor, artifact, revision, null, job, null, 'work_report',
    'customer_facing', now(), 'Arbeitsbericht',
    '{"summary":"Anlage geprüft","performedWork":"Brenner gereinigt","visitStartedAt":"2037-12-01T06:00:00Z","visitEndedAt":"2037-12-01T07:00:00Z"}',
    null, null, false, null);
  for n in 1..3 loop
    photo := ('72420000-0000-4000-8000-00000000008' || n)::uuid;
    perform public.reserve_work_artifact_revision_signature_upload(actor, org, artifact, revision, photo);
    perform public.finalize_document_upload(actor, org, photo, null, org || '/' || photo || '/ink.png',
      'Unterschrift-' || n || '.png', 'Unterschrift-' || n || '.png', 'photo', 'image/png', 20, 'job', job);
  end loop;
end $$
$setup$);

do $$
declare
  discard constant text := $q$select public.discard_work_artifact_signature_upload(
    '72420000-0000-4000-8000-000000000001', '72420000-0000-4000-8000-000000000010',
    '72420000-0000-4000-8000-00000000008%s')$q$;
  decide constant text := $q$select public.record_work_artifact_customer_decision_operation(
    '72420000-0000-4000-8000-000000000010', '72420000-0000-4000-8000-000000000001', gen_random_uuid(),
    '72420000-0000-4000-8000-000000000030', '72420000-0000-4000-8000-000000000031', 'customer_acknowledged', null,
    '{"signerName":"Erika Beispiel","signerRelationship":"Eigentümerin","captureMethod":"Unterschrift auf dem Gerät","wordingSnapshot":"Die Bestätigung gilt dieser Version."}',
    gen_random_uuid(), '72420000-0000-4000-8000-00000000008%s')$q$;
  register constant text := $q$select (public.finalize_document_upload(
    '72420000-0000-4000-8000-000000000001', '72420000-0000-4000-8000-000000000010',
    '72420000-0000-4000-8000-00000000008%1$s', null,
    '72420000-0000-4000-8000-000000000010/72420000-0000-4000-8000-00000000008%1$s/ink.png',
    'Unterschrift-%1$s.png', 'Unterschrift-%1$s.png', 'photo', 'image/png', 20, 'job',
    '72420000-0000-4000-8000-000000000020')).id::text$q$;
  first_pid integer;
  second_pid integer;
  refusal text;
begin
  select pid into strict first_pid from dblink('ink_first', 'select pg_backend_pid()') as session(pid integer);
  select pid into strict second_pid from dblink('ink_second', 'select pg_backend_pid()') as session(pid integer);
  for n in 1..3 loop
    perform dblink_exec('ink_first', 'begin');
    perform * from dblink('ink_first', format(case when n = 2 then decide else discard end, n)) as winner(value text);
    perform dblink_send_query('ink_second', format(case n when 1 then decide when 2 then discard else register end, n));
    while not (first_pid = any(pg_blocking_pids(second_pid))) loop
      if dblink_is_busy('ink_second') = 0 then
        raise exception 'signature %: second call did not wait for the first', n;
      end if;
    end loop;
    perform dblink_exec('ink_first', 'commit');
    perform * from dblink_get_result('ink_second', false) as loser(value text);
    refusal := split_part(dblink_error_message('ink_second'), E'\n', 1);
    perform * from dblink_get_result('ink_second', false) as done(value text);
    if n = 1 and refusal is distinct from 'ERROR:  work_artifact_signature_deleted' then
      raise exception 'the decision must refuse the discarded signature, got %', refusal;
    elsif n = 2 and refusal is distinct from 'ERROR:  work_artifact_signature_in_use' then
      raise exception 'discard must keep the signature the decision took, got %', refusal;
    elsif n = 3 and refusal is distinct from 'ERROR:  already_finalized' then
      raise exception 'a late duplicate registration must not bring the discarded signature back, got %', refusal;
    end if;
  end loop;
  if (select count(*) from public.document_audit_events where organization_id = '72420000-0000-4000-8000-000000000010'
      and actor_id = '72420000-0000-4000-8000-000000000001' and event_type = 'permanently_deleted'
      and event_payload->>'documentId' = '72420000-0000-4000-8000-000000000081'
      and event_payload->>'reason' = 'discarded_signature_upload') is distinct from 1
    or exists (select 1 from public.documents where id = '72420000-0000-4000-8000-000000000081')
    or not exists (select 1 from public.work_artifact_actions a join public.documents d on d.id = a.signature_document_id
      where a.revision_id = '72420000-0000-4000-8000-000000000031' and d.id = '72420000-0000-4000-8000-000000000082')
  then raise exception 'only the first signature must be deleted and audited, the second must remain signed'; end if;
end $$;

select dblink_exec('ink_first', statement) from ink_cleanup;
select dblink_disconnect('ink_first');
select dblink_disconnect('ink_second');
rollback;
