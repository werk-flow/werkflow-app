-- Reservations hold stock for planned job material (werk-flow/werkflow-planning#648).
--
-- 1. inventory_reservations holds, per planned material line and Lager, the
--    quantity the office reserved. inventory_reservation_events is its
--    append-only history: every change with kind, signed quantity, the
--    quantity after it, actor, time and, for a take, its movement. Both tables
--    are server-only; the functions below are their only writers.
-- 2. A Lager never holds more reservations than stock. Every write that raises
--    a reservation locks the stock row first, and a trigger on
--    inventory_stock_levels refuses any write that would leave less stock than
--    reserved there with `stock_reserved`. That covers the office's removal,
--    transfer (also the employee transfer of werk-flow/werkflow-planning#647),
--    count booking and every later writer, without a session flag.
-- 3. A take is never refused for a reservation. record_inventory_movement
--    consumes the taken line's reservation at that Lager first, caps the line's
--    other reservations at its open quantity, and shortens other lines'
--    reservations, newest first, until they fit the stock after the take; all
--    before the stock row changes, under the stock row lock the take holds.
--    take_unplanned_inventory_material books through it.
-- 4. A line keeps at most its open quantity (planned minus taken) reserved:
--    a trigger refuses an edit that would lower it below the reservations,
--    swap the article or cancel the line while it holds reservations
--    (`material_line_reserved`). remove_job_material_line releases them first.
-- 5. Cancelling a job or project (a work_execution_events row with to_state
--    cancelled) releases the reservations of its own lines, attributed to the
--    person who cancelled; a reservation waits for a running cancellation and
--    is then refused. A job moved to another project keeps its lines and so
--    their reservations. Deleting a job or a line releases its reservations;
--    the history keeps the line's id. A take on a removed (cancelled) line is
--    refused.
-- 6. Every writer of an article's reservations takes one advisory lock per
--    article last, after the stock and line locks it needs, so crossed takes
--    never wait on each other's reservation rows. A change touches its line,
--    which Realtime publishes, so other sessions read the new availability.

create table public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_material_line_id uuid not null references public.job_material_lines (id) on delete cascade,
  item_id uuid not null references public.inventory_items (id),
  location_id uuid not null references public.inventory_locations (id),
  quantity numeric(12,3) not null check (quantity > 0),
  -- The order of reservations, also within one transaction: a take shortens the newest first.
  reserved_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  unique (job_material_line_id, location_id)
);
create index inventory_reservations_place_idx
  on public.inventory_reservations (organization_id, item_id, location_id);
create index inventory_reservations_item_idx on public.inventory_reservations (item_id);
create index inventory_reservations_location_idx on public.inventory_reservations (location_id);

create table public.inventory_reservation_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- No foreign key: the history outlives a deleted line, and its id stays stable.
  job_material_line_id uuid not null,
  item_id uuid not null references public.inventory_items (id),
  location_id uuid not null references public.inventory_locations (id),
  kind text not null check (kind in (
    'reserved', 'released', 'consumed', 'shortened', 'line_removed', 'work_cancelled'
  )),
  quantity_delta numeric(12,3) not null check (quantity_delta <> 0),
  quantity_after numeric(12,3) not null check (quantity_after >= 0),
  movement_id uuid references public.inventory_movements (id),
  -- Attribution without a foreign key, as the time ledger keeps it: a person
  -- who only reserved can still delete their account.
  actor_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  -- Insertion order, which decides a line's latest event whatever the clock does; created_at is for display.
  sequence bigint generated always as identity
);
create index inventory_reservation_events_line_idx
  on public.inventory_reservation_events (job_material_line_id, sequence desc);
create index inventory_reservation_events_org_idx on public.inventory_reservation_events (organization_id);
create index inventory_reservation_events_item_idx on public.inventory_reservation_events (item_id);
create index inventory_reservation_events_location_idx on public.inventory_reservation_events (location_id);
create index inventory_reservation_events_movement_idx on public.inventory_reservation_events (movement_id)
  where movement_id is not null;

