-- Admin and Büro count one stock place (a Lager or a vehicle) and book its
-- reviewed differences (werk-flow/werkflow-planning#646). The first count of a
-- place is its opening stock.
--
-- 1. inventory_stock_counts is one count of one location: open until it is
--    booked, then read-only. One open count per location. `revision` grows
--    with every entry and every review; `reviewed_revision` is the revision a
--    review gave. A booking names the revision its review showed, so an entry
--    or another review since refuses it.
-- 2. inventory_stock_count_lines holds a counted quantity per article, or none
--    („nicht gezählt“), and the quantity on hand the last review showed.
--    Articles with stock at the location and no line are listed by the reader
--    as uncounted; an uncounted line books nothing.
-- 3. book_inventory_stock_count locks the count, the counted articles and
--    their stock rows (created at 0 when missing) in article order. When a
--    quantity on hand differs from the one the review showed, it books
--    nothing and names those articles; the screen reviews again. Otherwise it
--    books one `correction` movement per difference, naming the count, and
--    closes it, all in one transaction. A booked count answers a repeat
--    confirm without booking again.
-- 4. Discarding deletes an open count with its lines; a booked count stays.
--    Only these functions write a count: service_role only reads it.
-- 5. The unit guard also refuses a unit change while an open count holds a
--    counted quantity of the article, so a count books in the unit it was
--    counted in.
--
-- No cost or stock value is kept (decision 16 of the epic): a count carries
-- quantities only.
--
-- Division of work: the Server Action establishes identity, organization and
-- the manager role and passes the server-resolved ids. Every function is
-- SECURITY DEFINER because it calls app_private.lock_inventory_manager, which
-- no role executes; each rechecks the actor's manager role, finds rows only
-- inside the organization and is executable by service_role alone.
--
-- Signals: the count row is published. Every entry, review and booking
-- updates it, so one row tells an open count page or the Lager view to read
-- again; stock changes arrive through inventory_stock_levels as before.
-- Employees read no count: the select policy admits managers only, and the
-- lines have no client grant.
--
-- The keys to a location, an article and a count refuse a delete with `no
-- action`, checked at the end of the statement: an organization's deletion
-- cascades to both sides first, a single delete is still refused.
--
-- Expand-only: two new tables, one nullable column on inventory_movements,
-- and the unit guard's body with one more refusal.

create table public.inventory_stock_counts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  location_id uuid not null,
  status text not null default 'open' check (status in ('open', 'booked')),
  revision integer not null default 0 check (revision >= 0),
  reviewed_revision integer check (reviewed_revision >= 0),
  started_by uuid references public.profiles(id) on delete set null,
  booked_by uuid references public.profiles(id) on delete set null,
  booked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_stock_counts_booked_at check ((status = 'booked') = (booked_at is not null)),
  constraint inventory_stock_counts_location_fkey foreign key (location_id, organization_id)
    references public.inventory_locations (id, organization_id) on delete no action
);

create unique index inventory_stock_counts_one_open_per_location
  on public.inventory_stock_counts (organization_id, location_id) where status = 'open';
create unique index inventory_stock_counts_replident_idx
  on public.inventory_stock_counts (id, organization_id);
create index inventory_stock_counts_organization_id_fk_idx on public.inventory_stock_counts (organization_id);
create index inventory_stock_counts_location_fk_idx
  on public.inventory_stock_counts (location_id, organization_id);
create index inventory_stock_counts_started_by_fk_idx on public.inventory_stock_counts (started_by);
create index inventory_stock_counts_booked_by_fk_idx on public.inventory_stock_counts (booked_by);

create table public.inventory_stock_count_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  stock_count_id uuid not null,
  item_id uuid not null,
  counted_quantity numeric(12,3) check (counted_quantity >= 0),
  counted_unit text,
  reviewed_on_hand numeric(12,3) check (reviewed_on_hand >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_stock_count_lines_one_per_item unique (stock_count_id, item_id),
  constraint inventory_stock_count_lines_count_fkey foreign key (stock_count_id, organization_id)
    references public.inventory_stock_counts (id, organization_id) on delete cascade,
  constraint inventory_stock_count_lines_item_fkey foreign key (item_id, organization_id)
    references public.inventory_items (id, organization_id) on delete no action
);

