-- The phone's customer decision (20271211200000_record_a_customer_decision_from_the_phone.sql,
-- werk-flow/werkflow-planning#718) binds to the exact revision the customer
-- saw. A revision of another Arbeitsnachweis, a later revision and a voided
-- Arbeitsnachweis are refused, and so is a revision that holds a decision:
-- each refusal leaves the revision without a decision. The signature must be
-- the caller's own upload, reserved for that revision and registered. The
-- operation id is claimed: the same request answers the recorded decision,
-- also after the revision moved on; another request or another actor under
-- the id is refused, and so is an id another path wrote. A phone signature
-- binds to its revision on the web path too. The reservation of a phone
-- signature is idempotent for its person and revision, and refuses an id
-- another person, Arbeitsnachweis or revision holds. Only the service role
-- executes the new entry functions.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('71800000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'c17-user-' || n || '@example.test', '', now(), '{}'::jsonb,
  jsonb_build_object('first_name', 'Person', 'last_name', 'Nummer ' || n), now(), now()
from generate_series(1, 5) n;

-- 1 Admin of A; 2 the field worker; 3 a coworker on the same job; 4 an
-- employee of A not on the job; 5 the Admin of another organization.
insert into public.organizations (id, name, admin_id, unique_code) values
('71800000-0000-4000-8000-000000000010', 'Beispiel Haustechnik', '71800000-0000-4000-8000-000000000001', 'C17DECA'),
('71800000-0000-4000-8000-000000000011', 'Andere Haustechnik', '71800000-0000-4000-8000-000000000005', 'C17DECB');
insert into public.organization_members (organization_id, user_id, role) values
('71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000002', 'employee'),
('71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000003', 'employee'),
('71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000004', 'employee');

insert into public.jobs (id, organization_id, title, job_number, created_by) values
('71800000-0000-4000-8000-000000000020', '71800000-0000-4000-8000-000000000010',
 'Heizungswartung', 'C17-1', '71800000-0000-4000-8000-000000000001'),
('71800000-0000-4000-8000-000000000021', '71800000-0000-4000-8000-000000000010',
 'Badsanierung', 'C17-2', '71800000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000020',
 '71800000-0000-4000-8000-000000000002', '71800000-0000-4000-8000-000000000001'),
('71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000020',
 '71800000-0000-4000-8000-000000000003', '71800000-0000-4000-8000-000000000001'),
('71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000021',
 '71800000-0000-4000-8000-000000000002', '71800000-0000-4000-8000-000000000001');

-- Runs one call and requires the named refusal.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % instead of %', p_label, sqlerrm, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- The signer context the server builds for the phone.
create function pg_temp.signer(p_name text) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'signerName', p_name, 'signerRelationship', 'Eigentümerin',
    'captureMethod', 'Unterschrift auf dem Gerät', 'wordingSnapshot', 'Die erfasste Bestätigung gilt dieser Version.')
$$;
grant execute on function pg_temp.signer(text) to service_role;

-- The operation call in organization A, by the person `p_actor` (the last digit of its id).
create function pg_temp.decide(
  p_actor int, p_operation_id text, p_artifact_id text, p_revision_id text, p_reason text,
  p_signature_action_id text, p_signature_document_id text, p_organization_id text default '71800000-0000-4000-8000-000000000010'
) returns jsonb
language sql as $$
  select public.record_work_artifact_customer_decision_operation(
    p_organization_id::uuid, ('71800000-0000-4000-8000-00000000000' || p_actor)::uuid, p_operation_id::uuid,
    p_artifact_id::uuid, p_revision_id::uuid,
    (case when p_reason is null then 'customer_acknowledged' else 'customer_reserved' end)::public.work_artifact_action_type,
    p_reason, pg_temp.signer('Erika Beispiel'), p_signature_action_id::uuid, p_signature_document_id::uuid)
$$;
grant execute on function pg_temp.decide(int, text, text, text, text, text, text, text) to service_role;

-- The SQL text of a decide call, for expect_refusal.
create function pg_temp.decide_sql(
  p_actor int, p_operation_id text, p_artifact_id text, p_revision_id text,
  p_signature_action_id text default null, p_signature_document_id text default null,
  p_organization_id text default '71800000-0000-4000-8000-000000000010'
) returns text
language sql immutable as $$
  select format('select pg_temp.decide(%s, %L, %L, %L, null, %L, %L, %L)', p_actor, p_operation_id,
    p_artifact_id, p_revision_id, p_signature_action_id, p_signature_document_id, p_organization_id)