alter table public.inventory_reservations enable row level security;
alter table public.inventory_reservation_events enable row level security;
revoke all on table public.inventory_reservations from public, anon, authenticated, service_role;
revoke all on table public.inventory_reservation_events from public, anon, authenticated, service_role;
grant select on table public.inventory_reservations to service_role;
grant select on table public.inventory_reservation_events to service_role;

-- The history is append-only, as the other inventory ledgers.
create trigger guard_inventory_reservation_events_append_only
before update or delete on public.inventory_reservation_events
for each row execute function app_private.guard_inventory_ledger_append_only();

-- The lock every writer of an article's reservations takes last (point 6).
create function app_private.lock_item_reservations(p_organization_id uuid, p_item_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':item_reservations:' || p_item_id::text, 0));
$$;
revoke all on function app_private.lock_item_reservations(uuid, uuid) from public, anon, authenticated, service_role;

-- No write leaves a Lager with less stock than its reservations.
create function app_private.refuse_stock_below_reservations()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_reserved numeric(12,3);
begin
  select coalesce(sum(reservation.quantity), 0) into v_reserved
  from public.inventory_reservations reservation
  where reservation.organization_id = new.organization_id
    and reservation.item_id = new.item_id
    and reservation.location_id = new.location_id;
  if new.quantity_on_hand < v_reserved then
    raise exception 'stock_reserved' using detail = jsonb_build_object(
      'itemId', new.item_id, 'locationId', new.location_id, 'reserved', v_reserved
    )::text;
  end if;
  return new;
end;
$$;
revoke all on function app_private.refuse_stock_below_reservations() from public, anon, authenticated, service_role;
create trigger refuse_stock_below_reservations
before update of quantity_on_hand on public.inventory_stock_levels
for each row when (new.quantity_on_hand < old.quantity_on_hand)
execute function app_private.refuse_stock_below_reservations();

-- A reserved line keeps its article and plans at least what it holds. A
-- cancelling update releases what the line holds in the same statement
-- (line_removed, no actor known), as the previous release cancels a line with
-- a take directly; remove_job_material_line releases first and leaves nothing.
create function app_private.guard_reserved_job_material_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reserved numeric(12,3);
  v_reservation public.inventory_reservations;
begin
  select sum(reservation.quantity) into v_reserved
  from public.inventory_reservations reservation
  where reservation.job_material_line_id = old.id;
  if v_reserved is null then return new; end if;
  -- Checked first, so a cancelling update cannot carry an article swap or a lower plan past them.
  if new.item_id <> old.item_id
    or v_reserved > greatest(0, new.planned_quantity - new.taken_quantity)
  then
    raise exception 'material_line_reserved' using detail = v_reserved::text;
  end if;
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform app_private.lock_item_reservations(old.organization_id, old.item_id);
    for v_reservation in
      select * from public.inventory_reservations reservation
      where reservation.job_material_line_id = old.id
      order by reservation.location_id
      for update
    loop
      perform app_private.lower_inventory_reservation(v_reservation, v_reservation.quantity,
        'line_removed', null, null);
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_reserved_job_material_line() from public, anon, authenticated, service_role;
create trigger guard_reserved_job_material_line
before update of item_id, planned_quantity, taken_quantity, status on public.job_material_lines
for each row execute function app_private.guard_reserved_job_material_line();

