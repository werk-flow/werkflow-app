-- Creating, moving or deleting a project's job can change the project's derived
-- cancellation without an execution event. Signal every such membership change
-- instead of comparing cancellation: a signal only makes an open Lager page
-- re-read, while a comparison needs serialized baselines and their lock cycles.
-- Keep one owner of signal coalescing for membership, execution events and
-- metadata. The deferred triggers take the signal row lock only at commit,
-- after the mutation's row locks, and write each organization's signal once.
-- The organization's key lock skips a row its deletion holds: that deletion
-- waits for the mutation's rows, so waiting for it in turn would deadlock the
-- first signal's foreign-key check, and a deleted organization has no page.
create or replace function app_private.signal_inventory_page()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_organization_id uuid;
begin
  if tg_op = 'UPDATE' and tg_table_name <> 'jobs' then
    if tg_table_name = 'inventory_items' then
      if (new.name, new.unit, new.is_active, new.track_quantity)
        is not distinct from (old.name, old.unit, old.is_active, old.track_quantity) then return null; end if;
    elsif (new.name, new.is_active) is not distinct from (old.name, old.is_active) then return null;
    end if;
  end if;
  if tg_op = 'DELETE' then v_organization_id := old.organization_id;
  else v_organization_id := new.organization_id; end if;
  insert into public.inventory_page_signals (organization_id)
    select organization.id from public.organizations organization where organization.id = v_organization_id
      for key share skip locked
    on conflict (organization_id) do update set updated_at = excluded.updated_at
    where public.inventory_page_signals.updated_at is distinct from excluded.updated_at;
  return null;
end $$;
revoke all on function app_private.signal_inventory_page() from public, anon, authenticated, service_role;

create constraint trigger jobs_inventory_insert_signal after insert on public.jobs
  deferrable initially deferred for each row when (new.project_id is not null)
  execute function app_private.signal_inventory_page();
create constraint trigger jobs_inventory_move_signal after update on public.jobs
  deferrable initially deferred for each row when (old.project_id is distinct from new.project_id)
  execute function app_private.signal_inventory_page();
create constraint trigger jobs_inventory_delete_signal after delete on public.jobs
  deferrable initially deferred for each row
  when (old.project_id is not null and not coalesce(old.organization_id::text = any (
    pg_catalog.string_to_array(pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.signal_inventory_page();