$$;
grant execute on function pg_temp.decide_sql(int, text, text, text, text, text, text) to service_role;

create function pg_temp.reserve_sql(p_actor int, p_artifact_id text, p_revision_id text, p_document_id text)
returns text
language sql immutable as $$
  select format(
    'select public.reserve_work_artifact_revision_signature_upload(%L, %L, %L, %L, %L)',
    '71800000-0000-4000-8000-00000000000' || p_actor, '71800000-0000-4000-8000-000000000010',
    p_artifact_id, p_revision_id, p_document_id)
$$;
grant execute on function pg_temp.reserve_sql(int, text, text, text) to service_role;

-- A registered signature photo of the job (by default C17-1), uploaded by `p_actor`.
create function pg_temp.register(
  p_actor int, p_document_id text, p_job_id text default '71800000-0000-4000-8000-000000000020'
) returns void
language sql as $$
  select null from public.finalize_document_upload(('71800000-0000-4000-8000-00000000000' || p_actor)::uuid,
    '71800000-0000-4000-8000-000000000010', p_document_id::uuid, null,
    '71800000-0000-4000-8000-000000000010/' || p_document_id || '/unterschrift.png',
    'Unterschrift-' || p_document_id || '.png', 'Unterschrift-' || p_document_id || '.png', 'photo', 'image/png', 20,
    'job', p_job_id::uuid)
$$;
grant execute on function pg_temp.register(int, text, text) to service_role;

create function pg_temp.decisions_on(p_revision_id text) returns bigint
language sql stable as $$
  select count(*) from public.work_artifact_actions where revision_id = p_revision_id::uuid
$$;
grant execute on function pg_temp.decisions_on(text) to service_role;

set local role service_role;

-- The field worker's customer-facing reports 30, 50 (with a later revision
-- 52), 60 (voided) and 70; the coworker's internal draft 40 and voided
-- internal draft 45.
do $$
declare
  v_org constant uuid := '71800000-0000-4000-8000-000000000010';
  v_worker constant uuid := '71800000-0000-4000-8000-000000000002';
  v_content constant jsonb := '{"summary":"Anlage geprüft","performedWork":"Brenner gereinigt","visitStartedAt":"2037-12-01T06:00:00Z","visitEndedAt":"2037-12-01T07:00:00Z"}';
  v_report record;
