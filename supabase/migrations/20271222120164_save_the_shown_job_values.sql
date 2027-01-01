-- An edit of an Auftrag covers only what the person saw (werk-flow/werkflow-planning#1540).
-- The form sent every field with the value it had when the form opened, so a save put back
-- what somebody else had changed in the meantime.
--
-- p_changes may now carry _expected: for each edited column the value the form opened with,
-- and under selected_user_ids the team, whenever the call replaces the assignments. The
-- function compares both under the job row lock it already takes, and refuses the whole edit
-- with job_changed when the job holds others. A job that already holds the new values is the
-- same save again, after its answer was lost: it succeeds and writes nothing, no assessment
-- of the team either. The team counts as one value, whatever its order.
--
-- The server derives a project's customer, an Einsatzort or Ansprechpartner cleared with its
-- customer, and the status of a parked job that gets a date. These four columns may come
-- without an opened value; lib/jobs/action-schemas.ts requires one for each edited field.
-- An edit of the customer may also name the project it was checked against, and the other way
-- round, so a customer and a project saved at the same moment do not both pass.
--
-- Locks: the job row first, as before, then the number lock. Every function that adds people
-- to a job's team or takes them off locks the job row before it does so, so the compared team
-- stays until this call commits.
--
-- Expand-only: a call without _expected writes as before, which the previous build, the
-- calendar, the unpark and the links to a project use. Signature, security mode, search_path
-- and grants stay, and the rest of the body is that of 20261218090000.
-- Proven by supabase/tests/work_atomic_writes.sql.
--
-- Refusals: those of 20261004150000, job_changed, and invalid_input for an _expected that
-- leaves out an edited column or the replaced team, or names another one than the customer
-- or the project.

create or replace function public.update_job_with_assignments(p_organization_id uuid, p_job_id uuid, p_actor_id uuid, p_changes jsonb, p_replace_assignments boolean, p_selected_user_ids uuid[], p_assessed_for_date date, p_selected_employee_record_ids uuid[], p_requirements_snapshot jsonb, p_coverage_snapshot jsonb, p_coverage_fingerprint text, p_override_reason text, p_team_source_id uuid, p_record_assessment boolean)
 RETURNS jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_assignments text := app_private.work_edit_assignments(p_changes - '_expected', array[
    'title', 'description', 'project_id', 'client_id', 'site_id', 'contact_id', 'job_number',
    'priority', 'planned_date', 'planned_time', 'estimated_duration_minutes',
    'planned_working_minutes', 'location', 'source_number', 'status'
  ]);
  v_expected jsonb := p_changes -> '_expected';
  v_expected_team jsonb := v_expected -> 'selected_user_ids';
  v_team uuid[];
  v_job public.jobs;
  v_shown public.jobs;
  v_previous_project_id uuid;
begin
  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then raise exception 'invalid_input'; end if;
    p_changes := p_changes - '_expected';
    v_expected := v_expected - 'selected_user_ids';
    if not (p_changes ?& array(select jsonb_object_keys(v_expected - array['project_id', 'client_id'])))
      or not (v_expected ?& array(
        select change_key from jsonb_object_keys(p_changes) change_key
        where change_key <> all (array['client_id', 'site_id', 'contact_id', 'status'])
      ))
      or coalesce(p_replace_assignments, false)
        is distinct from coalesce(jsonb_typeof(v_expected_team) = 'array', false) then
      raise exception 'invalid_input';
    end if;
  end if;
  -- An edit only takes a parked job back into the plan; every other status
  -- change has its own workflow.
  if p_changes ? 'status' and p_changes ->> 'status' is distinct from 'nicht_bearbeitet' then
    raise exception 'invalid_input';
  end if;
  if v_assignments is null and not coalesce(p_replace_assignments, false) then
    raise exception 'invalid_input';
  end if;

  select * into v_job from public.jobs job
  where job.organization_id = p_organization_id and job.id = p_job_id
  for no key update;
  if not found then raise exception 'job_not_found'; end if;
  v_previous_project_id := v_job.project_id;

  if v_expected is not null then
    -- The forms show a time to the minute.
    v_shown := v_job;
    v_shown.planned_time := date_trunc('minute', v_job.planned_time);
    select coalesce(array_agg(assignment.user_id), '{}'::uuid[]) into v_team
    from public.job_assignments assignment where assignment.job_id = p_job_id;
    if app_private.shows_same_values(
      to_jsonb(v_shown), to_jsonb(jsonb_populate_record(v_shown, p_changes))
    ) and (
      not coalesce(p_replace_assignments, false)
      or (v_team <@ p_selected_user_ids and v_team @> p_selected_user_ids)
    ) then
      return v_job;
    end if;
    if not app_private.shows_same_values(
      to_jsonb(v_shown), to_jsonb(jsonb_populate_record(v_shown, v_expected))
    ) or (
      coalesce(p_replace_assignments, false)
      and not (to_jsonb(v_team) <@ v_expected_team and to_jsonb(v_team) @> v_expected_team)
    ) then
      raise exception 'job_changed';
    end if;
  end if;

  -- A new number waits for the creations and edits that check and take one
  -- (app_private.create_job_record takes the same lock); the check below runs
  -- after it.
  if p_changes ? 'job_number' and p_changes ->> 'job_number' is distinct from v_job.job_number then
    perform pg_advisory_xact_lock(hashtextextended('job_number:' || p_organization_id::text, 0));
  end if;

  if v_assignments is not null then
    execute format(
      'update public.jobs job set %s
       from jsonb_populate_record(null::public.jobs, $1) changes
       where job.organization_id = $2 and job.id = $3
       returning job.*',
      v_assignments
    ) into v_job using p_changes, p_organization_id, p_job_id;

    if btrim(v_job.title) = '' and coalesce(btrim(v_job.description), '') = '' then
      raise exception 'title_or_description_required';
    end if;
    if v_job.project_id is not null and p_changes ? 'project_id' and not exists (
      select 1 from public.projects project
      where project.organization_id = p_organization_id and project.id = v_job.project_id
    ) then
      raise exception 'project_not_found';
    end if;
    if p_changes ? 'job_number' and v_job.job_number is not null and exists (
      select 1 from public.jobs other
      where other.organization_id = p_organization_id
        and other.job_number = v_job.job_number
        and other.id <> p_job_id
    ) then
      raise exception 'job_number_taken';
    end if;
    if p_changes ?| array['project_id', 'client_id', 'site_id', 'contact_id'] then
      perform app_private.assert_work_customer_references(
        p_organization_id, v_job.client_id, v_job.site_id, v_job.contact_id
      );
    end if;
    -- Every function that adds a line to a job locks the job row first, so
    -- this update reaches every line of the job.
    if v_job.project_id is distinct from v_previous_project_id then
      update public.job_material_lines line
      set project_id = v_job.project_id
      where line.organization_id = p_organization_id and line.job_id = p_job_id;
    end if;
  end if;

  if coalesce(p_replace_assignments, false) then
    perform public.replace_job_assignments_with_assessment(
      p_organization_id, p_job_id, p_selected_user_ids, p_actor_id, p_assessed_for_date,
      p_selected_employee_record_ids, p_requirements_snapshot, p_coverage_snapshot,
      p_coverage_fingerprint, p_override_reason, p_team_source_id, p_record_assessment
    );
  end if;

  return v_job;
end;
$function$;
