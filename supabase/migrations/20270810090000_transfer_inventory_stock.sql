-- Paired office transfers preserve the total stock and append both sides once.
-- Prevention: Tier 1 transaction and ordered row locks, Tier 2 transfer SQL tests.
alter table public.inventory_movements add column transfer_id uuid;
create index inventory_movements_transfer_pair on public.inventory_movements (organization_id, transfer_id)
  where transfer_id is not null;

create function public.transfer_inventory_stock(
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
      and member.role in ('admin', 'buero') for share;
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

create or replace function public.list_inventory_movement_page(p_organization_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
with settings as (
  select greatest(1, least(100000, coalesce((p_query->>'page')::integer, 1))) as page,
    lower(left(coalesce(p_query->>'search', ''), 200)) as search,
    nullif(coalesce(p_query->>'location', 'all'), 'all')::uuid as location_id,
    coalesce(p_query->>'kind', 'all') as kind,
    nullif(coalesce(p_query->>'person', 'all'), 'all')::uuid as person_id,
    (nullif(p_query->>'from', '')::date)::timestamp at time zone 'Europe/Berlin' as from_at,
    (nullif(p_query->>'to', '')::date + 1)::timestamp at time zone 'Europe/Berlin' as to_at
), history as (
  select m.id, m.movement_type as kind, m.item_id, null::text as unit, m.location_id,
    m.quantity_delta as quantity, m.quantity_before, m.quantity_after,
    m.job_id, m.project_id, m.reason, m.actor_id, m.created_at, null::uuid as corrects_event_id
  from public.inventory_movements m
  where m.organization_id = p_organization_id
  union all
  select e.id, case when e.corrects_event_id is null then 'job_use' else 'job_use_correction' end,
    e.item_id, e.unit, null::uuid, e.quantity, null::numeric, null::numeric,
    e.job_id, e.project_id, e.note, e.actor_id, e.created_at, e.corrects_event_id
  from public.job_material_use_events e
  where e.organization_id = p_organization_id
), filtered as (
  select h.* from history h
  cross join settings q
  join public.inventory_items i on i.id = h.item_id and i.organization_id = p_organization_id
  where (q.kind = 'all' or h.kind = q.kind or (q.kind = 'transfer' and h.kind in ('transfer_in', 'transfer_out')))
    and (q.location_id is null or h.location_id = q.location_id)
    and (q.person_id is null or h.actor_id = q.person_id)
    and (q.from_at is null or h.created_at >= q.from_at)
    and (q.to_at is null or h.created_at < q.to_at)
    and (q.search = ''
      or strpos(lower(concat_ws(' ', i.name, i.internal_sku, i.manufacturer, i.supplier_article_number)), q.search) > 0
      or exists (
        select 1 from public.inventory_item_barcodes b
        where b.organization_id = p_organization_id and b.item_id = h.item_id
          and strpos(lower(b.barcode_value), q.search) > 0
      ))
), page_rows as (
  select * from filtered
  order by created_at desc, id desc
  limit 50 offset (select (page - 1) * 50 from settings)
), actors as (
  select actor_id from public.inventory_movements where organization_id = p_organization_id and actor_id is not null
  union
  select actor_id from public.job_material_use_events where organization_id = p_organization_id
)
select jsonb_build_object(
  'total', (select count(*) from filtered),
  'hasAny', exists (select 1 from history),
  'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'firstName', p.first_name, 'lastName', p.last_name, 'email', p.email)
      order by lower(coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email, '')), p.id)
    from actors a join public.profiles p on p.id = a.actor_id
  ), '[]'::jsonb),
  'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id,
      'kind', r.kind,
      'itemId', r.item_id,
      'itemName', i.name,
      'unit', coalesce(r.unit, i.unit),
      'locationId', r.location_id,
      'locationName', l.name,
      'counterLocationName', counter_location.name,
      'quantity', r.quantity,
      'quantityBefore', r.quantity_before,
      'quantityAfter', r.quantity_after,
      'jobId', j.id,
      'jobNumber', j.job_number,
      'jobTitle', j.title,
      'projectId', pr.id,
      'projectNumber', pr.project_number,
      'projectName', pr.name,
      'reason', r.reason,
      'actorId', r.actor_id,
      'createdAt', r.created_at,
      'correctsEventId', r.corrects_event_id
    ) order by r.created_at desc, r.id desc)
    from page_rows r
    join public.inventory_items i on i.id = r.item_id and i.organization_id = p_organization_id
    left join public.inventory_locations l on l.id = r.location_id and l.organization_id = p_organization_id
    left join public.inventory_movements original on original.id = r.id and original.organization_id = p_organization_id
    left join public.inventory_movements peer on peer.transfer_id = original.transfer_id
      and peer.organization_id = p_organization_id and peer.movement_type <> original.movement_type
    left join public.inventory_locations counter_location on counter_location.id = peer.location_id
      and counter_location.organization_id = p_organization_id
    left join public.jobs j on j.id = r.job_id and j.organization_id = p_organization_id
    left join public.projects pr on pr.id = r.project_id and pr.organization_id = p_organization_id
  ), '[]'::jsonb)
);
$$;

revoke all on function public.list_inventory_movement_page(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.list_inventory_movement_page(uuid, jsonb) to service_role;
comment on function public.list_inventory_movement_page(uuid, jsonb) is 'Manager-authorized server reader. One page of the organization''s stock movements and material use events with filters, total and the people who booked; never a cost; no browser execute grant.';

