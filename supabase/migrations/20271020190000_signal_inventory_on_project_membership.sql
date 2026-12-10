-- Creating, moving or deleting a project's job can change the project's derived
-- cancellation without an execution event. Signal every such membership change
-- instead of comparing cancellation: a signal only makes an open Lager page
-- re-read, while a comparison needs serialized baselines and their lock cycles.
-- Keep one owner of signal coalescing for membership, execution events and
-- metadata. The deferred triggers take the signal row lock only at commit,
-- after the mutation's row locks, and write each organization's signal once.
-- Every organization has its signal row from its creation on, so a signal
-- only updates that row and never checks the organization's key: an insert's
-- key check would wait for an organization row held FOR UPDATE (its deletion,
-- which waits for the mutation's rows, or a settings save) and could deadlock.
insert into public.inventory_page_signals (organization_id)
  select organization.id from public.organizations organization
  on conflict (organization_id) do nothing;

create or replace function app_private.seed_inventory_page_signal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.inventory_page_signals (organization_id) values (new.id)
    on conflict (organization_id) do nothing;
  return null;
end $$;
revoke all on function app_private.seed_inventory_page_signal() from public, anon, authenticated, service_role;
create trigger organizations_seed_inventory_page_signal after insert on public.organizations
  for each row execute function app_private.seed_inventory_page_signal();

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
  update public.inventory_page_signals set updated_at = now()
    where organization_id = v_organization_id and updated_at is distinct from now();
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
