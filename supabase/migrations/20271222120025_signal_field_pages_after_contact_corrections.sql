-- A field worker's open job page shows the customer, the site and the contact,
-- but an employee may not select those rows, so Realtime sends them no event.
-- An edit of a shown column now writes the signal the page already reads.
comment on table public.job_equipment_signals is
  'Tells an assigned employee''s open job page to read again: an Anlage, or the job''s customer, site or contact, changed. Ids and a time only. The name dates from its first writer, the Anlage.';

create function app_private.signal_field_contact_change()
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
  else
    v_job_ids := array(
      select job.id from public.jobs job
      where job.organization_id = new.organization_id and job.contact_id = new.id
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
  raise warning 'field contact signal skipped: table %, sqlstate %', tg_table_name, sqlstate;
  return null;
end;
$$;
revoke all on function app_private.signal_field_contact_change() from public, anon, authenticated, service_role;

-- Only what the field page shows (lib/jobs/field-work-pack.ts).
create trigger signal_field_contact_change after update on public.clients
  for each row when (row(old.name, old.phone) is distinct from row(new.name, new.phone))
  execute function app_private.signal_field_contact_change();
create trigger signal_field_contact_change after update on public.client_sites
  for each row when (
    row(old.name, old.street, old.postal_code, old.city, old.access_notes)
    is distinct from
    row(new.name, new.street, new.postal_code, new.city, new.access_notes)
  ) execute function app_private.signal_field_contact_change();
create trigger signal_field_contact_change after update on public.client_contacts
  for each row when (row(old.name, old.role, old.phone) is distinct from row(new.name, new.role, new.phone))
  execute function app_private.signal_field_contact_change();
