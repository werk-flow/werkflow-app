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
-- 3. book_inventory_stock_count locks the count, then each counted article's
--    stock row in article order. When a quantity on hand differs from the one
--    the review showed, it books nothing and names those articles; the screen
--    reviews again. Otherwise it books one `correction` movement per
--    difference, naming the count, and closes it, all in one transaction.
--    A booked count answers a repeat confirm without booking again.
-- 4. Discarding deletes an open count with its lines; a booked count stays.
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
-- Expand-only: two new tables, one nullable column on inventory_movements.

create table public.inventory_stock_counts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  location_id uuid not null references public.inventory_locations(id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'booked')),
  revision integer not null default 0 check (revision >= 0),
  reviewed_revision integer check (reviewed_revision >= 0),
  started_by uuid references public.profiles(id) on delete set null,
  booked_by uuid references public.profiles(id) on delete set null,
  booked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_stock_counts_booked_at check ((status = 'booked') = (booked_at is not null))
);

create unique index inventory_stock_counts_one_open_per_location
  on public.inventory_stock_counts (organization_id, location_id) where status = 'open';
create unique index inventory_stock_counts_replident_idx
  on public.inventory_stock_counts (id, organization_id);
create index inventory_stock_counts_location_id_fk_idx on public.inventory_stock_counts (location_id);
create index inventory_stock_counts_started_by_fk_idx on public.inventory_stock_counts (started_by);
create index inventory_stock_counts_booked_by_fk_idx on public.inventory_stock_counts (booked_by);