begin
  for v_report in select * from (values
    ('30', 'customer_facing', v_worker), ('40', 'internal_only', '71800000-0000-4000-8000-000000000003'::uuid),
    ('45', 'internal_only', '71800000-0000-4000-8000-000000000003'::uuid),
    ('50', 'customer_facing', v_worker), ('60', 'customer_facing', v_worker), ('70', 'customer_facing', v_worker)
  ) report(n, visibility, author) loop
    perform public.create_work_artifact_revision(
      p_organization_id => v_org, p_artifact_id => ('71800000-0000-4000-8000-0000000000' || v_report.n)::uuid,
      p_revision_id => ('71800000-0000-4000-8000-0000000000' || (v_report.n::int + 1))::uuid,
      p_job_id => '71800000-0000-4000-8000-000000000020', p_project_id => null, p_kind => 'work_report',
      p_visibility => v_report.visibility::public.work_artifact_visibility, p_title => 'Arbeitsbericht',
      p_content => v_content, p_captured_at => now(), p_correction_reason => null,
      p_corrects_revision_id => null, p_expected_version => null, p_submit => false,
      p_submit_action_id => null, p_actor_id => v_report.author);
  end loop;
  perform public.create_work_artifact_revision(
    p_organization_id => v_org, p_artifact_id => '71800000-0000-4000-8000-000000000050',
    p_revision_id => '71800000-0000-4000-8000-000000000052',
    p_job_id => '71800000-0000-4000-8000-000000000020', p_project_id => null, p_kind => 'work_report',
    p_visibility => 'customer_facing', p_title => 'Arbeitsbericht',
    p_content => v_content || '{"summary":"Anlage geprüft, Ventil getauscht"}'::jsonb, p_captured_at => now(),
    p_correction_reason => null, p_corrects_revision_id => null,
    p_expected_version => (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000050'),
    p_submit => false, p_submit_action_id => null, p_actor_id => v_worker);
  perform public.void_work_artifact(v_org, v_worker, '71800000-0000-4000-8000-000000000060',
    '71800000-0000-4000-8000-000000000069',
    (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000060'),
    'Doppelt angelegt');
  perform public.void_work_artifact(v_org, '71800000-0000-4000-8000-000000000001',
    '71800000-0000-4000-8000-000000000045', '71800000-0000-4000-8000-000000000049',
    (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000045'),
    'Doppelt angelegt');
end;
$$;

-- The reservation of a phone signature: idempotent for its person and
-- revision; another person's, revision's or Arbeitsnachweis's id, and an id a
-- document holds, are taken; a revision the person may not decide on gets none.
do $$
declare
  v_stage constant text := '71800000-0000-4000-8000-000000000010/staging/'
    || '71800000-0000-4000-8000-000000000081/71800000-0000-4000-8000-000000000002/~foto';
begin
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000030',
    '71800000-0000-4000-8000-000000000031', '71800000-0000-4000-8000-000000000081');
  update public.storage_purge_queue set purge_after = now() + interval '1 day'
    where storage_path = v_stage and purge_after = now() + interval '8 days';
  if not found then raise exception 'the phone signature did not queue its staging key for eight days'; end if;
  -- A renewed ticket reserves the same id again.
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000030',
    '71800000-0000-4000-8000-000000000031', '71800000-0000-4000-8000-000000000081');
  if (select count(*) from public.work_artifact_signature_uploads
      where document_id = '71800000-0000-4000-8000-000000000081'
        and revision_id = '71800000-0000-4000-8000-000000000031') <> 1
  then raise exception 'a renewed reservation did not keep one reservation for the revision'; end if;

  update public.storage_purge_queue set purge_after = now() + interval '1 day'
    where storage_path = v_stage and purge_after = now() + interval '8 days';
  if not found then raise exception 'a renewed signature did not renew the staging deadline'; end if;

  perform pg_temp.expect_refusal('another person''s reservation of a reserved id',
    pg_temp.reserve_sql(3, '71800000-0000-4000-8000-000000000030', '71800000-0000-4000-8000-000000000031',
      '71800000-0000-4000-8000-000000000081'), 'work_artifact_signature_upload_taken');
  perform pg_temp.expect_refusal('a reservation of a reserved id for another revision',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000070', '71800000-0000-4000-8000-000000000071',
      '71800000-0000-4000-8000-000000000081'), 'work_artifact_signature_upload_taken');
  if (select purge_after from public.storage_purge_queue where storage_path = v_stage)
      is distinct from now() + interval '1 day'
  then raise exception 'a refused signature moved the staging deadline'; end if;
  perform pg_temp.register(2, '71800000-0000-4000-8000-000000000089');
  perform pg_temp.expect_refusal('a reservation of a registered document''s id',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000070', '71800000-0000-4000-8000-000000000071',
      '71800000-0000-4000-8000-000000000089'), 'work_artifact_signature_upload_taken');
  perform pg_temp.expect_refusal('a reservation for an earlier revision',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000050', '71800000-0000-4000-8000-000000000051',
      '71800000-0000-4000-8000-000000000082'), 'work_artifact_action_requires_current_revision');
  perform pg_temp.expect_refusal('a reservation on a voided Arbeitsnachweis',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000060', '71800000-0000-4000-8000-000000000061',
      '71800000-0000-4000-8000-000000000082'), 'work_artifact_is_voided');
  perform pg_temp.expect_refusal('a reservation on another person''s internal draft',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000040', '71800000-0000-4000-8000-000000000041',
      '71800000-0000-4000-8000-000000000082'), 'work_artifact_customer_action_requires_customer_visibility');
  perform pg_temp.expect_refusal('a reservation for a revision of another Arbeitsnachweis',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000070', '71800000-0000-4000-8000-000000000031',
      '71800000-0000-4000-8000-000000000082'), 'work_artifact_not_found');
  perform pg_temp.expect_refusal('a reservation by an employee not on the job',
    pg_temp.reserve_sql(4, '71800000-0000-4000-8000-000000000070', '71800000-0000-4000-8000-000000000071',
      '71800000-0000-4000-8000-000000000082'), 'work_artifact_not_authorized');
  if exists (select 1 from public.work_artifact_signature_uploads
      where document_id in ('71800000-0000-4000-8000-000000000082', '71800000-0000-4000-8000-000000000089'))
  then raise exception 'a refused reservation reserved the id'; end if;