create index inventory_stock_count_lines_organization_id_fk_idx
  on public.inventory_stock_count_lines (organization_id);
create index inventory_stock_count_lines_count_fk_idx
  on public.inventory_stock_count_lines (stock_count_id, organization_id);
create index inventory_stock_count_lines_item_fk_idx
  on public.inventory_stock_count_lines (item_id, organization_id);

comment on column public.inventory_stock_count_lines.counted_quantity is
  'The counted quantity in the article''s base unit; null is „nicht gezählt“ and books nothing.';
comment on column public.inventory_stock_count_lines.counted_unit is
  'The article''s unit when the quantity was counted; a booked count shows its result in it.';
comment on column public.inventory_stock_count_lines.reviewed_on_hand is
  'The quantity on hand the last review showed; the booking refuses the count when it changed since.';

alter table public.inventory_movements add column stock_count_id uuid;
-- Every reference stays inside the organization: the keys name it too. The
-- column is new, so no existing row can break the key; `not valid` skips the
-- scan of the ledger, and every new row is checked.
-- @destructive: after release f5a7807baa05: the key holds only stock_count_id, a column this migration adds and that build never writes, so none of its writes can break it
alter table public.inventory_movements
  add constraint inventory_movements_stock_count_fkey foreign key (stock_count_id, organization_id)
    references public.inventory_stock_counts (id, organization_id) on delete no action not valid;
create index inventory_movements_stock_count_fk_idx
  on public.inventory_movements (stock_count_id, organization_id) where stock_count_id is not null;
comment on column public.inventory_movements.stock_count_id is
  'The count whose booked difference this correction is.';

create trigger inventory_stock_counts_updated_at before update on public.inventory_stock_counts
  for each row execute function public.set_updated_at();
create trigger inventory_stock_count_lines_updated_at before update on public.inventory_stock_count_lines
  for each row execute function public.set_updated_at();

alter table public.inventory_stock_counts enable row level security;
alter table public.inventory_stock_count_lines enable row level security;

revoke all on table public.inventory_stock_counts from public, anon, authenticated, service_role;
revoke all on table public.inventory_stock_count_lines from public, anon, authenticated, service_role;
-- Only the functions below write a count; the server reads it.
grant select on table public.inventory_stock_counts to service_role;
grant select on table public.inventory_stock_count_lines to service_role;
-- Realtime delivers a count row only to a manager of its organization.
grant select on table public.inventory_stock_counts to authenticated;
create policy "Inventory managers can view stock counts" on public.inventory_stock_counts
  for select to authenticated
  using (app_private.is_inventory_manager(organization_id, (select auth.uid())));

alter table public.inventory_stock_counts
  replica identity using index inventory_stock_counts_replident_idx;
