-- Both inventory readers use this demand projection. A job owns its lines even
-- inside a project: an override never cascades. Project-owned lines follow the
-- lifecycle resolver, including cancellation derived from all child jobs.
create function public.read_inventory_open_material_demand(
  p_organization_id uuid,
  p_item_ids uuid[] default null
)
returns table(item_id uuid, quantity numeric, unreserved_quantity numeric)
language sql stable security invoker set search_path = '' as $$
  select line.item_id, sum(greatest(0, line.planned_quantity - line.taken_quantity)),
    sum(greatest(0, line.planned_quantity - line.taken_quantity - coalesce(held.quantity, 0)))
  from public.job_material_lines line
  left join public.jobs job on job.id = line.job_id and job.organization_id = p_organization_id
  left join public.projects project on project.id = line.project_id and project.organization_id = p_organization_id
  left join (
    select reservation.job_material_line_id, sum(reservation.quantity) as quantity
    from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id
    group by reservation.job_material_line_id
  ) held on held.job_material_line_id = line.id
  where line.organization_id = p_organization_id and line.status <> 'cancelled'
    and (p_item_ids is null or line.item_id = any(p_item_ids))
    and (case when line.job_id is not null then job.execution_state
      else app_private.resolve_project_execution_state(project.id) end)
      is distinct from 'cancelled'::public.work_execution_state
  group by line.item_id;
$$;

revoke all on function public.read_inventory_open_material_demand(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.read_inventory_open_material_demand(uuid, uuid[]) to service_role;

create or replace function public.list_inventory_page(p_organization_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
with settings as (
  select greatest(1, least(100000, coalesce((p_query->>'page')::integer, 1))) as page,
    lower(left(coalesce(p_query->>'search',''),200)) as search,
    coalesce(p_query->>'type','all') as item_type,
    coalesce(p_query->>'stock','all') as stock,
    nullif(p_query->>'location','all')::uuid as location_id,
    coalesce(p_query->>'tab','all') as tab
), stock as (
  select item_id, sum(quantity_on_hand) as quantity from public.inventory_stock_levels
  where organization_id=p_organization_id group by item_id
), planned as (
  select item_id, quantity, unreserved_quantity from public.read_inventory_open_material_demand(p_organization_id)
), reserved as (
  select item_id, sum(quantity) as quantity from public.inventory_reservations
  where organization_id = p_organization_id group by item_id
), facts as (
  select i.*, coalesce(s.quantity,0) as on_hand, coalesce(p.quantity,0) as planned,
    case when not i.track_quantity then 'in_stock' when greatest(0,coalesce(s.quantity,0)-coalesce(r.quantity,0))<coalesce(p.unreserved_quantity,0) then 'shortfall'
      when coalesce(s.quantity,0)<=0 then 'out_of_stock'
      when i.global_minimum_stock>0 and s.quantity<=i.global_minimum_stock then 'low_stock' else 'in_stock' end as stock_status,
    c.name as category_name, supplier.name as supplier_name
  from public.inventory_items i
  left join stock s on s.item_id=i.id left join planned p on p.item_id=i.id
  left join reserved r on r.item_id=i.id
  left join public.inventory_categories c on c.id=i.category_id and c.organization_id=i.organization_id
  left join public.inventory_suppliers supplier on supplier.id=i.supplier_id and supplier.organization_id=i.organization_id
  where i.organization_id=p_organization_id
), filtered as (
  select f.* from facts f cross join settings q where
    (q.tab<>'planned' or f.planned>0)
    and (q.item_type='all' or f.item_type=q.item_type)
    and (q.stock='all' or f.stock_status=q.stock)
    and (q.location_id is null or exists(select 1 from public.inventory_stock_levels s where s.organization_id=p_organization_id and s.item_id=f.id and s.location_id=q.location_id))
    and (q.search='' or strpos(lower(concat_ws(' ',f.name,f.description,f.internal_sku,f.manufacturer,f.supplier_article_number,f.category_name,f.supplier_name)),q.search)>0
      or exists(select 1 from public.inventory_item_barcodes b where b.organization_id=p_organization_id and b.item_id=f.id and strpos(lower(b.barcode_value),q.search)>0))
), page_items as (
  select id from filtered order by lower(name),id limit 50 offset (select (page-1)*50 from settings)
), location_page as (
  select id from public.inventory_locations where organization_id=p_organization_id
  order by sort_order,name,id limit 12 offset (select (page-1)*12 from settings)
), location_preview as (
  select s.location_id,s.item_id,row_number() over(partition by s.location_id order by lower(f.name),f.id) as position
  from public.inventory_stock_levels s join facts f on f.id=s.item_id
  where s.organization_id=p_organization_id and s.location_id in(select id from location_page)
), support_ids as (
  select id from page_items where (select tab from settings) in ('all','planned')
  union select item_id from location_preview where position<=6 and (select tab from settings)='locations'
)
select jsonb_build_object(
  'ids',coalesce((select jsonb_agg(id) from page_items),'[]'::jsonb),
  'supportIds',coalesce((select jsonb_agg(id) from support_ids),'[]'::jsonb),
  'total',(select count(*) from filtered),
  'locationIds',coalesce((select jsonb_agg(id) from location_page),'[]'::jsonb),
  'locationCounts',coalesce((select jsonb_object_agg(location_id,total) from (
    select location_id,count(*) as total from public.inventory_stock_levels where organization_id=p_organization_id group by location_id
  ) counts),'{}'::jsonb),
  'summary',(select jsonb_build_object('totalItems',count(*),'shortfallItems',count(*) filter(where stock_status='shortfall'),'lowStockItems',count(*) filter(where stock_status='low_stock'),
    'outOfStockItems',count(*) filter(where stock_status='out_of_stock'),'plannedQuantity',coalesce(sum(planned),0),
    'totalOnHand',coalesce(sum(on_hand),0),'stockedItems',count(*) filter(where on_hand>0),'plannedItems',count(*) filter(where planned>0)) from facts)
);
$$;

-- Cancellation and reopening change demand even without a reservation. Reuse
-- the ids-only, coalesced signal instead of refreshing for every job edit.
create constraint trigger work_execution_inventory_signal
  after insert on public.work_execution_events
  deferrable initially deferred for each row
  when (new.from_state = 'cancelled' or new.to_state = 'cancelled'
    or (new.project_id is not null and new.event_type = 'override_cleared'
      and app_private.resolve_project_execution_state(new.project_id) = 'cancelled'))
  execute function app_private.signal_inventory_page();