-- Lowers one reservation by p_quantity (deleting it at 0) and records why.
create function app_private.lower_inventory_reservation(
  p_reservation public.inventory_reservations,
  p_quantity numeric,
  p_kind text,
  p_actor_id uuid,
  p_movement_id uuid
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_after numeric(12,3) := p_reservation.quantity - p_quantity;
begin
  if p_quantity <= 0 then return; end if;
  if v_after > 0 then
    update public.inventory_reservations reservation
    set quantity = v_after, updated_at = now()
    where reservation.id = p_reservation.id;
  else
    delete from public.inventory_reservations reservation where reservation.id = p_reservation.id;
  end if;
  insert into public.inventory_reservation_events (organization_id, job_material_line_id, item_id,
    location_id, kind, quantity_delta, quantity_after, movement_id, actor_id)
  values (p_reservation.organization_id, p_reservation.job_material_line_id, p_reservation.item_id,
    p_reservation.location_id, p_kind, -p_quantity, greatest(v_after, 0), p_movement_id, p_actor_id);
end;
$$;
revoke all on function app_private.lower_inventory_reservation(public.inventory_reservations, numeric, text, uuid, uuid)
  from public, anon, authenticated, service_role;

-- A take consumes its line's reservation at the Lager, caps the line's other
-- reservations at what stays open, then shortens other lines' reservations
-- there, newest first, until they fit the stock after the take. The caller
-- holds the stock row lock and calls this before it changes the stock row.
create function app_private.fit_reservations_to_take(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_taken numeric,
  p_stock_after numeric,
  p_movement_id uuid
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_reservation public.inventory_reservations;
  v_left numeric(12,3);
  v_excess numeric(12,3);
  v_cut numeric(12,3);
begin
  if not exists (
    select 1 from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id and reservation.item_id = p_item_id
  ) then return; end if;
  perform app_private.lock_item_reservations(p_organization_id, p_item_id);
  if p_line_id is not null then
    select greatest(0, line.planned_quantity - line.taken_quantity - p_taken) into v_left
    from public.job_material_lines line where line.id = p_line_id;
    for v_reservation in
      select * from public.inventory_reservations reservation
      where reservation.job_material_line_id = p_line_id
      order by (reservation.location_id = p_location_id) desc, reservation.reserved_at desc, reservation.id desc
      for update
    loop
      v_excess := least(v_reservation.quantity, greatest(0,
        case when v_reservation.location_id = p_location_id then p_taken else 0 end,
        (select sum(other.quantity) from public.inventory_reservations other
          where other.job_material_line_id = p_line_id) - v_left));
      -- Taken here is consumed; what the line no longer needs elsewhere is released by the take.
      perform app_private.lower_inventory_reservation(v_reservation, v_excess,
        case when v_reservation.location_id = p_location_id then 'consumed' else 'released' end,
        p_actor_id, p_movement_id);
    end loop;
  end if;

  -- The place's deficit once, after the taken line is fitted; each shortening
  -- lowers it by what it took, newest hold first, until none is left.
  select coalesce(sum(reservation.quantity), 0) - p_stock_after into v_excess
  from public.inventory_reservations reservation
  where reservation.organization_id = p_organization_id
    and reservation.item_id = p_item_id and reservation.location_id = p_location_id;
  if v_excess <= 0 then return; end if;
  for v_reservation in
    select * from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id
      and reservation.item_id = p_item_id and reservation.location_id = p_location_id
    order by reservation.reserved_at desc, reservation.id desc
    for update
  loop
    v_cut := least(v_reservation.quantity, v_excess);
    -- The take changes this Lager's published stock row in the same transaction:
    -- that is the shortened line's signal. Touching its line here could wait for
    -- a reservation of that line, which waits for this article's lock.
    perform app_private.lower_inventory_reservation(v_reservation, v_cut, 'shortened', p_actor_id, p_movement_id);
    v_excess := v_excess - v_cut;
    exit when v_excess <= 0;
  end loop;
end;
$$;
revoke all on function app_private.fit_reservations_to_take(uuid, uuid, uuid, uuid, uuid, numeric, numeric, uuid)
  from public, anon, authenticated, service_role;

-- Sets the reservation of a planned line at one Lager to p_quantity; 0
-- releases it. Admin and Büro only. The same quantity again changes nothing.
-- p_item_id is the article the caller showed; a line that holds another one
-- now is refused. Refusals: not_authorized, quantity_required,
-- line_not_found, material_line_item_changed, work_cancelled, item_not_found,
-- location_not_found, reservation_exceeds_plan and reservation_exceeds_stock
-- (detail: the quantity still possible).
create function public.set_job_material_reservation(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_quantity numeric
) returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quantity numeric(12,3);
  v_item uuid;
  v_line public.job_material_lines;
  v_on_hand numeric(12,3);
  v_current public.inventory_reservations;
  v_line_elsewhere numeric(12,3);
  v_place_others numeric(12,3);
  v_open numeric(12,3);
  v_item_usable boolean;
  v_location_usable boolean;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if p_quantity is null or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
    or p_quantity < 0 or p_quantity >= 1000000000 or p_quantity <> round(p_quantity, 3) then
    raise exception 'quantity_required';
  end if;
  v_quantity := p_quantity;

  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id;
  if not found then raise exception 'line_not_found'; end if;
  v_item := v_line.item_id;
  if v_item is distinct from p_item_id then raise exception 'material_line_item_changed'; end if;
  -- The work first: a running cancellation holds it, and this then sees it cancelled.
  if v_line.job_id is not null then
    perform 1 from public.jobs job
    where job.id = v_line.job_id and job.organization_id = p_organization_id for share;
  else
    perform 1 from public.projects project
    where project.id = v_line.project_id and project.organization_id = p_organization_id for share;
  end if;
  -- Locked as before, so an archive waits for this booking; an archived article
  -- or Lager can still lower and release a hold, only raising one needs them active.
  select item.is_active and item.track_quantity into v_item_usable from public.inventory_items item
  where item.organization_id = p_organization_id and item.id = v_item for share;
  select location.is_active into v_location_usable from public.inventory_locations location
  where location.organization_id = p_organization_id and location.id = p_location_id for share;
  if v_location_usable is null then raise exception 'location_not_found'; end if;

  -- Stock row, then line, then the article's reservations: the order of record_inventory_movement.
  select stock.quantity_on_hand into v_on_hand from public.inventory_stock_levels stock
  where stock.organization_id = p_organization_id and stock.item_id = v_item
    and stock.location_id = p_location_id
  for update;
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id
  for no key update;
  if not found or v_line.status = 'cancelled' then raise exception 'line_not_found'; end if;
  if v_line.item_id <> v_item then raise exception 'material_line_item_changed'; end if;
  if exists (
    select 1 from public.jobs job where job.id = v_line.job_id and job.execution_state = 'cancelled'
  ) or (v_line.job_id is null and exists (
    select 1 from public.projects project
    where project.id = v_line.project_id and project.execution_state_override = 'cancelled'
  )) then
    raise exception 'work_cancelled';
  end if;
  perform app_private.lock_item_reservations(p_organization_id, v_item);

  select * into v_current from public.inventory_reservations reservation
  where reservation.job_material_line_id = p_line_id and reservation.location_id = p_location_id
  for update;
  if coalesce(v_current.quantity, 0) = v_quantity then return v_quantity; end if;

  if v_quantity > coalesce(v_current.quantity, 0) then
    if not coalesce(v_item_usable, false) then raise exception 'item_not_found'; end if;
    if not v_location_usable then raise exception 'location_not_found'; end if;
    v_open := greatest(0, v_line.planned_quantity - v_line.taken_quantity);
    select coalesce(sum(reservation.quantity), 0) into v_line_elsewhere
    from public.inventory_reservations reservation
    where reservation.job_material_line_id = p_line_id and reservation.location_id <> p_location_id;
    if v_line_elsewhere + v_quantity > v_open then
      raise exception 'reservation_exceeds_plan' using detail = (v_open - v_line_elsewhere)::text;
    end if;
    select coalesce(sum(reservation.quantity), 0) into v_place_others
    from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id and reservation.item_id = v_item
      and reservation.location_id = p_location_id and reservation.job_material_line_id <> p_line_id;
    if v_place_others + v_quantity > coalesce(v_on_hand, 0) then
      raise exception 'reservation_exceeds_stock'
        using detail = greatest(0, coalesce(v_on_hand, 0) - v_place_others)::text;
    end if;
    insert into public.inventory_reservations (organization_id, job_material_line_id, item_id, location_id, quantity)
    values (p_organization_id, p_line_id, v_item, p_location_id, v_quantity)
    on conflict (job_material_line_id, location_id)
    do update set quantity = excluded.quantity, updated_at = now();
    insert into public.inventory_reservation_events (organization_id, job_material_line_id, item_id,
      location_id, kind, quantity_delta, quantity_after, actor_id)
    values (p_organization_id, p_line_id, v_item, p_location_id, 'reserved',
      v_quantity - coalesce(v_current.quantity, 0), v_quantity, p_actor_id);
  else
    perform app_private.lower_inventory_reservation(v_current, v_current.quantity - v_quantity,
      'released', p_actor_id, null);
  end if;
  -- The line is published: other sessions read the new availability.
  update public.job_material_lines line set updated_at = now() where line.id = p_line_id;
  return v_quantity;
end;
$$;
revoke all on function public.set_job_material_reservation(uuid, uuid, uuid, uuid, uuid, numeric)
  from public, anon, authenticated;
grant execute on function public.set_job_material_reservation(uuid, uuid, uuid, uuid, uuid, numeric) to service_role;

-- Removes a planned line for Admin and Büro: its reservations are released,
-- attributed to the actor; a line with movements is cancelled so its ledger
-- keeps the line, any other line is deleted (the reservation history keeps its id).
-- Refusals: not_authorized, line_not_found, material_use_recorded.
create function public.remove_job_material_line(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.job_material_lines;
  v_reservation public.inventory_reservations;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  -- The work before the line, as a deletion of the work and a take lock them:
  -- a job's deletion that already holds this line's article then never waits
  -- for this line while this waits for the article.
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id;
  if not found then raise exception 'line_not_found'; end if;
  -- A job's line also carries its project, whose deletion takes the line along.
  perform 1 from public.jobs job
  where job.id = v_line.job_id and job.organization_id = p_organization_id for key share;
  perform 1 from public.projects project
  where project.id = v_line.project_id and project.organization_id = p_organization_id for key share;
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id and line.status <> 'cancelled'
  for update;
  if not found then raise exception 'line_not_found'; end if;
  -- Used material is built in and stays on its line, also once corrected back to 0.
  if v_line.used_quantity > 0 or exists (
    select 1 from public.job_material_use_events event where event.job_material_line_id = p_line_id
  ) then
    raise exception 'material_use_recorded';
  end if;
  perform app_private.lock_item_reservations(p_organization_id, v_line.item_id);
  for v_reservation in
    select * from public.inventory_reservations reservation
    where reservation.job_material_line_id = p_line_id
    order by reservation.location_id
    for update
  loop
    perform app_private.lower_inventory_reservation(v_reservation, v_reservation.quantity,
      'line_removed', p_actor_id, null);
  end loop;
  if v_line.taken_quantity > 0 or v_line.returned_quantity > 0 then
    update public.job_material_lines line set status = 'cancelled', updated_at = now()
    where line.id = p_line_id;
    return 'cancelled';
  end if;
  delete from public.job_material_lines line where line.id = p_line_id;
  return 'deleted';
end;
$$;
revoke all on function public.remove_job_material_line(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_job_material_line(uuid, uuid, uuid) to service_role;

-- Cancelled work releases the reservations of its own lines, attributed to the
-- person who cancelled it.
create function app_private.release_reservations_of_cancelled_work()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.inventory_reservations;
begin
  -- The reserved lines first (their row change is the published signal), then
  -- the articles' reservation locks in article order (point 6).
  update public.job_material_lines line set updated_at = now()
  where line.organization_id = new.organization_id
    and ((new.job_id is not null and line.job_id = new.job_id)
      or (new.job_id is null and line.job_id is null and line.project_id = new.project_id))
    and exists (select 1 from public.inventory_reservations reservation where reservation.job_material_line_id = line.id);
  perform app_private.lock_item_reservations(new.organization_id, article.item_id)
  from (
    select distinct reservation.item_id from public.inventory_reservations reservation
    join public.job_material_lines line on line.id = reservation.job_material_line_id
    where reservation.organization_id = new.organization_id
      and ((new.job_id is not null and line.job_id = new.job_id)
        or (new.job_id is null and line.job_id is null and line.project_id = new.project_id))
    order by reservation.item_id
  ) article;
  for v_reservation in
    select reservation.* from public.inventory_reservations reservation
    join public.job_material_lines line on line.id = reservation.job_material_line_id
    where reservation.organization_id = new.organization_id
      and ((new.job_id is not null and line.job_id = new.job_id)
        or (new.job_id is null and line.job_id is null and line.project_id = new.project_id))
    order by reservation.job_material_line_id, reservation.location_id
    for update of reservation
  loop
    perform app_private.lower_inventory_reservation(v_reservation, v_reservation.quantity,
      'work_cancelled', new.created_by, null);
  end loop;
  return null;
end;
$$;
revoke all on function app_private.release_reservations_of_cancelled_work() from public, anon, authenticated, service_role;
create trigger release_reservations_of_cancelled_work
after insert on public.work_execution_events
for each row when (new.to_state = 'cancelled')
execute function app_private.release_reservations_of_cancelled_work();

-- A line deleted with its job or project releases what it still holds; the
-- history keeps the release under the line's id. The person who deleted the
-- work is not known here, so the release names no actor. An organization's
-- deletion skips it.
create function app_private.release_reservations_of_deleted_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.inventory_reservations;
begin
  if old.organization_id::text = any(string_to_array(coalesce(
    current_setting('app.deleting_organization_ids', true), ''), ','))
  then return old; end if;
  if not exists (
    select 1 from public.inventory_reservations reservation where reservation.job_material_line_id = old.id
  ) then return old; end if;
  -- Every article the deleted work still holds, in article order, before the
  -- first release: two deletions never wait on each other's article locks.
  perform app_private.lock_item_reservations(old.organization_id, article.item_id)
  from (
    select distinct reservation.item_id from public.inventory_reservations reservation
    join public.job_material_lines line on line.id = reservation.job_material_line_id
    where reservation.organization_id = old.organization_id
      and (line.id = old.id
        or (old.job_id is not null and line.job_id = old.job_id)
        or (old.project_id is not null and line.project_id = old.project_id))
    order by reservation.item_id
  ) article;
  for v_reservation in
    select * from public.inventory_reservations reservation
    where reservation.job_material_line_id = old.id
    order by reservation.location_id
    for update
  loop
    perform app_private.lower_inventory_reservation(v_reservation, v_reservation.quantity,
      'line_removed', null, null);
  end loop;
  return old;
end;
$$;
revoke all on function app_private.release_reservations_of_deleted_line() from public, anon, authenticated, service_role;
create trigger release_reservations_of_deleted_line
before delete on public.job_material_lines
for each row execute function app_private.release_reservations_of_deleted_line();

-- The lines among p_line_ids whose latest decisive reservation change was a
-- take for other work („Reservierung gekürzt“): a new reservation, a release
-- or a cancellation acknowledges it, a take on the line itself does not.
-- One row per line, whatever the history's length.
create function public.list_shortened_material_lines(p_organization_id uuid, p_line_ids uuid[])
returns setof uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select latest.line_id from (
    select distinct on (event.job_material_line_id) event.job_material_line_id as line_id, event.kind
    from public.inventory_reservation_events event
    where event.organization_id = p_organization_id and event.job_material_line_id = any(p_line_ids)
      and event.kind in ('reserved', 'released', 'shortened', 'line_removed', 'work_cancelled')
      -- A release by a take on the line itself acknowledges nothing.
      and not (event.kind = 'released' and event.movement_id is not null)
    order by event.job_material_line_id, event.sequence desc
  ) latest
  where latest.kind = 'shortened';
$$;
revoke all on function public.list_shortened_material_lines(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.list_shortened_material_lines(uuid, uuid[]) to service_role;

-- Books one stock movement as in 20271001090000. A take fits the reservations
-- to it before the stock row changes (point 3 above); the movement row comes
-- first so their history names it. A take on a cancelled line is refused
-- (material_line_cancelled), after a repeat of a booked take answers, and a
-- return keeps it cancelled. The work is locked before the stock row.
create or replace function public.record_inventory_movement(
  p_organization_id uuid,
  p_actor_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_movement_type text,
  p_quantity_delta numeric,
  p_job_id uuid default null,
  p_project_id uuid default null,
  p_job_material_line_id uuid default null,
  p_import_batch_id uuid default null,
  p_reason text default null,
  p_operation_id uuid default null
)
returns table (movement_id uuid, quantity_before numeric, quantity_after numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  before_quantity numeric(12,3);
  after_quantity numeric(12,3);
  new_movement_id uuid;
  absolute_delta numeric(12,3);
  line_item uuid;
  line_taken numeric(12,3);
  line_returned numeric(12,3);
  line_used numeric(12,3);
  line_status text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_booked public.inventory_movements%rowtype;
begin
  if p_quantity_delta is null or p_quantity_delta = 0 then
    raise exception 'quantity delta must be non-zero';
  end if;

  if p_movement_type not in ('initial_count', 'stock_in', 'stock_out', 'job_take', 'job_return', 'correction', 'transfer_in', 'transfer_out') then
    raise exception 'invalid movement type';
  end if;

  if not exists (
    select 1 from public.organization_members om
    where om.organization_id = p_organization_id
      and om.user_id = p_actor_id
  ) then
    raise exception 'actor is not a member of organization';
  end if;

  if p_operation_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      p_organization_id::text || ':material_operation:' || p_operation_id::text, 0
    ));
    select * into v_booked from public.inventory_movements movement
    where movement.organization_id = p_organization_id and movement.operation_id = p_operation_id;
    if found then
      if v_booked.actor_id = p_actor_id
        and v_booked.item_id = p_item_id
        and v_booked.location_id = p_location_id
        and v_booked.movement_type = p_movement_type
        and v_booked.quantity_delta = p_quantity_delta::numeric(12,3)
        and v_booked.job_id is not distinct from p_job_id
        -- A job's project is the server's reading of the job, which a move since may have changed.
        and (p_job_id is not null or v_booked.project_id is not distinct from p_project_id)
        and v_booked.job_material_line_id is not distinct from p_job_material_line_id
        and v_booked.import_batch_id is not distinct from p_import_batch_id
        and v_booked.reason is not distinct from v_reason
      then
        movement_id := v_booked.id;
        quantity_before := v_booked.quantity_before;
        quantity_after := v_booked.quantity_after;
        return next;
        return;
      end if;
      raise exception 'material_idempotency_conflict';
    end if;
    if exists (
      select 1 from public.job_material_use_events event
      where event.organization_id = p_organization_id and event.operation_id = p_operation_id
    ) then
      raise exception 'material_idempotency_conflict';
    end if;
  end if;

  if not exists (
    select 1 from public.inventory_items item
    where item.id = p_item_id
      and item.organization_id = p_organization_id
      and item.is_active = true
      and item.track_quantity = true
  ) then
    raise exception 'inventory item is not available for stock movement';
  end if;

  if not exists (
    select 1 from public.inventory_locations location
    where location.id = p_location_id
      and location.organization_id = p_organization_id
      and location.is_active = true
  ) then
    raise exception 'inventory location is not available for stock movement';
  end if;

  -- The work before the stock row and the line: the movement's foreign keys
  -- would otherwise wait for it after the line, while a cancellation holds the
  -- work and waits for the line.
  if p_job_id is not null then
    perform 1 from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id for key share;
  end if;
  if p_project_id is not null then
    perform 1 from public.projects project
    where project.id = p_project_id and project.organization_id = p_organization_id for key share;
  end if;

  insert into public.inventory_stock_levels (organization_id, item_id, location_id, quantity_on_hand)
  values (p_organization_id, p_item_id, p_location_id, 0)
  on conflict (organization_id, item_id, location_id) do nothing;

  select stock.quantity_on_hand
    into before_quantity
  from public.inventory_stock_levels stock
  where stock.organization_id = p_organization_id
    and stock.item_id = p_item_id
    and stock.location_id = p_location_id
  for update;

  if p_job_material_line_id is not null then
    select line.item_id, line.taken_quantity, line.returned_quantity, line.used_quantity, line.status
      into line_item, line_taken, line_returned, line_used, line_status
    from public.job_material_lines line
    where line.id = p_job_material_line_id
      and line.organization_id = p_organization_id
    for no key update;

    if found and line_item <> p_item_id then
      raise exception 'material_line_item_changed';
    end if;
    -- A removed line takes nothing more; what it holds can still come back.
    if line_status = 'cancelled' and p_movement_type = 'job_take' then
      raise exception 'material_line_cancelled';
    end if;
  end if;

  after_quantity := before_quantity + p_quantity_delta;

  if after_quantity < 0 then
    raise exception 'inventory stock cannot go below zero';
  end if;

  insert into public.inventory_movements (
    organization_id,
    item_id,
    location_id,
    movement_type,
    quantity_delta,
    quantity_before,
    quantity_after,
    job_id,
    project_id,
    job_material_line_id,
    import_batch_id,
    actor_id,
    reason,
    operation_id
  ) values (
    p_organization_id,
    p_item_id,
    p_location_id,
    p_movement_type,
    p_quantity_delta,
    before_quantity,
    after_quantity,
    p_job_id,
    p_project_id,
    p_job_material_line_id,
    p_import_batch_id,
    p_actor_id,
    v_reason,
    p_operation_id
  )
  returning id into new_movement_id;

  if p_movement_type = 'job_take' then
    perform app_private.fit_reservations_to_take(p_organization_id, p_actor_id, p_job_material_line_id,
      p_item_id, p_location_id, abs(p_quantity_delta), after_quantity, new_movement_id);
  end if;

  update public.inventory_stock_levels stock
  set quantity_on_hand = after_quantity,
      updated_at = now()
  where stock.organization_id = p_organization_id
    and stock.item_id = p_item_id
    and stock.location_id = p_location_id;

  if p_job_material_line_id is not null then
    absolute_delta := abs(p_quantity_delta);

    if p_movement_type = 'job_take' then
      update public.job_material_lines line
      set taken_quantity = line.taken_quantity + absolute_delta,
          status = case
            when line.planned_quantity > 0 and line.taken_quantity + absolute_delta >= line.planned_quantity then 'taken'
            else 'partially_taken'
          end
      where line.id = p_job_material_line_id
        and line.organization_id = p_organization_id;
    elsif p_movement_type = 'job_return' then
      -- Used material is built in: only what is neither used nor returned comes back.
      if line_returned + line_used + absolute_delta > line_taken then
        raise exception 'return_exceeds_taken';
      end if;

      update public.job_material_lines line
      set returned_quantity = line.returned_quantity + absolute_delta,
          status = case
            -- A removed line stays removed: its material comes back, nothing more is taken.
            when line.status = 'cancelled' then 'cancelled'
            when line.taken_quantity <= line.returned_quantity + absolute_delta then 'returned'
            else 'partially_taken'
          end
      where line.id = p_job_material_line_id
        and line.organization_id = p_organization_id;
    end if;
  end if;

  movement_id := new_movement_id;
  quantity_before := before_quantity;
  quantity_after := after_quantity;
  return next;
end;
$$;
