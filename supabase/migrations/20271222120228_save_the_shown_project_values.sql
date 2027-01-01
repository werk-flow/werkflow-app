-- Save only the project fields the person edited (werk-flow/werkflow-planning#1540).
-- The previous build keeps update_project_with_jobs. Inline edits can omit _expected.
-- Locks: actor, project, number, jobs. Creation and offer conversion number new rows. Suspension locks access without locking work.
create function public.update_shown_project(
  p_organization_id uuid,
  p_actor_id uuid,
  p_project_id uuid,
  p_changes jsonb
)
returns public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected jsonb := p_changes -> '_expected';
  v_project public.projects;
begin
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);

  if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'invalid_input'; end if;
  p_changes := p_changes - '_expected';
  -- Check the same columns as the writer before a repeat can bypass it.
  if app_private.work_edit_assignments(p_changes, array[
    'name', 'description', 'client_id', 'site_id', 'contact_id', 'project_number',
    'planned_start_date', 'planned_end_date'
  ]) is null then raise exception 'invalid_input'; end if;
  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then raise exception 'invalid_input'; end if;
    -- The customer and its site and contact depend on each other.
    if not (v_expected ?& array(select jsonb_object_keys(p_changes)))
      or (p_changes ? 'client_id' and not v_expected ?& array['site_id', 'contact_id'])
      or exists (
        select 1 from jsonb_object_keys(v_expected) field
        where not (p_changes ? field)
          and not (field = 'client_id' and p_changes ?| array['site_id', 'contact_id'])
          and not (field in ('site_id', 'contact_id') and p_changes ? 'client_id')
      ) then raise exception 'invalid_input'; end if;
  end if;

  select * into v_project from public.projects project
  where project.organization_id = p_organization_id and project.id = p_project_id
  for no key update;
  if not found then raise exception 'project_not_found'; end if;

  -- Only an exact repeat can skip the write. A save may trim a stored value.
  if v_expected is null or to_jsonb(v_project) <> to_jsonb(jsonb_populate_record(v_project, p_changes)) then
    if v_expected is not null and not app_private.shows_same_values(
      to_jsonb(v_project), to_jsonb(jsonb_populate_record(v_project, v_expected))
    ) then raise exception 'project_changed'; end if;
    -- Another customer takes the site and contact away. Decide it under the lock: a repeat keeps the new customer's own.
    if p_changes ? 'client_id' and (p_changes ->> 'client_id')::uuid is distinct from v_project.client_id then
      p_changes := '{"site_id":null,"contact_id":null}'::jsonb || p_changes;
    end if;
    v_project := public.update_project_with_jobs(p_organization_id, p_project_id, p_changes);
  end if;

  -- A scheduled suspension can fall due during any wait, even for an exact repeat.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then raise exception 'not_authorized'; end if;
  return v_project;
end;
$$;

revoke all on function public.update_shown_project(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_shown_project(uuid, uuid, uuid, jsonb) to service_role;