end;
$$;

-- Refusals before any write: another organization, an employee not on the
-- job, a revision of another Arbeitsnachweis, another person's internal
-- draft, voided or not, an earlier revision and a voided Arbeitsnachweis.
-- None leaves a decision or a claim behind.
do $$
begin
  perform pg_temp.expect_refusal('a decision from another organization',
    pg_temp.decide_sql(5, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000030',
      '71800000-0000-4000-8000-000000000031', p_organization_id => '71800000-0000-4000-8000-000000000011'),
    'work_artifact_not_found');
  perform pg_temp.expect_refusal('a decision by an employee not on the job',
    pg_temp.decide_sql(4, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000030',
      '71800000-0000-4000-8000-000000000031'), 'work_artifact_not_authorized');
  perform pg_temp.expect_refusal('a decision on a revision of another Arbeitsnachweis',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000031'), 'work_artifact_not_found');
  perform pg_temp.expect_refusal('a decision on another person''s internal draft',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000040',
      '71800000-0000-4000-8000-000000000041'), 'work_artifact_customer_action_requires_customer_visibility');
  -- An internal draft tells nothing about its state, voided or not.
  perform pg_temp.expect_refusal('a decision on another person''s voided internal draft',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000045',
      '71800000-0000-4000-8000-000000000046'), 'work_artifact_customer_action_requires_customer_visibility');
  perform pg_temp.expect_refusal('a reservation on another person''s voided internal draft',
    pg_temp.reserve_sql(2, '71800000-0000-4000-8000-000000000045', '71800000-0000-4000-8000-000000000046',
      '71800000-0000-4000-8000-000000000082'), 'work_artifact_customer_action_requires_customer_visibility');
  perform pg_temp.expect_refusal('a decision on a revision the office replaced',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000050',
      '71800000-0000-4000-8000-000000000051'), 'work_artifact_action_requires_current_revision');
  perform pg_temp.expect_refusal('a decision on a voided Arbeitsnachweis',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000090', '71800000-0000-4000-8000-000000000060',
      '71800000-0000-4000-8000-000000000061'), 'work_artifact_is_voided');
  if exists (select 1 from public.work_artifact_actions where id = '71800000-0000-4000-8000-000000000090')
    or pg_temp.decisions_on('71800000-0000-4000-8000-000000000041') is distinct from 0
    or pg_temp.decisions_on('71800000-0000-4000-8000-000000000051') is distinct from 0
    or pg_temp.decisions_on('71800000-0000-4000-8000-000000000052') is distinct from 0
  then raise exception 'a refused decision recorded an action'; end if;
end;
$$;

-- The signature: the coworker's upload, an upload reserved for another
-- revision and an unreserved photo are refused; the person's own reserved
-- upload that is not registered yet waits for its registration, and one the
-- office trashed is refused. The revision stays without a decision each time.
do $$
begin
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000003',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000083');
  perform pg_temp.register(3, '71800000-0000-4000-8000-000000000083');
  perform pg_temp.expect_refusal('a decision with the coworker''s signature upload',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000091', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000092',
      '71800000-0000-4000-8000-000000000083'), 'work_artifact_signature_not_reserved');
  perform pg_temp.expect_refusal('a decision with a signature reserved for another revision',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000091', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000092',
      '71800000-0000-4000-8000-000000000081'), 'work_artifact_signature_not_reserved');
  perform pg_temp.expect_refusal('a decision with a photo never reserved as a signature',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000091', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000092',
      '71800000-0000-4000-8000-000000000089'), 'work_artifact_signature_not_reserved');
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000084');
  perform pg_temp.expect_refusal('a decision before its signature registered',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000091', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000092',
      '71800000-0000-4000-8000-000000000084'), 'work_artifact_signature_upload_missing');
  -- A signature the office moved to the trash is the office's change.
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000088');
  perform pg_temp.register(2, '71800000-0000-4000-8000-000000000088');
  perform public.trash_document('71800000-0000-4000-8000-000000000001', '71800000-0000-4000-8000-000000000010',
    '71800000-0000-4000-8000-000000000088');
  perform pg_temp.expect_refusal('a decision with a signature the office trashed',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000091', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000092',
      '71800000-0000-4000-8000-000000000088'), 'work_artifact_signature_deleted');
  if pg_temp.decisions_on('71800000-0000-4000-8000-000000000071') is distinct from 0 then
    raise exception 'a refused signature left a decision on the revision';
  end if;
