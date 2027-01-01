-- P1-12 dispatch facts behind the browser journeys: an acknowledgement is only
-- "seen and accepted", a moved visit keeps its customer commitment and
-- invalidates the acknowledgement, a batch move is all or nothing with
-- per-visit history, and dispatch rows stay private to managers, recipients
-- and their organization. A dispatch sent again answers the first one, and a
-- changed one under the same key is refused (migration
-- 20271222120165_refuse_a_changed_repeat_of_a_dispatch.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('77000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'planning-dispatch-admin@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Admin","last_name":"Einsatz"}'::jsonb, now(), now()),
('77000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'planning-dispatch-employee@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Emil","last_name":"Einsatz"}'::jsonb, now(), now()),
('77000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'planning-dispatch-outsider@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Fremd","last_name":"Einsatz"}'::jsonb, now(), now()),
('77000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'planning-dispatch-colleague@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Kai","last_name":"Einsatz"}'::jsonb, now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('77000000-0000-4000-8000-000000000010', 'Planning dispatch',
 '77000000-0000-4000-8000-000000000001', 'PLANDISA'),
('77000000-0000-4000-8000-000000000011', 'Other planning dispatch',
 '77000000-0000-4000-8000-000000000003', 'PLANDISB');
insert into public.organization_members (organization_id, user_id, role) values
('77000000-0000-4000-8000-000000000010', '77000000-0000-4000-8000-000000000002', 'employee'),
('77000000-0000-4000-8000-000000000010', '77000000-0000-4000-8000-000000000004', 'employee');
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('77000000-0000-4000-8000-000000000020', '77000000-0000-4000-8000-000000000010',
 'Hauptbesuch', 'DIS-0001', '77000000-0000-4000-8000-000000000001'),
('77000000-0000-4000-8000-000000000021', '77000000-0000-4000-8000-000000000010',
 'Serienbesuch', 'DIS-0002', '77000000-0000-4000-8000-000000000001'),
('77000000-0000-4000-8000-000000000022', '77000000-0000-4000-8000-000000000010',
 'Begonnener Besuch', 'DIS-0003', '77000000-0000-4000-8000-000000000001'),
('77000000-0000-4000-8000-000000000023', '77000000-0000-4000-8000-000000000010',
 'Ungeplanter Auftrag', 'DIS-0004', '77000000-0000-4000-8000-000000000001'),
('77000000-0000-4000-8000-000000000024', '77000000-0000-4000-8000-000000000010',
 'Erneut gesendeter Auftrag', 'DIS-0005', '77000000-0000-4000-8000-000000000001'),
('77000000-0000-4000-8000-000000000025', '77000000-0000-4000-8000-000000000010',
 'Anderer Auftrag', 'DIS-0006', '77000000-0000-4000-8000-000000000001'),
('77000000-0000-4000-8000-000000000026', '77000000-0000-4000-8000-000000000011',
 'Fremder Auftrag', 'DIS-0007', '77000000-0000-4000-8000-000000000003');

create function pg_temp.timed_item(job_id uuid, local_day date, local_time time)
returns jsonb language sql as $$
  select jsonb_build_object(
    'jobId', job_id, 'entryKind', 'job_visit', 'timeKind', 'timed',
    'originalStartLocal', to_char(local_day, 'YYYY-MM-DD') || 'T' || to_char(local_time, 'HH24:MI'),
    'startAt', (local_day + local_time) at time zone 'Europe/Berlin',
    'endAt', (local_day + local_time + interval '1 hour') at time zone 'Europe/Berlin'
  );
$$;

create function pg_temp.assignment(local_day date, local_time time, employee_record uuid)
returns jsonb language sql as $$
  select jsonb_build_object(
    'occurrenceOriginalStartLocal', to_char(local_day, 'YYYY-MM-DD') || 'T' || to_char(local_time, 'HH24:MI'),
    'employeeRecordId', employee_record
  );
$$;

create function pg_temp.batch_item(occurrence_id uuid, local_day date, local_time time)
returns jsonb language sql as $$
  select jsonb_build_object(
    'occurrenceId', occurrence_id,
    'expectedVersion', (select version from public.planning_occurrences where id = occurrence_id),
    'startAt', (local_day + local_time) at time zone 'Europe/Berlin',
    'endAt', (local_day + local_time + interval '1 hour') at time zone 'Europe/Berlin'
  );
$$;
-- New functions are closed by default (migration 20261015100100).
grant execute on all functions in schema pg_temp to service_role, authenticated;

set local role service_role;

do $$
declare
  org constant uuid := '77000000-0000-4000-8000-000000000010';
  admin_user constant uuid := '77000000-0000-4000-8000-000000000001';
  employee_user constant uuid := '77000000-0000-4000-8000-000000000002';
  main_job constant uuid := '77000000-0000-4000-8000-000000000020';
  visit_day constant date := (now() at time zone 'Europe/Berlin')::date + 5;
  employee_record uuid;
  main_occurrence uuid;
  main_dispatch uuid;
begin
  select id into employee_record from public.employee_records
  where organization_id = org and user_id = employee_user;
  if employee_record is null then raise exception 'employee record prerequisite missing'; end if;

  main_occurrence := (public.create_planning_entry_materialized(
    org, admin_user, null, jsonb_build_array(pg_temp.timed_item(main_job, visit_day, '06:00')),
    jsonb_build_array(pg_temp.assignment(visit_day, '06:00', employee_record)),
    '77000000-0000-4000-8000-000000000030', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
  ))[1];
  if not exists (select 1 from public.planning_occurrence_assignments
                 where occurrence_id = main_occurrence and employee_record_id = employee_record)
    then raise exception 'the planned visit has no recipient'; end if;

  main_dispatch := public.issue_planning_dispatch(
    org, admin_user, main_occurrence, null, null, 'Schlüssel beim Hausmeister.', '{}'::jsonb,
    repeat('a', 64), '77000000-0000-4000-8000-000000000031'
  );
  if public.acknowledge_planning_dispatch(org, employee_user, main_dispatch, 1) is distinct from 'acknowledged'
    then raise exception 'the recipient could not acknowledge the dispatch'; end if;
  if exists (select 1 from public.time_entries where organization_id = org)
     or exists (select 1 from public.planning_customer_commitments where organization_id = org)
    then raise exception 'an acknowledgement created actual time or a customer commitment'; end if;

  perform public.record_customer_commitment(
    org, admin_user, main_occurrence, visit_day, '06:00', '08:00', 'vor_ort'
  );

  -- A material move supersedes the acknowledged revision and never touches the promise.
  perform public.update_planning_occurrence(
    org, admin_user, main_occurrence,
    (select version from public.planning_occurrences where id = main_occurrence),
    pg_temp.timed_item(main_job, visit_day + 1, '06:00'),
    jsonb_build_array(jsonb_build_object('employeeRecordId', employee_record)),
    '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
  );
end;
$$;

-- The dispatch synchronisation runs in deferred triggers at commit. Fire the
-- pending ones now, as a commit would, so the rolled-back test can observe them.
set constraints all immediate;
set constraints all deferred;

do $$
declare
  org constant uuid := '77000000-0000-4000-8000-000000000010';
  admin_user constant uuid := '77000000-0000-4000-8000-000000000001';
  employee_user constant uuid := '77000000-0000-4000-8000-000000000002';
  colleague_user constant uuid := '77000000-0000-4000-8000-000000000004';
  main_job constant uuid := '77000000-0000-4000-8000-000000000020';
  series_job constant uuid := '77000000-0000-4000-8000-000000000021';
  started_job constant uuid := '77000000-0000-4000-8000-000000000022';
  unscheduled_job constant uuid := '77000000-0000-4000-8000-000000000023';
  visit_day constant date := (now() at time zone 'Europe/Berlin')::date + 5;
  employee_record uuid;
  colleague_record uuid;
  main_dispatch uuid;
  colleague_dispatch_id uuid;
  commitment_id uuid;
  series_occurrences uuid[];
  started_occurrence uuid;
  series_id_before uuid;
  starts_before timestamptz[];
  batch_request constant uuid := '77000000-0000-4000-8000-000000000040';
  moved uuid[];
  refused boolean;
begin
  select id into employee_record from public.employee_records
  where organization_id = org and user_id = employee_user;
  select id into colleague_record from public.employee_records
  where organization_id = org and user_id = colleague_user;
  if colleague_record is null then raise exception 'colleague record prerequisite missing'; end if;
  select dispatch.id into main_dispatch from public.planning_dispatches dispatch
  join public.planning_occurrences occurrence on occurrence.id = dispatch.occurrence_id
  where occurrence.job_id = main_job;
  select commitment.id into commitment_id from public.planning_customer_commitments commitment
  join public.planning_occurrences occurrence on occurrence.id = commitment.occurrence_id
  where occurrence.job_id = main_job;

  if (select array_agg(change_kind::text order by revision_number) from public.planning_dispatch_revisions
      where dispatch_id = main_dispatch) is distinct from array['issued', 'schedule_changed']
     or exists (select 1 from public.planning_dispatch_acknowledgements acknowledgement
                join public.planning_dispatches dispatch on dispatch.current_revision_id = acknowledgement.revision_id
                where dispatch.id = main_dispatch)
    then raise exception 'a moved visit kept a valid acknowledgement'; end if;
  if (select committed_date from public.planning_customer_commitments where id = commitment_id) is distinct from visit_day
     or (select status::text from public.planning_customer_commitments where id = commitment_id) is distinct from 'active'
    then raise exception 'moving the visit changed the customer commitment'; end if;
  if exists (select 1 from public.time_entries where organization_id = org)
    then raise exception 'dispatch, commitment or move created actual time'; end if;

  -- A second dispatch for a colleague only: the employee must not see it.
  colleague_dispatch_id := public.issue_planning_dispatch(
    org, admin_user, null, unscheduled_job, array[colleague_record], null, '{}'::jsonb,
    repeat('a', 64), '77000000-0000-4000-8000-000000000032'
  );
  if colleague_dispatch_id is null then raise exception 'the colleague dispatch was not issued'; end if;

  -- Batch: a series of two plus one already started visit.
  series_occurrences := public.create_planning_entry_materialized(
    org, admin_user,
    jsonb_build_object(
      'jobId', series_job, 'entryKind', 'job_visit', 'timeKind', 'timed',
      'startsAtLocal', to_char(visit_day + 3, 'YYYY-MM-DD') || 'T06:00',
      'segmentStartLocal', to_char(visit_day + 3, 'YYYY-MM-DD') || 'T06:00',
      'durationMinutes', 60, 'frequency', 'daily', 'interval', 1, 'occurrenceCount', 2
    ),
    jsonb_build_array(pg_temp.timed_item(series_job, visit_day + 3, '06:00'),
                      pg_temp.timed_item(series_job, visit_day + 4, '06:00')),
    jsonb_build_array(pg_temp.assignment(visit_day + 3, '06:00', employee_record),
                      pg_temp.assignment(visit_day + 4, '06:00', employee_record)),
    '77000000-0000-4000-8000-000000000033', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
  );
  started_occurrence := (public.create_planning_entry_materialized(
    org, admin_user, null,
    jsonb_build_array(jsonb_build_object(
      'jobId', started_job, 'entryKind', 'job_visit', 'timeKind', 'timed',
      'startAt', now() - interval '30 minutes', 'endAt', now() + interval '30 minutes'
    )),
    '[]'::jsonb, '77000000-0000-4000-8000-000000000034',
    '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
  ))[1];
  select series_id into series_id_before from public.planning_occurrences where id = series_occurrences[1];
  select array_agg(start_at order by original_start_local) into starts_before
  from public.planning_occurrences where id = any(series_occurrences);

  begin
    perform public.batch_reschedule_planning_occurrences(
      org, admin_user, '77000000-0000-4000-8000-000000000041', 'Umplanung der Einsatzwoche.',
      jsonb_build_array(pg_temp.batch_item(series_occurrences[1], visit_day + 4, '08:00'),
                        pg_temp.batch_item(started_occurrence, visit_day + 4, '09:00')),
      '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
    );
    refused := false;
  exception when others then refused := sqlerrm like 'batch_item_started:%';
  end;
  if not refused
     or (select array_agg(start_at order by original_start_local) from public.planning_occurrences
         where id = any(series_occurrences)) is distinct from starts_before
    then raise exception 'a batch with a started visit moved part of the selection'; end if;

  moved := public.batch_reschedule_planning_occurrences(
    org, admin_user, batch_request, 'Umplanung der Einsatzwoche.',
    jsonb_build_array(pg_temp.batch_item(series_occurrences[1], visit_day + 4, '08:00'),
                      pg_temp.batch_item(series_occurrences[2], visit_day + 5, '08:00')),
    '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification', 'Betrieblich abgestimmt.'
  );
  if exists (select 1 from public.planning_occurrences
             where id = any(series_occurrences)
               and (not is_exception or series_id is distinct from series_id_before
                    or (start_at at time zone 'Europe/Berlin')::time <> '08:00'))
    then raise exception 'batch-moved series visits are not exceptions of their series'; end if;
  if (select count(distinct occurrence_id) from public.planning_events
      where occurrence_id = any(series_occurrences) and event_type = 'edited'
        and after_state ->> 'batchRequestId' = batch_request::text) <> 2
     or (select count(*) from public.planning_events
         where organization_id = org and event_type = 'batch_rescheduled'
           and after_state ->> 'requestId' = batch_request::text
           and (select array_agg(value::uuid order by value) from jsonb_array_elements_text(after_state -> 'occurrenceIds'))
               = (select array_agg(id order by id::text) from unnest(moved) id)) <> 1
    then raise exception 'the batch move lost per-visit history or its atomic marker'; end if;
end;
$$;

-- Visibility: the recipient sees their own dispatch and acknowledgement but no
-- dispatch history, commitments or a colleague's dispatch; another
-- organization sees nothing.
set local role authenticated;
select set_config('request.jwt.claim.sub', '77000000-0000-4000-8000-000000000002', true);
do $$
declare
  org constant uuid := '77000000-0000-4000-8000-000000000010';
begin
  if (select count(*) from public.planning_dispatches where organization_id = org) <> 1
     or (select count(*) from public.planning_dispatch_acknowledgements where organization_id = org) <> 1
    then raise exception 'the recipient did not see exactly their own dispatch'; end if;
  if exists (select 1 from public.planning_dispatch_events where organization_id = org)
     or exists (select 1 from public.planning_customer_commitments where organization_id = org)
     or exists (select 1 from public.planning_customer_commitment_events where organization_id = org)
    then raise exception 'the recipient could read dispatch history or customer commitments'; end if;
end;
$$;

select set_config('request.jwt.claim.sub', '77000000-0000-4000-8000-000000000001', true);
do $$
declare
  org constant uuid := '77000000-0000-4000-8000-000000000010';
begin
  if (select count(*) from public.planning_dispatches where organization_id = org) <> 2
     or not exists (select 1 from public.planning_dispatch_events where organization_id = org)
     or (select count(*) from public.planning_customer_commitments where organization_id = org) <> 1
    then raise exception 'a manager did not see the organization dispatch state'; end if;
end;
$$;

select set_config('request.jwt.claim.sub', '77000000-0000-4000-8000-000000000003', true);
do $$
declare
  org constant uuid := '77000000-0000-4000-8000-000000000010';
begin
  if exists (select 1 from public.planning_dispatches where organization_id = org)
     or exists (select 1 from public.planning_dispatch_revisions where organization_id = org)
     or exists (select 1 from public.planning_dispatch_recipients where organization_id = org)
     or exists (select 1 from public.planning_dispatch_acknowledgements where organization_id = org)
     or exists (select 1 from public.planning_dispatch_events where organization_id = org)
     or exists (select 1 from public.planning_customer_commitments where organization_id = org)
    then raise exception 'another organization could read dispatch rows'; end if;
end;
$$;

-- A dispatch sent again under its key: unchanged content answers the first
-- dispatch, changed content is refused and changes nothing.
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- The dispatch's id, or the refusal. Each call carries another readiness
-- picture, as the server composes it anew on each press.
create function pg_temp.issue_answer(
  visit uuid, job uuid, recipients uuid[], note text, attempt uuid,
  actor uuid default '77000000-0000-4000-8000-000000000001'
) returns text language plpgsql as $$
declare
  readiness constant text := gen_random_uuid()::text;
begin
  return public.issue_planning_dispatch(
    '77000000-0000-4000-8000-000000000010', actor, visit, job, recipients, note,
    jsonb_build_object('picture', readiness), md5(readiness) || md5(readiness), attempt
  )::text;
exception when raise_exception then
  return sqlerrm;
end;
$$;

-- Everything a dispatch writes in the two organizations of this test, to compare before and after.
create function pg_temp.dispatch_rows(
  organizations uuid[] default array[
    '77000000-0000-4000-8000-000000000010', '77000000-0000-4000-8000-000000000011'
  ]::uuid[]
) returns jsonb language sql as $$
  select jsonb_build_array(
    (select jsonb_agg(to_jsonb(entry) order by entry.id) from public.planning_dispatches entry
     where entry.organization_id = any (organizations)),
    (select jsonb_agg(to_jsonb(entry) order by entry.id) from public.planning_dispatch_revisions entry
     where entry.organization_id = any (organizations)),
    (select jsonb_agg(to_jsonb(entry) order by entry.id) from public.planning_dispatch_recipients entry
     where entry.organization_id = any (organizations)),
    (select jsonb_agg(to_jsonb(entry) order by entry.id) from public.planning_dispatch_events entry
     where entry.organization_id = any (organizations))
  );
$$;

-- A dispatch issued before the migration has no claim.
create function pg_temp.forget_claim(attempt uuid) returns void
language sql security definer set search_path = '' as $$
  delete from app_private.write_attempts claim
  where claim.organization_id = '77000000-0000-4000-8000-000000000010' and claim.attempt_key = attempt;
$$;
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;
do $$
declare
  org constant uuid := '77000000-0000-4000-8000-000000000010';
  repeated_job constant uuid := '77000000-0000-4000-8000-000000000024';
  other_job constant uuid := '77000000-0000-4000-8000-000000000025';
  foreign_job constant uuid := '77000000-0000-4000-8000-000000000026';
  attempt constant uuid := '77000000-0000-4000-8000-000000000050';
  visit_attempt constant uuid := '77000000-0000-4000-8000-000000000051';
  refused_attempt constant uuid := '77000000-0000-4000-8000-000000000052';
  note constant text := 'Schlüssel beim Hausmeister.';
  employee_record uuid;
  colleague_record uuid;
  both_records uuid[];
  visit uuid;
  first_answer text;
  rows_before jsonb;
begin
  select id into employee_record from public.employee_records
  where organization_id = org and user_id = '77000000-0000-4000-8000-000000000002';
  select id into colleague_record from public.employee_records
  where organization_id = org and user_id = '77000000-0000-4000-8000-000000000004';
  both_records := array[employee_record, colleague_record];
  select id into visit from public.planning_occurrences
  where job_id = '77000000-0000-4000-8000-000000000021' order by start_at limit 1;

  -- A job.
  first_answer := pg_temp.issue_answer(null, repeated_job, both_records, note, attempt);
  if not exists (select 1 from public.planning_dispatches
                 where id::text = first_answer and job_id = repeated_job)
    then raise exception 'the job was not dispatched: %', first_answer; end if;
  rows_before := pg_temp.dispatch_rows();
  if pg_temp.issue_answer(null, repeated_job, both_records, note, attempt) is distinct from first_answer
    then raise exception 'the same dispatch sent again did not answer the first one'; end if;
  if pg_temp.issue_answer(
       null, repeated_job, array[colleague_record, employee_record, colleague_record],
       '  ' || note || ' ', attempt
     ) is distinct from first_answer
    then raise exception 'the same recipients in another order were not a repeat'; end if;
  if pg_temp.issue_answer(null, repeated_job, both_records, 'Schlüssel beim Nachbarn.', attempt)
     is distinct from 'attempt_changed'
    then raise exception 'a repeat with a changed note was not refused'; end if;
  if pg_temp.issue_answer(null, repeated_job, both_records, null, attempt) is distinct from 'attempt_changed'
    then raise exception 'a repeat without its note was not refused'; end if;
  if pg_temp.issue_answer(null, repeated_job, array[employee_record], note, attempt)
     is distinct from 'attempt_changed'
    then raise exception 'a repeat with changed recipients was not refused'; end if;
  if pg_temp.issue_answer(null, other_job, both_records, note, attempt) is distinct from 'attempt_changed'
    then raise exception 'a repeat for another job was not refused'; end if;
  if pg_temp.issue_answer(visit, null, null, note, attempt) is distinct from 'attempt_changed'
    then raise exception 'a repeat for a visit instead of the job was not refused'; end if;
  if pg_temp.dispatch_rows() is distinct from rows_before
    then raise exception 'a repeated or refused dispatch changed rows'; end if;

  -- A visit: its recipients are the assigned people, so sent ones never count.
  first_answer := pg_temp.issue_answer(visit, null, null, null, visit_attempt);
  if not exists (select 1 from public.planning_dispatches
                 where id::text = first_answer and occurrence_id = visit)
    then raise exception 'the visit was not dispatched: %', first_answer; end if;
  rows_before := pg_temp.dispatch_rows();
  if pg_temp.issue_answer(visit, null, array[colleague_record], '', visit_attempt) is distinct from first_answer
    then raise exception 'the same visit sent again did not answer the first dispatch'; end if;
  if pg_temp.issue_answer(visit, null, null, note, visit_attempt) is distinct from 'attempt_changed'
    then raise exception 'a repeat of a visit with a changed note was not refused'; end if;

  -- Without a claim the first repeat is answered unchecked, and its content is the claim from then on.
  perform pg_temp.forget_claim(visit_attempt);
  if pg_temp.issue_answer(visit, null, null, note, visit_attempt) is distinct from first_answer
    then raise exception 'a dispatch from before the claims was not answered'; end if;
  if pg_temp.issue_answer(visit, null, null, null, visit_attempt) is distinct from 'attempt_changed'
    then raise exception 'the first repeat of an older dispatch did not claim its key'; end if;
  if pg_temp.dispatch_rows() is distinct from rows_before
    then raise exception 'a repeated or refused visit dispatch changed rows'; end if;

  -- A refused attempt keeps nothing: the corrected one under its key is a first attempt.
  if pg_temp.issue_answer(null, other_job, '{}', note, refused_attempt)
     is distinct from 'dispatch_requires_recipients'
    then raise exception 'a job dispatch without recipients was not refused'; end if;
  if pg_temp.issue_answer(null, foreign_job, both_records, note, refused_attempt)
     is distinct from 'dispatch_job_not_found'
    then raise exception 'another organization''s job was not refused'; end if;
  if pg_temp.issue_answer(
       null, other_job, both_records, note, refused_attempt, '77000000-0000-4000-8000-000000000003'
     ) is distinct from 'not_authorized'
    then raise exception 'an actor of another organization was not refused'; end if;
  if pg_temp.issue_answer(
       null, other_job, both_records, note, refused_attempt, '77000000-0000-4000-8000-000000000002'
     ) is distinct from 'not_authorized'
    then raise exception 'an employee could issue a dispatch'; end if;
  if pg_temp.dispatch_rows() is distinct from rows_before
    then raise exception 'a refused first attempt changed rows'; end if;
  first_answer := pg_temp.issue_answer(null, other_job, both_records, note, refused_attempt);
  if not exists (select 1 from public.planning_dispatches
                 where id::text = first_answer and job_id = other_job)
    then raise exception 'a corrected attempt was not dispatched: %', first_answer; end if;
end;
$$;

rollback;
