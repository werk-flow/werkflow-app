-- Each visit action checks the manager and claims the dialog key first.
-- Completion then locks the operation, equipment lineage and due item.
-- Creation locks the job number, then the link operation and due items by id.
-- A miss locks the operation and due item. CREATE OR REPLACE keeps the grants.

-- retry-key: own-comparison — the claim uses due_complete and older events compare the reason and completion payload
create or replace function public.complete_maintenance_visit(
  p_organization_id uuid,
  p_maintenance_due_work_id uuid,
  p_expected_version bigint,
  p_scope_outcome public.maintenance_scope_outcome,
  p_completed_on date,
  p_work_artifact_revision_ids uuid[],
  p_reason text,
  p_defects text[],
  p_next_action public.maintenance_next_action,
  p_next_action_owner_id uuid,
  p_next_action_target_date date,
  p_next_action_note text,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.maintenance_due_work
language plpgsql security definer set search_path = ''
as $$
declare
  v_status_before public.maintenance_due_work.status%type;
  v_after public.maintenance_due_work%rowtype;
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  perform app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_idempotency_key, 'due_complete',
    jsonb_build_array(
      p_maintenance_due_work_id, p_scope_outcome, p_completed_on, p_work_artifact_revision_ids,
      (select array_agg(btrim(defect) order by position)
       from unnest(p_defects) with ordinality as item(defect, position)
       where nullif(btrim(defect), '') is not null),
      p_next_action, p_next_action_owner_id, p_next_action_target_date,
      nullif(btrim(p_next_action_note), ''), nullif(btrim(p_reason), '')
    )
  );
  perform app_private.lock_maintenance_operation(p_organization_id, 'due_complete', p_idempotency_key);
  -- Older completions have no claim. The inner comparison covers the payload,
  -- but the event stores the reason separately.
  if exists (
    select 1 from public.maintenance_due_work_events event
    where event.organization_id = p_organization_id and event.request_operation = 'due_complete'
      and event.idempotency_key = p_idempotency_key
      and event.reason is distinct from nullif(btrim(p_reason), '')
  ) then raise exception 'attempt_changed'; end if;
  select due_work.status into v_status_before from public.maintenance_due_work due_work
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id;
  -- Two completions on one Anlage or its Vorgänger would each miss the
  -- finding the other writes: lock the whole lineage the closing reads.
  perform 1 from public.installed_equipment equipment
  where equipment.organization_id = p_organization_id
    and equipment.id in (
      select lineage_id from public.list_installed_equipment_lineage(
        p_organization_id,
        array(
          select link.equipment_id
          from public.maintenance_due_work due_work
          join public.maintenance_plan_revision_equipment link
            on link.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
           and link.organization_id = due_work.organization_id
          where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id
        )
      ) as lineage_id
    )
  order by equipment.id
  for no key update;
  v_after := app_private.complete_maintenance_due_work_with_next_action(
    p_organization_id, p_maintenance_due_work_id, p_expected_version, p_scope_outcome,
    p_completed_on, p_work_artifact_revision_ids, p_reason, p_defects, p_next_action,
    p_next_action_owner_id, p_next_action_target_date, p_next_action_note, p_actor_id, p_idempotency_key,
    false
  );
  -- Only this call's completion closes Mängel; a replay returns the recorded one.
  if v_status_before = 'visit_created' then
    perform app_private.resolve_open_maintenance_visit_findings(
      p_organization_id, p_maintenance_due_work_id, p_actor_id
    );
  end if;
  return v_after;
end;
$$;

