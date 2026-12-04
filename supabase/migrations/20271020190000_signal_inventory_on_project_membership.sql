-- A project's own demand follows derived cancellation. Capture its state before
-- the first membership write, then compare with the final transaction state.
-- Transaction-local settings roll back with a savepoint and expire at commit.
create function app_private.capture_inventory_project_cancellation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  project_id uuid;
  project_ids uuid[] := '{}';
  setting text;
begin
  if tg_op <> 'INSERT' then project_ids := array_append(project_ids, old.project_id); end if;
  if tg_op <> 'DELETE' then project_ids := array_append(project_ids, new.project_id); end if;
  -- Pin the destination's normal FK lock before any membership lock. A
  -- project deletion can then finish its child writes before a move waits on
  -- their advisory lock, rather than closing a job / advisory / parent cycle.
  if tg_op <> 'DELETE' then
    perform project.id from public.projects project where project.id = new.project_id for key share;
  end if;
  -- The writer owns its job; take no other job or source-parent row lock.
  -- Order both sides of a move and hold them through the deferred check and commit.
  for project_id in select distinct affected.id from unnest(project_ids) affected(id)
    where affected.id is not null order by affected.id
  loop
    -- A project cascade has already removed its parent. It has no demand to
    -- invalidate and must not wait on a membership writer's advisory lock.
    if not exists (select 1 from public.projects project where project.id = project_id) then continue; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'inventory_project_membership:' || project_id::text, 0));
    setting := 'app.inventory_cancelled_' || replace(project_id::text, '-', '_');
    if nullif(current_setting(setting, true), '') is null then
      perform set_config(setting,
        (app_private.resolve_project_execution_state(project_id) = 'cancelled')::text, true);
    end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.capture_inventory_project_cancellation() from public, anon, authenticated, service_role;

create trigger jobs_capture_inventory_insert before insert on public.jobs
  for each row when (new.project_id is not null)
  execute function app_private.capture_inventory_project_cancellation();
create trigger jobs_capture_inventory_move before update of project_id on public.jobs
  for each row when (old.project_id is distinct from new.project_id)
  execute function app_private.capture_inventory_project_cancellation();
create trigger jobs_capture_inventory_delete before delete on public.jobs
  for each row when (old.project_id is not null and not coalesce(old.organization_id::text = any (
    pg_catalog.string_to_array(pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.capture_inventory_project_cancellation();

-- Keep one owner of signal coalescing for membership, execution events and
-- metadata. Defer the signal lock until the mutation has acquired its row locks.
create or replace function app_private.signal_inventory_page()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_organization_id uuid;
  project_id uuid;
  project_ids uuid[] := '{}';
  was_cancelled boolean;
  is_cancelled boolean;
  cancellation_changed boolean := false;
begin
  if tg_table_name = 'jobs' then
    if tg_op <> 'INSERT' then project_ids := array_append(project_ids, old.project_id); end if;
    if tg_op <> 'DELETE' then project_ids := array_append(project_ids, new.project_id); end if;
    foreach project_id in array project_ids loop
      if project_id is null then continue; end if;
      was_cancelled := nullif(current_setting(
        'app.inventory_cancelled_' || replace(project_id::text, '-', '_'), true), '')::boolean;
      is_cancelled := app_private.resolve_project_execution_state(project_id) = 'cancelled';
      -- A deleted project has no demand left to invalidate here.
      if is_cancelled is not null and was_cancelled is not null and was_cancelled <> is_cancelled then
        cancellation_changed := true;
        exit;
      end if;
    end loop;
    if not cancellation_changed then return null; end if;
  elsif tg_op = 'UPDATE' then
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
