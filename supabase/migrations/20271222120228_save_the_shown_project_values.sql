-- Compare edited project fields with their opening values (werk-flow/werkflow-planning#1540).
-- Without _expected the previous build still writes as in 20261005100000. The signature,
-- security mode, search_path and service_role grant stay unchanged.
-- Keep the lock order of that function: project, optional project number lock shared with
-- create_project_record, then the project's jobs on a customer change.
-- supabase/tests/work_atomic_writes.sql covers project_changed, invalid_input and retries.
create or replace function public.update_project_with_jobs(
  p_organization_id uuid,
  p_project_id uuid,
  p_changes jsonb
)
returns public.projects
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_expected jsonb := p_changes -> '_expected';
  v_assignments text;
  v_previous_client_id uuid;
  v_project public.projects;
begin
  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then raise exception 'invalid_input'; end if;
    p_changes := p_changes - '_expected';
    -- A customer change can clear both references. Either reference also depends on the customer.
    if exists (
      select 1 from jsonb_object_keys(p_changes) field
      where not (v_expected ? field)
        and not (p_changes ? 'client_id' and field in ('site_id', 'contact_id'))
    ) or exists (
      select 1 from jsonb_object_keys(v_expected) field
      where not (p_changes ? field)
        and not (field = 'client_id' and p_changes ?| array['site_id', 'contact_id'])
    ) then raise exception 'invalid_input'; end if;
  end if;
  v_assignments := app_private.work_edit_assignments(p_changes, array[
    'name', 'description', 'client_id', 'site_id', 'contact_id', 'project_number',
    'planned_start_date', 'planned_end_date'
  ]);
  if v_assignments is null then raise exception 'invalid_input'; end if;

  select * into v_project from public.projects project
  where project.organization_id = p_organization_id and project.id = p_project_id
  for no key update;
  if not found then raise exception 'project_not_found'; end if;

  if v_expected is not null then
    -- Only an exact repeat can skip the write. A save may trim a stored value.
    if to_jsonb(v_project) = to_jsonb(jsonb_populate_record(v_project, p_changes)) then
      return v_project;
    end if;
    if not app_private.shows_same_values(
      to_jsonb(v_project), to_jsonb(jsonb_populate_record(v_project, v_expected))
    ) then raise exception 'project_changed'; end if;
  end if;
  v_previous_client_id := v_project.client_id;

  -- A new number waits for the creations and edits that check and take one
  -- (app_private.create_project_record takes the same lock); the check below runs
  -- after it.
  if p_changes ? 'project_number'
    and p_changes ->> 'project_number' is distinct from v_project.project_number then
    perform pg_advisory_xact_lock(hashtextextended('project_number:' || p_organization_id::text, 0));
  end if;

  execute format(
    'update public.projects project set %s
     from jsonb_populate_record(null::public.projects, $1) changes
     where project.organization_id = $2 and project.id = $3
     returning project.*',
    v_assignments
  ) into v_project using p_changes, p_organization_id, p_project_id;

  if btrim(v_project.name) = '' and coalesce(btrim(v_project.description), '') = '' then
    raise exception 'name_or_description_required';
  end if;
  if p_changes ? 'project_number' and v_project.project_number is not null and exists (
    select 1 from public.projects other
    where other.organization_id = p_organization_id
      and other.project_number = v_project.project_number
      and other.id <> p_project_id
  ) then
    raise exception 'project_number_taken';
  end if;
  if p_changes ?| array['client_id', 'site_id', 'contact_id'] then
    perform app_private.assert_work_customer_references(
      p_organization_id, v_project.client_id, v_project.site_id, v_project.contact_id
    );
  end if;

  -- The previous customer's sites and contacts no longer fit the jobs.
  if v_project.client_id is distinct from v_previous_client_id then
    update public.jobs job
    set client_id = v_project.client_id, site_id = null, contact_id = null
    where job.organization_id = p_organization_id and job.project_id = p_project_id;
  end if;

  return v_project;
end;
$$;