alter publication supabase_realtime add table public.inventory_stock_counts;
create trigger emit_realtime_deletion after delete on public.inventory_stock_counts
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- The open count of a location, or a new one. A booking or discard that
-- closes the open count between the insert and the lookup makes the next
-- pass start a new one. Refusals: not_authorized, location_not_found.
create function public.start_inventory_stock_count(
  p_organization_id uuid,
  p_actor_id uuid,
  p_location_id uuid
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count_id uuid;
  v_pass integer;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  perform 1 from public.inventory_locations location
  where location.id = p_location_id and location.organization_id = p_organization_id and location.is_active
  for share;
  if not found then
    raise exception 'location_not_found';
  end if;

  for v_pass in 1..3 loop
    insert into public.inventory_stock_counts (organization_id, location_id, started_by)
    values (p_organization_id, p_location_id, p_actor_id)
    on conflict (organization_id, location_id) where status = 'open' do nothing
    returning id into v_count_id;
    if v_count_id is null then
      select stock_count.id into v_count_id from public.inventory_stock_counts stock_count
      where stock_count.organization_id = p_organization_id
        and stock_count.location_id = p_location_id
        and stock_count.status = 'open';
    end if;
    if v_count_id is not null then
      return v_count_id;
    end if;
  end loop;
  raise exception 'count_not_started';
end;
$$;

-- The open count, locked for a change. Refusals: count_not_found, count_booked.
create function app_private.lock_open_inventory_stock_count(p_organization_id uuid, p_stock_count_id uuid)
returns public.inventory_stock_counts
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_count public.inventory_stock_counts;
begin
  select stock_count.* into v_count from public.inventory_stock_counts stock_count
  where stock_count.id = p_stock_count_id and stock_count.organization_id = p_organization_id
  for update;
  if v_count.id is null then
    raise exception 'count_not_found';
  end if;
  if v_count.status <> 'open' then
    raise exception 'count_booked';
  end if;
  return v_count;
end;
$$;

-- Records a counted quantity for one article, or clears it („nicht gezählt“,
-- p_counted_quantity null). p_add adds an article as „nicht gezählt“ and
-- leaves a line that exists as it is, so an add from a stale screen never
-- clears another manager's entry. Clearing an existing line needs no
-- available article, so an archived one can leave the count. The article is
-- locked for share, so its unit cannot change under the entry (the unit guard
-- below), and a quantity entered in another unit than the article's
-- (p_unit, the unit the screen showed) is refused. Returns the new revision.
-- Refusals: not_authorized, invalid_input, count_not_found, count_booked,
-- item_not_found, unit_changed.
create function public.save_inventory_stock_count_line(
  p_organization_id uuid,
  p_actor_id uuid,
  p_stock_count_id uuid,
  p_item_id uuid,
  p_counted_quantity numeric,
  p_add boolean default false,
  p_unit text default null
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count public.inventory_stock_counts;
  v_revision integer;
  v_unit text;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  if p_counted_quantity < 0 or p_counted_quantity <> round(p_counted_quantity, 3)
    or (p_add and p_counted_quantity is not null) then
    raise exception 'invalid_input';
  end if;
  v_count := app_private.lock_open_inventory_stock_count(p_organization_id, p_stock_count_id);

  if p_counted_quantity is null and not p_add then
    update public.inventory_stock_count_lines line set counted_quantity = null, counted_unit = null
    where line.stock_count_id = v_count.id and line.item_id = p_item_id;
    if found then
      update public.inventory_stock_counts set revision = revision + 1
      where id = v_count.id
      returning revision into v_revision;
      return v_revision;
    end if;
  end if;

  select item.unit into v_unit from public.inventory_items item
  where item.id = p_item_id and item.organization_id = p_organization_id
    and item.is_active and item.track_quantity
  for share;
  if not found then
    raise exception 'item_not_found';
  end if;
  if p_counted_quantity is not null and p_unit is not null and p_unit is distinct from v_unit then
    raise exception 'unit_changed';
  end if;

  if p_add then
    insert into public.inventory_stock_count_lines (organization_id, stock_count_id, item_id)
    values (p_organization_id, v_count.id, p_item_id)
    on conflict (stock_count_id, item_id) do nothing;
  else
    insert into public.inventory_stock_count_lines (
      organization_id, stock_count_id, item_id, counted_quantity, counted_unit
    )
    values (
      p_organization_id, v_count.id, p_item_id, p_counted_quantity,
      case when p_counted_quantity is null then null else v_unit end
    )
    on conflict (stock_count_id, item_id) do update
      set counted_quantity = excluded.counted_quantity, counted_unit = excluded.counted_unit;
  end if;

  update public.inventory_stock_counts set revision = revision + 1
  where id = v_count.id
  returning revision into v_revision;
  return v_revision;
end;
$$;

-- Notes the quantity on hand of every counted article as the review shows it
-- and returns the revision a booking of this review names. Refusals:
-- not_authorized, count_not_found, count_booked.
create function public.review_inventory_stock_count(
  p_organization_id uuid,
  p_actor_id uuid,
  p_stock_count_id uuid
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count public.inventory_stock_counts;
  v_revision integer;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  v_count := app_private.lock_open_inventory_stock_count(p_organization_id, p_stock_count_id);

  update public.inventory_stock_count_lines line set reviewed_on_hand = case
    when line.counted_quantity is null then null
    else coalesce((
      select stock.quantity_on_hand from public.inventory_stock_levels stock
      where stock.organization_id = p_organization_id
        and stock.item_id = line.item_id
        and stock.location_id = v_count.location_id
    ), 0)
  end
  where line.stock_count_id = v_count.id;

  update public.inventory_stock_counts set revision = revision + 1, reviewed_revision = revision + 1
  where id = v_count.id
  returning revision into v_revision;
  return v_revision;
end;
$$;

-- Books the reviewed differences of a count and closes it, or books nothing.
-- Answers {status, alreadyBooked, corrections, changedItemIds}:
-- - booked: every difference is a correction movement naming the count; a
--   repeat confirm of a booked count answers alreadyBooked and books nothing.
-- - changed: an entry or a review since p_revision. Nothing is written.
-- A counted article's stock row is created at 0 when missing and locked, in
-- article order, together with the article, for every counted line, a
-- matching one included: no booking can slip between the comparison and the
-- commit. A quantity on hand that differs from the review raises
-- count_changed with those articles' ids as a JSON array in its detail, so
-- the created rows roll back with everything else; the screen reviews again.
-- Refusals: not_authorized, count_not_found, location_not_found,
-- item_not_found, count_changed.
create function public.book_inventory_stock_count(
  p_organization_id uuid,
  p_actor_id uuid,
  p_stock_count_id uuid,
  p_revision integer
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count public.inventory_stock_counts;
  v_changed uuid[];
  v_corrections integer;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  select stock_count.* into v_count from public.inventory_stock_counts stock_count
  where stock_count.id = p_stock_count_id and stock_count.organization_id = p_organization_id
  for update;
  if v_count.id is null then
    raise exception 'count_not_found';
  end if;
  if v_count.status = 'booked' then
    return jsonb_build_object(
      'status', 'booked', 'alreadyBooked', true, 'changedItemIds', '[]'::jsonb,
      'corrections', (select count(*) from public.inventory_movements movement
        where movement.organization_id = p_organization_id and movement.stock_count_id = v_count.id)
    );
  end if;
  if p_revision is distinct from v_count.revision or v_count.reviewed_revision is distinct from v_count.revision then
    return jsonb_build_object('status', 'changed', 'alreadyBooked', false, 'corrections', 0, 'changedItemIds', '[]'::jsonb);
  end if;
  perform 1 from public.inventory_locations location
  where location.id = v_count.location_id and location.organization_id = p_organization_id and location.is_active
  for share;
  if not found then
    raise exception 'location_not_found';
  end if;

  -- Every counted article stays available and keeps its unit until the commit.
  perform 1 from public.inventory_items item
  join public.inventory_stock_count_lines line on line.item_id = item.id
  where line.stock_count_id = v_count.id and line.counted_quantity is not null
    and item.organization_id = p_organization_id
  order by item.id
  for share of item;
  if exists (
    select 1 from public.inventory_stock_count_lines line
    join public.inventory_items item on item.id = line.item_id and item.organization_id = p_organization_id
    where line.stock_count_id = v_count.id and line.counted_quantity is not null
      and not (item.is_active and item.track_quantity)
  ) then
    raise exception 'item_not_found';
  end if;

  insert into public.inventory_stock_levels (organization_id, item_id, location_id, quantity_on_hand)
  select p_organization_id, line.item_id, v_count.location_id, 0
  from public.inventory_stock_count_lines line
  where line.stock_count_id = v_count.id and line.counted_quantity is not null
  order by line.item_id
  on conflict (organization_id, item_id, location_id) do nothing;
  perform 1 from public.inventory_stock_levels stock
  join public.inventory_stock_count_lines line on line.item_id = stock.item_id
  where line.stock_count_id = v_count.id and line.counted_quantity is not null
    and stock.organization_id = p_organization_id and stock.location_id = v_count.location_id
  order by stock.item_id
  for update of stock;

  select coalesce(array_agg(line.item_id order by line.item_id), '{}') into v_changed
  from public.inventory_stock_count_lines line
  join public.inventory_stock_levels stock
    on stock.organization_id = p_organization_id
    and stock.item_id = line.item_id
    and stock.location_id = v_count.location_id
  where line.stock_count_id = v_count.id
    and line.counted_quantity is not null
    and line.reviewed_on_hand is distinct from stock.quantity_on_hand;
  if cardinality(v_changed) > 0 then
    raise exception 'count_changed' using detail = to_jsonb(v_changed)::text;
  end if;

  -- One correction per difference, from the locked stock the review showed.
  with differences as (
    select line.item_id, line.reviewed_on_hand, line.counted_quantity
    from public.inventory_stock_count_lines line
    where line.stock_count_id = v_count.id
      and line.counted_quantity is not null
      and line.counted_quantity <> line.reviewed_on_hand
  ), stock_set as (
    update public.inventory_stock_levels stock
    set quantity_on_hand = differences.counted_quantity, updated_at = now()
    from differences
    where stock.organization_id = p_organization_id
      and stock.location_id = v_count.location_id
      and stock.item_id = differences.item_id
    returning stock.item_id
  ), booked as (
    insert into public.inventory_movements (
      organization_id, item_id, location_id, movement_type, quantity_delta,
      quantity_before, quantity_after, actor_id, stock_count_id
    )
    select p_organization_id, differences.item_id, v_count.location_id, 'correction',
      differences.counted_quantity - differences.reviewed_on_hand,
      differences.reviewed_on_hand, differences.counted_quantity, p_actor_id, v_count.id
    from differences
    join stock_set on stock_set.item_id = differences.item_id
    returning 1
  )
  select count(*)::integer into v_corrections from booked;

  update public.inventory_stock_counts
  set status = 'booked', booked_by = p_actor_id, booked_at = now(), revision = revision + 1
  where id = v_count.id;
  return jsonb_build_object(
    'status', 'booked', 'alreadyBooked', false, 'corrections', v_corrections, 'changedItemIds', '[]'::jsonb
  );
end;
$$;

-- Deletes an open count with its lines. Refusals: not_authorized,
-- count_not_found, count_booked.
create function public.discard_inventory_stock_count(
  p_organization_id uuid,
  p_actor_id uuid,
  p_stock_count_id uuid
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count public.inventory_stock_counts;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  v_count := app_private.lock_open_inventory_stock_count(p_organization_id, p_stock_count_id);
  delete from public.inventory_stock_counts where id = v_count.id;
end;
$$;

-- The unit guard of 20261204100000, plus the counted lines of open counts,
-- also for an article whose unit is outside the list („Einheit prüfen“).
create or replace function app_private.guard_inventory_item_unit()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_units constant text[] := array[
    'piece', 'meter', 'square_meter', 'cubic_meter', 'kilometer', 'liter', 'kilogram', 'hour', 'day',
    'flat_rate', 'roll', 'package', 'box', 'set', 'pair', 'sack', 'cartridge', 'bundle', 'pallet',
    'rod', 'coil'
  ];
begin
  if tg_op = 'UPDATE' and new.unit is not distinct from old.unit then
    return new;
  end if;
  if not (new.unit = any (v_units)) then
    raise exception 'unit_unknown' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and old.unit = any (v_units) then
    perform 1 from public.inventory_items item where item.id = old.id for update;
    if exists (
      select 1 from public.inventory_movements movement
      where movement.item_id = old.id and movement.organization_id = old.organization_id
    )
      or exists (
        select 1 from public.inventory_stock_levels stock
        where stock.item_id = old.id and stock.organization_id = old.organization_id
          and stock.quantity_on_hand <> 0
      )
      or exists (
        select 1 from public.job_material_lines line
        where line.item_id = old.id and line.organization_id = old.organization_id
      )
      or exists (
        select 1 from public.job_material_use_events use_event
        where use_event.item_id = old.id and use_event.organization_id = old.organization_id
      )
    then
      raise exception 'unit_in_use' using errcode = 'check_violation';
    end if;
  end if;
  -- A counted quantity of an open count keeps its unit, a unit outside the list too.
  if tg_op = 'UPDATE' then
    perform 1 from public.inventory_items item where item.id = old.id for update;
    if exists (
      select 1 from public.inventory_stock_count_lines count_line
      join public.inventory_stock_counts stock_count
        on stock_count.id = count_line.stock_count_id and stock_count.organization_id = count_line.organization_id
      where count_line.item_id = old.id and count_line.organization_id = old.organization_id
        and count_line.counted_quantity is not null and stock_count.status = 'open'
    ) then
      raise exception 'unit_in_use' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

-- One count with its lines: every article with stock at the location and
-- every article the count holds a line for, at most 5001, so the reader
-- reports more than 5000 as an overflow instead of cutting the list. A booked
-- count lists its own lines only. The server reader checks the manager role
-- and passes the caller's organization.
create function public.read_inventory_stock_count(p_organization_id uuid, p_stock_count_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  with count_row as (
    select stock_count.*, location.name as location_name, location.location_type
    from public.inventory_stock_counts stock_count
    join public.inventory_locations location
      on location.id = stock_count.location_id and location.organization_id = p_organization_id
    where stock_count.id = p_stock_count_id and stock_count.organization_id = p_organization_id
  ), listed as (
    select line.item_id from public.inventory_stock_count_lines line
    join count_row on count_row.id = line.stock_count_id
    union
    select stock.item_id from public.inventory_stock_levels stock
    join count_row on count_row.location_id = stock.location_id and count_row.status = 'open'
    where stock.organization_id = p_organization_id and stock.quantity_on_hand > 0
  ), lines as (
    select item.id, item.name, item.internal_sku,
      -- A booked count keeps the unit it was counted in, whatever the article has today.
      case when count_row.status = 'booked' then coalesce(line.counted_unit, item.unit) else item.unit end as unit,
      coalesce(stock.quantity_on_hand, 0) as on_hand, line.counted_quantity, line.reviewed_on_hand
    from listed
    join public.inventory_items item on item.id = listed.item_id and item.organization_id = p_organization_id
    cross join count_row
    left join public.inventory_stock_count_lines line
      on line.stock_count_id = count_row.id and line.item_id = listed.item_id
    left join public.inventory_stock_levels stock
      on stock.organization_id = p_organization_id
      and stock.item_id = listed.item_id
      and stock.location_id = count_row.location_id
    order by lower(item.name), item.id
    limit 5001
  )
  select jsonb_build_object(
    'id', count_row.id,
    'status', count_row.status,
    'locationId', count_row.location_id,
    'locationName', count_row.location_name,
    'locationType', count_row.location_type,
    'revision', count_row.revision,
    'reviewedRevision', count_row.reviewed_revision,
    'bookedAt', count_row.booked_at,
    'bookedBy', (select jsonb_build_object('firstName', p.first_name, 'lastName', p.last_name, 'email', p.email)
      from public.profiles p where p.id = count_row.booked_by),
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
      'itemId', lines.id, 'name', lines.name, 'sku', lines.internal_sku, 'unit', lines.unit,
      'onHand', lines.on_hand, 'counted', lines.counted_quantity, 'reviewedOnHand', lines.reviewed_on_hand
    ) order by lower(lines.name), lines.id) from lines), '[]'::jsonb)
  )
  from count_row
$$;

revoke all on function app_private.lock_open_inventory_stock_count(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.start_inventory_stock_count(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.save_inventory_stock_count_line(uuid, uuid, uuid, uuid, numeric, boolean, text)
  from public, anon, authenticated;
revoke all on function public.review_inventory_stock_count(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.book_inventory_stock_count(uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.discard_inventory_stock_count(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.read_inventory_stock_count(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_inventory_stock_count(uuid, uuid, uuid) to service_role;
grant execute on function public.save_inventory_stock_count_line(uuid, uuid, uuid, uuid, numeric, boolean, text) to service_role;
grant execute on function public.review_inventory_stock_count(uuid, uuid, uuid) to service_role;
grant execute on function public.book_inventory_stock_count(uuid, uuid, uuid, integer) to service_role;
grant execute on function public.discard_inventory_stock_count(uuid, uuid, uuid) to service_role;
grant execute on function public.read_inventory_stock_count(uuid, uuid) to service_role;