end;
$$;

-- The field worker records the decision, with a reservation, and the signature
-- reserved for revision 31. A resend answers the recorded decision, also after
-- the office wrote a later revision; the same id with another reason, another
-- decision or from the coworker is refused; a second decision on the revision
-- is refused.
do $$
declare
  v_result jsonb;
  v_version bigint;
begin
  perform pg_temp.register(2, '71800000-0000-4000-8000-000000000081');
  -- An office step that changes the Arbeitsnachweis but not the revision does not refuse it.
  perform public.record_work_artifact_action('71800000-0000-4000-8000-000000000010',
    '71800000-0000-4000-8000-000000000002', '71800000-0000-4000-8000-000000000030',
    '71800000-0000-4000-8000-000000000031', '71800000-0000-4000-8000-000000000093',
    (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000030'),
    'review_requested', null, null, null, null, null);
  v_result := pg_temp.decide(2, '71800000-0000-4000-8000-000000000094', '71800000-0000-4000-8000-000000000030',
    '71800000-0000-4000-8000-000000000031', 'Kratzer am Gehäuse', '71800000-0000-4000-8000-000000000095',
    '71800000-0000-4000-8000-000000000081');
  if (v_result->>'duplicate')::boolean is distinct from false
    or not exists (select 1 from public.work_artifact_actions
      where id = '71800000-0000-4000-8000-000000000094' and action_type = 'customer_reserved'
        and revision_id = '71800000-0000-4000-8000-000000000031' and signer_name = 'Erika Beispiel')
    or not exists (select 1 from public.work_artifact_actions
      where id = '71800000-0000-4000-8000-000000000095' and action_type = 'signature_captured'
        and signature_document_id = '71800000-0000-4000-8000-000000000081')
  then raise exception 'the phone decision with its signature was not recorded: %', v_result; end if;
  v_version := (v_result->>'version')::bigint;

  v_result := pg_temp.decide(2, '71800000-0000-4000-8000-000000000094', '71800000-0000-4000-8000-000000000030',
    '71800000-0000-4000-8000-000000000031', 'Kratzer am Gehäuse', '71800000-0000-4000-8000-000000000095',
    '71800000-0000-4000-8000-000000000081');
  if (v_result->>'duplicate')::boolean is distinct from true or (v_result->>'version')::bigint is distinct from v_version
    or pg_temp.decisions_on('71800000-0000-4000-8000-000000000031') is distinct from 3
  then raise exception 'a resend recorded again or answered another result: %', v_result; end if;

  -- Each changes one thing: the reason, the decision, the person.
  perform pg_temp.expect_refusal('the same operation id with another reason', format(
    'select pg_temp.decide(2, %L, %L, %L, %L, %L, %L)', '71800000-0000-4000-8000-000000000094',
    '71800000-0000-4000-8000-000000000030', '71800000-0000-4000-8000-000000000031', 'Delle am Gehäuse',
    '71800000-0000-4000-8000-000000000095', '71800000-0000-4000-8000-000000000081'), 'attempt_changed');
  perform pg_temp.expect_refusal('the same operation id with another decision',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000094', '71800000-0000-4000-8000-000000000030',
      '71800000-0000-4000-8000-000000000031', '71800000-0000-4000-8000-000000000095',
      '71800000-0000-4000-8000-000000000081'), 'attempt_changed');
  perform pg_temp.expect_refusal('the same operation id from the coworker', format(
    'select pg_temp.decide(3, %L, %L, %L, %L, %L, %L)', '71800000-0000-4000-8000-000000000094',
    '71800000-0000-4000-8000-000000000030', '71800000-0000-4000-8000-000000000031', 'Kratzer am Gehäuse',
    '71800000-0000-4000-8000-000000000095', '71800000-0000-4000-8000-000000000081'), 'attempt_changed');
  perform pg_temp.expect_refusal('a second decision on the revision',
    pg_temp.decide_sql(3, '71800000-0000-4000-8000-000000000096', '71800000-0000-4000-8000-000000000030',
      '71800000-0000-4000-8000-000000000031'), 'work_artifact_customer_decision_recorded');
  perform pg_temp.expect_refusal('an operation id another action holds',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000093', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071'), 'work_artifact_action_idempotency_conflict');
  if pg_temp.decisions_on('71800000-0000-4000-8000-000000000031') is distinct from 3
    or pg_temp.decisions_on('71800000-0000-4000-8000-000000000071') is distinct from 0
  then raise exception 'a refused resend or second decision wrote an action'; end if;

  -- The office corrects the decided report with a new revision; the resend still answers replayed.
  perform public.create_work_artifact_revision(
    p_organization_id => '71800000-0000-4000-8000-000000000010',
    p_artifact_id => '71800000-0000-4000-8000-000000000030',
    p_revision_id => '71800000-0000-4000-8000-000000000032',
    p_job_id => '71800000-0000-4000-8000-000000000020', p_project_id => null, p_kind => 'work_report',
    p_visibility => 'customer_facing', p_title => 'Arbeitsbericht',
    p_content => '{"summary":"Anlage geprüft","performedWork":"Brenner gereinigt und Ventil getauscht","visitStartedAt":"2037-12-01T06:00:00Z","visitEndedAt":"2037-12-01T07:00:00Z"}'::jsonb,
    p_captured_at => now(), p_correction_reason => 'Ventiltausch ergänzt',
    p_corrects_revision_id => '71800000-0000-4000-8000-000000000031',
    p_expected_version => (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000030'),
    p_submit => false, p_submit_action_id => null, p_actor_id => '71800000-0000-4000-8000-000000000001');
  v_result := pg_temp.decide(2, '71800000-0000-4000-8000-000000000094', '71800000-0000-4000-8000-000000000030',
    '71800000-0000-4000-8000-000000000031', 'Kratzer am Gehäuse', '71800000-0000-4000-8000-000000000095',
    '71800000-0000-4000-8000-000000000081');
  if (v_result->>'duplicate')::boolean is distinct from true
    or pg_temp.decisions_on('71800000-0000-4000-8000-000000000032') is distinct from 0
  then raise exception 'a resend after a later revision did not answer replayed: %', v_result; end if;
end;
$$;

-- Ids another path wrote: a new decision whose signature action id an
-- earlier action holds, and a first phone claim of an id a web decision holds,
-- are refused and write nothing. A phone signature reserved for revision 71
-- never registers on another job, though the office may move it there
-- afterwards, and is refused on the later revision 72, also from the web.
do $$
begin
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000085');
  perform pg_temp.register(2, '71800000-0000-4000-8000-000000000085');
  -- The person's signature for revision 71 never registers on their other job.
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000086');
  perform pg_temp.expect_refusal('a phone signature registered on another job of the person',
    'select pg_temp.register(2, ''71800000-0000-4000-8000-000000000086'', ''71800000-0000-4000-8000-000000000021'')',
    'link_failed');
  if exists (select 1 from public.documents where id = '71800000-0000-4000-8000-000000000086') then
    raise exception 'a signature registered on another job';
  end if;
  -- After its registration, the office may still move a signature's only link to another job.
  perform public.reserve_work_artifact_revision_signature_upload('71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000087');
  perform pg_temp.register(2, '71800000-0000-4000-8000-000000000087');
  perform public.update_document_links('71800000-0000-4000-8000-000000000001',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000087',
    array(select id from public.document_links where document_id = '71800000-0000-4000-8000-000000000087'),
    array['71800000-0000-4000-8000-000000000021']::uuid[], null, null, null, null, null, null);
  if (select array_agg(job_id) from public.document_links
      where document_id = '71800000-0000-4000-8000-000000000087')
    is distinct from array['71800000-0000-4000-8000-000000000021']::uuid[]
  then raise exception 'the office could not move a registered signature to another job'; end if;
  perform pg_temp.expect_refusal('a new decision with a signature action id another action holds',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000097', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071', '71800000-0000-4000-8000-000000000093',
      '71800000-0000-4000-8000-000000000085'), 'work_artifact_action_idempotency_conflict');
  if pg_temp.decisions_on('71800000-0000-4000-8000-000000000071') is distinct from 0 then
    raise exception 'a decision with an occupied signature action id wrote an action';
  end if;

  perform public.record_work_artifact_customer_decision('71800000-0000-4000-8000-000000000010',
    '71800000-0000-4000-8000-000000000002', '71800000-0000-4000-8000-000000000070',
    '71800000-0000-4000-8000-000000000071',
    (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000070'),
    '71800000-0000-4000-8000-000000000098', 'customer_acknowledged', null, pg_temp.signer('Erika Beispiel'),
    null, null);
  perform pg_temp.expect_refusal('a first phone claim of an id a web decision holds',
    pg_temp.decide_sql(2, '71800000-0000-4000-8000-000000000098', '71800000-0000-4000-8000-000000000070',
      '71800000-0000-4000-8000-000000000071'), 'work_artifact_action_idempotency_conflict');
  if pg_temp.decisions_on('71800000-0000-4000-8000-000000000071') is distinct from 1 then
    raise exception 'a phone call under a web decision''s id wrote an action';
  end if;

  perform public.create_work_artifact_revision(
    p_organization_id => '71800000-0000-4000-8000-000000000010',
    p_artifact_id => '71800000-0000-4000-8000-000000000070',
    p_revision_id => '71800000-0000-4000-8000-000000000072',
    p_job_id => '71800000-0000-4000-8000-000000000020', p_project_id => null, p_kind => 'work_report',
    p_visibility => 'customer_facing', p_title => 'Arbeitsbericht',
    p_content => '{"summary":"Anlage geprüft","performedWork":"Brenner gereinigt und Ventil getauscht","visitStartedAt":"2037-12-01T06:00:00Z","visitEndedAt":"2037-12-01T07:00:00Z"}'::jsonb,
    p_captured_at => now(), p_correction_reason => 'Ventiltausch ergänzt',
    p_corrects_revision_id => '71800000-0000-4000-8000-000000000071',
    p_expected_version => (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000070'),
    p_submit => false, p_submit_action_id => null, p_actor_id => '71800000-0000-4000-8000-000000000001');
  perform pg_temp.expect_refusal('a web decision with a phone signature reserved for an earlier revision', format(
    'select public.record_work_artifact_customer_decision(%L, %L, %L, %L, %s, %L, %L, null, %L, %L, %L)',
    '71800000-0000-4000-8000-000000000010', '71800000-0000-4000-8000-000000000002',
    '71800000-0000-4000-8000-000000000070', '71800000-0000-4000-8000-000000000072',
    (select version from public.work_artifacts where id = '71800000-0000-4000-8000-000000000070'),
    '71800000-0000-4000-8000-000000000099', 'customer_acknowledged', pg_temp.signer('Erika Beispiel'),
    '71800000-0000-4000-8000-00000000009a', '71800000-0000-4000-8000-000000000085'),
    'work_artifact_signature_not_reserved');
  if pg_temp.decisions_on('71800000-0000-4000-8000-000000000072') is distinct from 0 then
    raise exception 'a refused web signature left a decision on the later revision';
  end if;
end;
$$;

reset role;

-- Only the service role executes the new functions, and no role the check
-- the definer functions share.
do $$
declare
  v_function text;
begin
  if has_function_privilege('service_role',
    'app_private.check_work_artifact_customer_revision(uuid, uuid, public.work_artifacts, uuid)', 'execute')
  then raise exception 'a role executes the shared revision check'; end if;
  foreach v_function in array array[
    'public.record_work_artifact_customer_decision_operation(uuid, uuid, uuid, uuid, uuid, public.work_artifact_action_type, text, jsonb, uuid, uuid)',
    'app_private.record_work_artifact_customer_decision_operation(uuid, uuid, uuid, boolean, uuid, uuid, public.work_artifact_action_type, text, jsonb, uuid, uuid)',
    'public.reserve_work_artifact_revision_signature_upload(uuid, uuid, uuid, uuid, uuid)'
  ] loop
    if not has_function_privilege('service_role', v_function, 'execute') then
      raise exception '% lost its service_role grant', v_function;
    end if;
    if has_function_privilege('anon', v_function, 'execute')
      or has_function_privilege('authenticated', v_function, 'execute')
    then raise exception 'a client role executes %', v_function; end if;
  end loop;
end;
$$;

rollback;
