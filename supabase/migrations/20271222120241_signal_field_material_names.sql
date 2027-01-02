-- Reuse the contact trigger's assignment selection, lock order and failure handling.
comment on table public.job_equipment_signals is
  'An assigned employee reads the job again when equipment, customer, site, contact, article name, unit, type or storage location name changes. The signal contains only ids and a timestamp.';

create or replace function app_private.signal_field_contact_change()
returns trigger language plpgsql security definer set search_path = ''
-- Below deadlock_timeout and the caller's statement timeout, so a blocked
-- signal gives way before the office's save does.
set lock_timeout = '500ms'
as $$
declare
  v_job_ids uuid[];
begin
  if tg_table_name = 'clients' then
    -- A job in a project shows the project's customer.
    v_job_ids := array(
      select job.id from public.jobs job
      where job.organization_id = new.organization_id
        and job.client_id = new.id and job.project_id is null
      union all
      select job.id from public.projects project
      join public.jobs job on job.project_id = project.id
        and job.organization_id = new.organization_id
      where project.organization_id = new.organization_id and project.client_id = new.id
    );
  elsif tg_table_name = 'client_sites' then
    v_job_ids := array(
      select job.id from public.jobs job
      where job.organization_id = new.organization_id and job.site_id = new.id
    );
  elsif tg_table_name = 'client_contacts' then
    v_job_ids := array(
      select job.id from public.jobs job
      where job.organization_id = new.organization_id and job.contact_id = new.id
    );
  else
    -- The field list shows the article and the preferred Lager of each
    -- non-cancelled job line. A project's own material stays in the office.
    v_job_ids := array(
      select line.job_id from public.job_material_lines line
      where line.organization_id = new.organization_id
        and line.job_id is not null and line.status <> 'cancelled'
        and ((tg_table_name = 'inventory_items' and line.item_id = new.id)
          or (tg_table_name = 'inventory_locations' and line.preferred_location_id = new.id))
    );
  end if;

  -- One row per person is enough: the page reads again on any own signal.
  -- An assignment locked for removal is skipped, so this never waits for a
  -- team change. Signal rows are taken in assignment order, as for an Anlage.
  insert into public.job_equipment_signals (assignment_id, organization_id, user_id)
  select assignment.id, assignment.organization_id, assignment.user_id
  from public.job_assignments assignment
  where assignment.id in (
    select distinct on (team.user_id) team.id
    from public.job_assignments team
    where team.organization_id = new.organization_id and team.job_id = any (v_job_ids)
    order by team.user_id, team.id
  )
  order by assignment.id
  for key share of assignment skip locked
  on conflict (assignment_id, user_id) do update set updated_at = now();
  return null;
exception when others then
  -- The correction matters more than its signal. The page catches up on its
  -- next event or return. The code alone: a message could name a row.
  raise warning 'field job signal skipped: table %, sqlstate %', tg_table_name, sqlstate;
  return null;
end;
$$;
revoke all on function app_private.signal_field_contact_change() from public, anon, authenticated, service_role;

create trigger signal_field_material_change after update on public.inventory_items
  for each row when (
    row(old.name, old.unit, old.item_type) is distinct from row(new.name, new.unit, new.item_type)
  )
  execute function app_private.signal_field_contact_change();
create trigger signal_field_material_change after update on public.inventory_locations
  for each row when (old.name is distinct from new.name)
  execute function app_private.signal_field_contact_change();
