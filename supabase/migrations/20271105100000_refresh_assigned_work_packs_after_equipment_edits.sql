-- Field workers read an authorized projection, never the manager-only Anlage
-- row. Reuse the published job root to invalidate their open work packs.
-- Jobs' existing SELECT policy delivers this signal only to current managers
-- and assignees. No Anlage fact or additional client grant crosses that boundary.
create function app_private.signal_equipment_field_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.jobs job set updated_at = now()
  where job.organization_id = new.organization_id
    and exists (
      select 1 from public.installed_equipment_work_links link
      where link.organization_id = new.organization_id
        and link.equipment_id = new.id
        and link.job_id = job.id
    );
  return new;
end;
$$;
revoke all on function app_private.signal_equipment_field_change() from public, anon, authenticated;

-- Private facts, history appends and work-link version bumps do not change
-- the card. Avoid sending a second job refresh for those writes.
create trigger signal_equipment_field_change
  after update on public.installed_equipment
  for each row when (
    row(old.name, old.category, old.subtype, old.state, old.manufacturer,
        old.model, old.location_detail, old.source_number, old.voided_at)
    is distinct from
    row(new.name, new.category, new.subtype, new.state, new.manufacturer,
        new.model, new.location_detail, new.source_number, new.voided_at)
  )
  execute function app_private.signal_equipment_field_change();
