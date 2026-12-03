-- Operational members may refill vehicles through the same atomic stock transfer.
-- Prevention: Tier 1 role and tenant checks, Tier 2 employee transfer and Data API tests.
create or replace function public.transfer_inventory_stock(
  p_organization_id uuid, p_actor_id uuid, p_item_id uuid,
  p_from_location_id uuid, p_to_location_id uuid, p_quantity numeric,
  p_note text, p_operation_id uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_location uuid;
  v_from numeric(12,3);
  v_to numeric(12,3);
  v_quantity numeric(12,3);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_booked public.inventory_movements%rowtype;
  v_peer public.inventory_movements%rowtype;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero', 'employee') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if p_quantity is null or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
    or p_quantity <= 0 or p_quantity >= 1000000000 or p_quantity <> round(p_quantity, 3) then
    raise exception 'quantity_required';
  end if;
  v_quantity := p_quantity;
  if p_operation_id is null or p_item_id is null or p_from_location_id is null or p_to_location_id is null
    or length(v_note) > 2000 then raise exception 'invalid_input'; end if;
  if p_from_location_id = p_to_location_id then raise exception 'same_location'; end if;

  -- Share the operation namespace with take, return and use, before stock locks.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':material_operation:' || p_operation_id::text, 0));
  select * into v_booked from public.inventory_movements movement
    where movement.organization_id = p_organization_id and movement.operation_id = p_operation_id;
  if found then
    select * into v_peer from public.inventory_movements movement
      where movement.organization_id = p_organization_id and movement.transfer_id = v_booked.transfer_id
        and movement.movement_type = 'transfer_in';
    if v_booked.movement_type = 'transfer_out' and v_booked.transfer_id = p_operation_id
      and v_booked.item_id = p_item_id and v_booked.actor_id = p_actor_id
      and v_booked.location_id = p_from_location_id and v_peer.location_id = p_to_location_id
      and v_booked.quantity_delta = -v_quantity and v_booked.reason is not distinct from v_note then
      return v_booked.transfer_id;
    end if;
    raise exception 'material_idempotency_conflict';
  end if;
  if exists (select 1 from public.job_material_use_events event
    where event.organization_id = p_organization_id and event.operation_id = p_operation_id) then
    raise exception 'material_idempotency_conflict';
  end if;

  perform 1 from public.inventory_items item where item.organization_id = p_organization_id
    and item.id = p_item_id and item.is_active and item.track_quantity for share;
  if not found then raise exception 'item_not_found'; end if;
  -- Lock metadata and stock in the same fixed order, including missing rows.
  for v_location in select location_id from unnest(array[p_from_location_id, p_to_location_id]) location_id
    order by location_id loop
    perform 1 from public.inventory_locations location where location.organization_id = p_organization_id
      and location.id = v_location and location.is_active for share;
    if not found then raise exception 'location_not_found'; end if;
    insert into public.inventory_stock_levels (organization_id, item_id, location_id, quantity_on_hand)
      values (p_organization_id, p_item_id, v_location, 0)
      on conflict (organization_id, item_id, location_id) do nothing;
    perform 1 from public.inventory_stock_levels stock where stock.organization_id = p_organization_id
      and stock.item_id = p_item_id and stock.location_id = v_location for update;
  end loop;
  select stock.quantity_on_hand into v_from from public.inventory_stock_levels stock
    where stock.organization_id = p_organization_id and stock.item_id = p_item_id and stock.location_id = p_from_location_id;
  select stock.quantity_on_hand into v_to from public.inventory_stock_levels stock
    where stock.organization_id = p_organization_id and stock.item_id = p_item_id and stock.location_id = p_to_location_id;
  if v_from < v_quantity then raise exception 'stock_would_go_negative'; end if;
  if v_to + v_quantity >= 1000000000 then raise exception 'quantity_required'; end if;

  update public.inventory_stock_levels stock set quantity_on_hand = case when stock.location_id = p_from_location_id
      then v_from - v_quantity else v_to + v_quantity end, updated_at = now()
    where stock.organization_id = p_organization_id and stock.item_id = p_item_id
      and stock.location_id in (p_from_location_id, p_to_location_id);
  -- Only the outgoing row carries operation_id, which stays unique across all movements.
  insert into public.inventory_movements (organization_id, item_id, location_id, movement_type,
    quantity_delta, quantity_before, quantity_after, actor_id, reason, operation_id, transfer_id)
  values (p_organization_id, p_item_id, p_from_location_id, 'transfer_out', -v_quantity,
      v_from, v_from - v_quantity, p_actor_id, v_note, p_operation_id, p_operation_id),
    (p_organization_id, p_item_id, p_to_location_id, 'transfer_in', v_quantity,
      v_to, v_to + v_quantity, p_actor_id, v_note, null, p_operation_id);
  return p_operation_id;
end $$;
revoke all on function public.transfer_inventory_stock(uuid,uuid,uuid,uuid,uuid,numeric,text,uuid) from public, anon, authenticated;
grant execute on function public.transfer_inventory_stock(uuid,uuid,uuid,uuid,uuid,numeric,text,uuid) to service_role;

-- Quantity-only rows can reach members and their Realtime sessions; metadata stays manager-only.
-- Column grants keep a future money or supplier column private by default.
-- @destructive: after release f5a7807baa05: this build's stock readers use the service role; the replacement column grants also preserve authenticated SELECT * over all six existing columns and Realtime
revoke select on table public.inventory_stock_levels from authenticated;
grant select (id, organization_id, item_id, location_id, quantity_on_hand, updated_at)
  on table public.inventory_stock_levels to authenticated;
create policy inventory_stock_members_select on public.inventory_stock_levels
  for select to authenticated
  using (organization_id in (select app_private.get_user_org_ids((select auth.uid()))));

-- One safe invalidation per organization, with no article, place, price or supplier content.
create table public.inventory_page_signals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.inventory_page_signals enable row level security;
create policy inventory_page_signals_member_select on public.inventory_page_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_org_ids((select auth.uid()))));
revoke all on table public.inventory_page_signals from public, anon, authenticated, service_role;
grant select on table public.inventory_page_signals to service_role;
grant select (id, organization_id, updated_at) on table public.inventory_page_signals to authenticated;
create unique index inventory_page_signals_replident_idx
  on public.inventory_page_signals (id, organization_id);
alter table public.inventory_page_signals
  replica identity using index inventory_page_signals_replident_idx;
alter publication supabase_realtime add table public.inventory_page_signals;
create trigger emit_realtime_deletion after delete on public.inventory_page_signals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

create function app_private.signal_inventory_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'inventory_items' then
      if (new.name, new.unit, new.is_active, new.track_quantity)
        is not distinct from (old.name, old.unit, old.is_active, old.track_quantity) then return null; end if;
    elsif (new.name, new.is_active) is not distinct from (old.name, old.is_active) then return null;
    end if;
  end if;
  insert into public.inventory_page_signals (organization_id)
    select organization.id from public.organizations organization where organization.id = new.organization_id
    on conflict (organization_id) do update set updated_at = now();
  return null;
end $$;
revoke all on function app_private.signal_inventory_page() from public, anon, authenticated, service_role;
create trigger inventory_items_signal_page
  after insert or update of name, unit, is_active, track_quantity on public.inventory_items
  for each row execute function app_private.signal_inventory_page();
create trigger inventory_locations_signal_page
  after insert or update of name, is_active on public.inventory_locations
  for each row execute function app_private.signal_inventory_page();
insert into public.inventory_page_signals (organization_id) select id from public.organizations
  on conflict (organization_id) do nothing;