-- retry-key: own-comparison — create_maintenance_visit claims the selected due items and reason before allocating a job number
create or replace function public.create_maintenance_visit_job(
  p_organization_id uuid,
  p_actor_id uuid,
  p_maintenance_due_work_ids uuid[],
  p_expected_versions bigint[],
  p_reason text,
  p_idempotency_key uuid,
  p_job jsonb,
  p_selected_user_ids uuid[],
  p_assessed_for_date date,
  p_selected_employee_record_ids uuid[],
  p_requirements_snapshot jsonb,
  p_coverage_snapshot jsonb,
  p_coverage_fingerprint text,
  p_override_reason text,
  p_team_source_id uuid,
  p_record_assessment boolean,
  p_template_version_id uuid,
  p_template_assessment boolean
)
returns public.jobs
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_job public.jobs;
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  if p_job ? 'job_number' then raise exception 'invalid_input'; end if;

  -- The server may prepare a different job from the same selection on a retry.
  if not app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_idempotency_key, 'create_maintenance_visit',
    jsonb_build_array(
      array(select id from unnest(p_maintenance_due_work_ids) as due(id) order by id),
      nullif(btrim(p_reason), '')
    )
  ) then
    select job.* into strict v_job from public.jobs job
    where job.organization_id = p_organization_id and job.id in (
      select (event.request_payload->>'jobId')::uuid from public.maintenance_due_work_events event
      where event.organization_id = p_organization_id and event.idempotency_key = p_idempotency_key
        and event.request_operation like 'due_visit_link:%'
    );
    return v_job;
  end if;

  -- The same lock app_private.create_job_record takes before its number check.
  perform pg_advisory_xact_lock(hashtextextended('job_number:' || p_organization_id::text, 0));
  v_job := app_private.create_job_record(
    p_organization_id, p_actor_id,
    p_job || jsonb_build_object('job_number', public.generate_job_number(p_organization_id)),
    p_selected_user_ids, p_assessed_for_date, p_selected_employee_record_ids,
    p_requirements_snapshot, p_coverage_snapshot, p_coverage_fingerprint, p_override_reason,
    p_team_source_id, p_record_assessment, p_template_version_id, p_template_assessment
  );

  perform public.link_maintenance_due_visit(
    p_organization_id, p_maintenance_due_work_ids, v_job.id, null, p_expected_versions,
    p_reason, p_actor_id, p_idempotency_key
  );

  return v_job;
end;
$$;

-- retry-key: own-comparison — the claim uses due_visit_missed and older events compare the due item and missed visit payload
create or replace function public.record_maintenance_visit_missed(
  p_organization_id uuid,
  p_maintenance_due_work_id uuid,
  p_expected_version bigint,
  p_missed_reason public.maintenance_missed_visit_reason,
  p_note text,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.maintenance_due_work
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing public.maintenance_due_work_events%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payload jsonb := jsonb_build_object('missedReason', p_missed_reason, 'note', v_note);
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  perform app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_idempotency_key, 'due_visit_missed',
    jsonb_build_array(p_maintenance_due_work_id, p_missed_reason, v_note)
  );
  perform app_private.lock_maintenance_operation(p_organization_id, 'due_visit_missed', p_idempotency_key);
  if p_missed_reason is null or p_missed_reason = 'job_cancelled' then
    raise exception 'maintenance_missed_reason_invalid';
  end if;
  if (p_missed_reason = 'other' and v_note is null)
     or (v_note is not null and length(v_note) not between 3 and 1000) then
    raise exception 'maintenance_reason_required';
  end if;
  select * into v_existing from public.maintenance_due_work_events event
  where event.organization_id = p_organization_id and event.request_operation = 'due_visit_missed'
    and event.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.maintenance_due_work_id <> p_maintenance_due_work_id
       or v_existing.request_payload <> v_payload then raise exception 'maintenance_idempotency_conflict'; end if;
    return (select due_work from public.maintenance_due_work due_work
      where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id);
  end if;
  return app_private.reopen_missed_maintenance_due_work(
    p_organization_id, p_maintenance_due_work_id, p_expected_version, p_missed_reason, v_note,
    p_actor_id, 'due_visit_missed', p_idempotency_key, v_payload
  );
end;
$$;