create table public.inventory_stock_count_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  stock_count_id uuid not null references public.inventory_stock_counts(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  counted_quantity numeric(12,3) check (counted_quantity >= 0),
  reviewed_on_hand numeric(12,3) check (reviewed_on_hand >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_stock_count_lines_one_per_item unique (stock_count_id, item_id)
);

create index inventory_stock_count_lines_organization_id_fk_idx
  on public.inventory_stock_count_lines (organization_id);
create index inventory_stock_count_lines_item_id_fk_idx on public.inventory_stock_count_lines (item_id);

comment on column public.inventory_stock_count_lines.counted_quantity is
  'The counted quantity in the article''s base unit; null is „nicht gezählt“ and books nothing.';
comment on column public.inventory_stock_count_lines.reviewed_on_hand is
  'The quantity on hand the last review showed; the booking refuses the count when it changed since.';

alter table public.inventory_movements
  add column stock_count_id uuid references public.inventory_stock_counts(id) on delete restrict;
create index inventory_movements_stock_count_id_fk_idx
  on public.inventory_movements (stock_count_id) where stock_count_id is not null;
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
grant select, insert, update, delete on table public.inventory_stock_counts to service_role;
grant select, insert, update, delete on table public.inventory_stock_count_lines to service_role;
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

-- The open count of a location, or a new one. Refusals: not_authorized,
-- location_not_found.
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
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  perform 1 from public.inventory_locations location
  where location.id = p_location_id and location.organization_id = p_organization_id and location.is_active
  for share;
  if not found then
    raise exception 'location_not_found';
  end if;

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
  return v_count_id;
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

-- Records a counted quantity for one article, or none (p_counted_quantity
-- null), which also adds an article to the count. Returns the new revision.
-- Refusals: not_authorized, invalid_input, count_not_found, count_booked,
-- item_not_found.
create function public.save_inventory_stock_count_line(
  p_organization_id uuid,
  p_actor_id uuid,
  p_stock_count_id uuid,
  p_item_id uuid,
  p_counted_quantity numeric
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
  if p_counted_quantity < 0 or p_counted_quantity <> round(p_counted_quantity, 3) then
    raise exception 'invalid_input';
  end if;
  v_count := app_private.lock_open_inventory_stock_count(p_organization_id, p_stock_count_id);
  perform 1 from public.inventory_items item
  where item.id = p_item_id and item.organization_id = p_organization_id
    and item.is_active and item.track_quantity;
  if not found then
    raise exception 'item_not_found';
  end if;

  insert into public.inventory_stock_count_lines (organization_id, stock_count_id, item_id, counted_quantity)
  values (p_organization_id, v_count.id, p_item_id, p_counted_quantity)
  on conflict (stock_count_id, item_id) do update set counted_quantity = excluded.counted_quantity;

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
-- - changed: an entry or a review since p_revision, or a quantity on hand
--   that differs from the review (those articles in changedItemIds). Nothing
--   is written; the screen reviews again.
-- Refusals: not_authorized, count_not_found, location_not_found, item_not_found,
-- count_changed (a stock row created during the booking; nothing is written).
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
  v_line record;
  v_changed uuid[] := '{}';
  v_corrections integer := 0;
  v_on_hand numeric(12,3);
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

  -- First pass: lock the counted articles' stock rows in article order and
  -- compare them with the review. A place without a stock row holds 0.
  perform 1 from public.inventory_stock_levels stock
  where stock.organization_id = p_organization_id
    and stock.location_id = v_count.location_id
    and stock.item_id in (
      select line.item_id from public.inventory_stock_count_lines line
      where line.stock_count_id = v_count.id and line.counted_quantity is not null
    )
  order by stock.item_id
  for update;
  select coalesce(array_agg(line.item_id order by line.item_id), '{}') into v_changed
  from public.inventory_stock_count_lines line
  left join public.inventory_stock_levels stock
    on stock.organization_id = p_organization_id
    and stock.item_id = line.item_id
    and stock.location_id = v_count.location_id
  where line.stock_count_id = v_count.id
    and line.counted_quantity is not null
    and line.reviewed_on_hand is distinct from coalesce(stock.quantity_on_hand, 0);
  if cardinality(v_changed) > 0 then
    return jsonb_build_object(
      'status', 'changed', 'alreadyBooked', false, 'corrections', 0, 'changedItemIds', to_jsonb(v_changed)
    );
  end if;

  -- Second pass: one correction per difference.
  for v_line in
    select line.item_id, line.counted_quantity, line.reviewed_on_hand
    from public.inventory_stock_count_lines line
    where line.stock_count_id = v_count.id
      and line.counted_quantity is not null
      and line.counted_quantity <> line.reviewed_on_hand
    order by line.item_id
  loop
    perform 1 from public.inventory_items item
    where item.id = v_line.item_id and item.organization_id = p_organization_id
      and item.is_active and item.track_quantity;
    if not found then
      raise exception 'item_not_found';
    end if;
    -- A stock row created since the first pass names a booking the review
    -- never showed: the whole count rolls back and is reviewed again.
    insert into public.inventory_stock_levels (organization_id, item_id, location_id, quantity_on_hand)
    values (p_organization_id, v_line.item_id, v_count.location_id, 0)
    on conflict (organization_id, item_id, location_id) do nothing;
    select stock.quantity_on_hand into v_on_hand from public.inventory_stock_levels stock
    where stock.organization_id = p_organization_id
      and stock.item_id = v_line.item_id
      and stock.location_id = v_count.location_id
    for update;
    if v_on_hand <> v_line.reviewed_on_hand then
      raise exception 'count_changed';
    end if;
    update public.inventory_stock_levels stock
    set quantity_on_hand = v_line.counted_quantity, updated_at = now()
    where stock.organization_id = p_organization_id
      and stock.item_id = v_line.item_id
      and stock.location_id = v_count.location_id;
    insert into public.inventory_movements (
      organization_id, item_id, location_id, movement_type, quantity_delta,
      quantity_before, quantity_after, actor_id, stock_count_id
    ) values (
      p_organization_id, v_line.item_id, v_count.location_id, 'correction',
      v_line.counted_quantity - v_line.reviewed_on_hand,
      v_line.reviewed_on_hand, v_line.counted_quantity, p_actor_id, v_count.id
    );
    v_corrections := v_corrections + 1;
  end loop;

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
    select item.id, item.name, item.internal_sku, item.unit,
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
revoke all on function public.save_inventory_stock_count_line(uuid, uuid, uuid, uuid, numeric)
  from public, anon, authenticated;
revoke all on function public.review_inventory_stock_count(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.book_inventory_stock_count(uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.discard_inventory_stock_count(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.read_inventory_stock_count(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_inventory_stock_count(uuid, uuid, uuid) to service_role;
grant execute on function public.save_inventory_stock_count_line(uuid, uuid, uuid, uuid, numeric) to service_role;
grant execute on function public.review_inventory_stock_count(uuid, uuid, uuid) to service_role;
grant execute on function public.book_inventory_stock_count(uuid, uuid, uuid, integer) to service_role;
grant execute on function public.discard_inventory_stock_count(uuid, uuid, uuid) to service_role;
grant execute on function public.read_inventory_stock_count(uuid, uuid) to service_role;
