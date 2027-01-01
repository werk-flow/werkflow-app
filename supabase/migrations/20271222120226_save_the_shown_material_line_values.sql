-- Older builds still update the table directly. The edit dialog now sends each
-- changed field with the value it showed when it opened.
create function public.update_job_material_line(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid,
  p_changes jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.job_material_lines;
  v_sent public.job_material_lines;
  v_expected jsonb := p_changes -> '_expected';
  v_assignments text;
begin
  -- As in remove_job_material_line, lock the manager, job and project before
  -- the line. The first read finds the work only. Decide on the locked row.
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  select job_id, project_id into v_line.job_id, v_line.project_id
  from public.job_material_lines
  where id = p_line_id and organization_id = p_organization_id;
  if not found then raise exception 'line_not_found'; end if;

  perform 1 from public.jobs job
  where job.id = v_line.job_id and job.organization_id = p_organization_id for key share;
  perform 1 from public.projects project
  where project.id = v_line.project_id and project.organization_id = p_organization_id for key share;
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id and line.status <> 'cancelled'
  for update;
  if not found then raise exception 'line_not_found'; end if;

  if jsonb_typeof(p_changes) is distinct from 'object'
    or jsonb_typeof(v_expected) is distinct from 'object' then
    raise exception 'invalid_input';
  end if;
  p_changes := p_changes - '_expected';
  v_assignments := app_private.work_edit_assignments(p_changes,
    array['item_id', 'preferred_location_id', 'planned_quantity', 'notes']);
  if v_assignments is null
    or not (v_expected ?& array(select jsonb_object_keys(p_changes)))
    or not (p_changes ?& array(select jsonb_object_keys(v_expected))) then
    raise exception 'invalid_input';
  end if;

  -- Both comparisons use the column scale. Only the conflict check ignores outer blanks.
  v_sent := jsonb_populate_record(v_line, p_changes);
  if to_jsonb(v_line) = to_jsonb(v_sent) then return p_line_id; end if;
  if not app_private.shows_same_values(
    to_jsonb(v_line), to_jsonb(jsonb_populate_record(v_line, v_expected))
  ) then
    raise exception 'line_changed';
  end if;

  if v_sent.item_id is distinct from v_line.item_id then
    if v_line.taken_quantity > 0 or v_line.returned_quantity > 0 then
      raise exception 'line_has_movements';
    end if;
    perform 1 from public.inventory_items item
    where item.id = v_sent.item_id and item.organization_id = p_organization_id for key share;
    if not found then raise exception 'item_not_found'; end if;
  end if;
  if v_sent.preferred_location_id is not null
    and v_sent.preferred_location_id is distinct from v_line.preferred_location_id then
    perform 1 from public.inventory_locations location
    where location.id = v_sent.preferred_location_id and location.organization_id = p_organization_id for key share;
    if not found then raise exception 'location_not_found'; end if;
  end if;

  -- Only the named columns fire their update triggers.
  execute format(
    'update public.job_material_lines line set %s
     from (select ($1).*) changes
     where line.organization_id = $2 and line.id = $3', v_assignments
  ) using v_sent, p_organization_id, p_line_id;
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return p_line_id;
end;
$$;
revoke all on function public.update_job_material_line(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_job_material_line(uuid, uuid, uuid, jsonb) to service_role;
