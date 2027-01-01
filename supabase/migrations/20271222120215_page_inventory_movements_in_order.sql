-- A stock count or import can book a whole batch at one instant. Both streams
-- need the id in index order to stop in the middle of such a batch.
create index inventory_movements_page_idx on public.inventory_movements (organization_id, created_at desc, id desc);
create index job_material_use_events_page_idx on public.job_material_use_events (organization_id, created_at desc, id desc);

-- Count repeated bookings together before checking the article's organization.
create index inventory_movements_item_actor_idx on public.inventory_movements (organization_id, item_id, actor_id);
-- @destructive: after release d27943a04: no caller names this index and the page index keeps its organization and timestamp order.
drop index public.inventory_movements_org_created_idx;

create or replace function public.list_inventory_movement_page(p_organization_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path = ''
-- Keep each stream in index order even if the latest timestamp has an unusually large batch.
set enable_sort = off set enable_incremental_sort = off set enable_seqscan = off
set jit = off set plan_cache_mode = force_generic_plan as $$
declare
  v_page integer := greatest(1, least(100000, coalesce((p_query->>'page')::integer, 1)));
  v_search text := lower(left(coalesce(p_query->>'search', ''), 200));
  v_location uuid := nullif(coalesce(p_query->>'location', 'all'), 'all')::uuid;
  v_kind text := coalesce(p_query->>'kind', 'all');
  v_person uuid := nullif(coalesce(p_query->>'person', 'all'), 'all')::uuid;
  v_from timestamptz := (nullif(p_query->>'from', '')::date)::timestamp at time zone 'Europe/Berlin';
  v_to timestamptz := (nullif(p_query->>'to', '')::date + 1)::timestamp at time zone 'Europe/Berlin';
  v_all boolean := v_kind = 'all' and v_location is null and v_person is null and v_from is null and v_to is null;
begin
return (
with history as (
  (select m.id, m.movement_type as kind, m.item_id, null::text as unit, m.location_id,
    m.quantity_delta as quantity, m.quantity_before, m.quantity_after,
    m.job_id, m.project_id, m.reason, m.actor_id, m.created_at, null::uuid as corrects_event_id
  from public.inventory_movements m
  where m.organization_id = p_organization_id
  order by created_at desc, id desc)
  union all
  (select e.id, case when e.corrects_event_id is null then 'job_use' else 'job_use_correction' end,
    e.item_id, e.unit, null::uuid, e.quantity, null::numeric, null::numeric,
    e.job_id, e.project_id, e.note, e.actor_id, e.created_at, e.corrects_event_id
  from public.job_material_use_events e
  where e.organization_id = p_organization_id
  order by created_at desc, id desc)
), items as (
  -- The ledger foreign keys cover item_id alone. Check the organization even without a search.
  select i.id from public.inventory_items i
  where i.organization_id is not distinct from p_organization_id
    and (v_search = ''
      or strpos(lower(concat_ws(' ', i.name, i.internal_sku, i.manufacturer, i.supplier_article_number)), v_search) > 0
      or exists (
        select 1 from public.inventory_item_barcodes b
        where b.organization_id = p_organization_id and b.item_id = i.id
          and strpos(lower(b.barcode_value), v_search) > 0
      ))
), bookings as not materialized (
  select h.*,
    (v_kind = 'all' or h.kind = v_kind or (v_kind = 'transfer' and h.kind in ('transfer_in', 'transfer_out')))
    and (v_location is null or h.location_id = v_location)
    and (v_person is null or h.actor_id = v_person)
    and (v_from is null or h.created_at >= v_from)
    and (v_to is null or h.created_at < v_to) as matches
  from history h
), counts as (
  -- Without a booking filter each ledger needs only the item and actor.
  select item_id, actor_id, count(*) as matched
  from public.inventory_movements where v_all and organization_id = p_organization_id group by item_id, actor_id
  union all
  select item_id, actor_id, count(*)
  from public.job_material_use_events where v_all and organization_id = p_organization_id group by item_id, actor_id
  union all
  select item_id, actor_id, count(*) filter (where matches)
  from bookings where not v_all group by item_id, actor_id
), checked as (
  select c.actor_id, c.matched, i.id as item_id
  from counts c left join lateral (select id from items where id = c.item_id limit 1) i on true
), actors as (
  -- Even an actor whose bookings are all filtered out belongs in the picker.
  select actor_id, sum(matched) filter (where item_id is not null) as matched
  from checked group by actor_id
), page_rows as (
  -- Reuse the checked ids as a membership test so a rare search never looks up an article per booking.
  select b.* from bookings b
  where b.matches and (b.item_id in (select distinct item_id from checked where matched > 0)) is true
  order by b.created_at desc, b.id desc
  limit 50 offset (v_page - 1) * 50
)
select jsonb_build_object(
  'total', (select coalesce(sum(matched), 0) from actors),
  'hasAny', exists (select 1 from actors),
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
    -- Seek by id, then check the organization. Offering both as index conditions can make
    -- PostgreSQL walk every project in the organization even for a null project id.
    join lateral (select name, unit from public.inventory_items
      where id = r.item_id and organization_id is not distinct from p_organization_id limit 1) i on true
    left join lateral (select name from public.inventory_locations
      where id = r.location_id and organization_id is not distinct from p_organization_id limit 1) l on true
    left join lateral (select transfer_id, movement_type from public.inventory_movements
      where id = r.id and organization_id is not distinct from p_organization_id limit 1) original on true
    left join lateral (select location_id from public.inventory_movements
      where transfer_id = original.transfer_id and organization_id = p_organization_id
        and movement_type <> original.movement_type offset 0) peer on true
    left join lateral (select name from public.inventory_locations
      where id = peer.location_id and organization_id is not distinct from p_organization_id limit 1) counter_location on true
    left join lateral (select id, job_number, title from public.jobs
      where id = r.job_id and organization_id is not distinct from p_organization_id limit 1) j on true
    left join lateral (select id, project_number, name from public.projects
      where id = r.project_id and organization_id is not distinct from p_organization_id limit 1) pr on true
  ), '[]'::jsonb)
)
);
end;
$$;
