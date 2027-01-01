begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('97000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','inventory-page@example.test','',now(),'{}','{}',now(),now());
insert into public.organizations(id,name,admin_id,unique_code) values
('97000000-0000-4000-8000-000000000002','Inventory pagination','97000000-0000-4000-8000-000000000001','INVPAGE'),
('97000000-0000-4000-8000-000000000003','Foreign inventory','97000000-0000-4000-8000-000000000001','INVFOREIGN');
insert into public.inventory_items(organization_id,name,item_type,unit,created_by)
select '97000000-0000-4000-8000-000000000002','Item '||lpad(number::text,4,'0'),'material','piece','97000000-0000-4000-8000-000000000001' from generate_series(1,1105) number;
insert into public.inventory_items(organization_id,name,item_type,unit,created_by)
values('97000000-0000-4000-8000-000000000003','Foreign only','material','piece','97000000-0000-4000-8000-000000000001');
insert into public.inventory_locations(organization_id,name,location_type,created_by)
select '97000000-0000-4000-8000-000000000002','Location '||lpad(number::text,2,'0'),'storage','97000000-0000-4000-8000-000000000001' from generate_series(1,13) number;
insert into public.inventory_item_barcodes(organization_id,item_id,barcode_value,is_primary)
select organization_id,id,'literal %_ target',true from public.inventory_items where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 1055';
insert into public.inventory_stock_levels(organization_id,item_id,location_id,quantity_on_hand)
select item.organization_id,item.id,location.id,2 from public.inventory_items item join public.inventory_locations location on location.organization_id=item.organization_id and location.name='Location 01'
where item.organization_id='97000000-0000-4000-8000-000000000002';
do $$
declare first_page jsonb; last_page jsonb; searched jsonb; locations jsonb;
begin
 first_page:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{}');
 last_page:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"page":23}');
 if (first_page->>'total')::int is distinct from 1105 or jsonb_array_length(first_page->'ids') is distinct from 50 or jsonb_array_length(last_page->'ids') is distinct from 5 then raise exception 'global inventory count or page completeness failed'; end if;
 if exists(select 1 from jsonb_array_elements_text(first_page->'ids') a join jsonb_array_elements_text(last_page->'ids') b on a.value=b.value) then raise exception 'inventory pages overlap'; end if;
 if (first_page->'summary'->>'totalOnHand')::numeric is distinct from 2210 or (first_page->'summary'->>'stockedItems')::int is distinct from 1105 then raise exception 'inventory summaries were derived from current page'; end if;
 searched:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"search":"literal %_"}');
 if (searched->>'total')::int is distinct from 1 then raise exception 'global literal barcode search failed'; end if;
 searched:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"search":"Foreign only"}');
 if (searched->>'total')::int is distinct from 0 then raise exception 'foreign inventory exposed'; end if;
 locations:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"tab":"locations","page":2}');
 if jsonb_array_length(locations->'locationIds') is distinct from 1 then raise exception 'location paging failed'; end if;
 if has_function_privilege('anon','public.list_inventory_page(uuid,jsonb)','execute') or has_function_privilege('authenticated','public.list_inventory_page(uuid,jsonb)','execute') then raise exception 'inventory reader has direct client grant'; end if;
 if not has_function_privilege('service_role','public.list_inventory_page(uuid,jsonb)','execute') then raise exception 'inventory server reader grant missing'; end if;
end $$;

update public.inventory_items set item_type='tool',global_minimum_stock=3 where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 1055';
insert into public.jobs(id,organization_id,title,job_number,created_by) values('97000000-0000-4000-8000-000000000010','97000000-0000-4000-8000-000000000002','Pagination material','PAGE-MATERIAL','97000000-0000-4000-8000-000000000001');
insert into public.job_material_lines(organization_id,job_id,item_id,planned_quantity,taken_quantity,created_by)
select organization_id,'97000000-0000-4000-8000-000000000010',id,5,4,'97000000-0000-4000-8000-000000000001' from public.inventory_items where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 1055';
-- Item 1056 holds 2 and 4 are planned: the demand exceeds the stock.
insert into public.job_material_lines(organization_id,job_id,item_id,planned_quantity,taken_quantity,created_by)
select organization_id,'97000000-0000-4000-8000-000000000010',id,4,0,'97000000-0000-4000-8000-000000000001' from public.inventory_items where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 1056';
do $$ declare result jsonb; target_location uuid; begin
 result:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"type":"tool","stock":"low_stock"}');
 if (result->>'total')::int is distinct from 1 or (result#>>'{summary,lowStockItems}')::int is distinct from 1 then raise exception 'type/stock filters or global low-stock count failed'; end if;
 result:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"stock":"shortfall"}');
 if (result->>'total')::int is distinct from 1 or (result#>>'{summary,shortfallItems}')::int is distinct from 1 then raise exception 'planned demand above stock lacks its own status or summary count'; end if;
 if (result->'ids'->>0)::uuid is distinct from(select id from public.inventory_items where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 1056') then raise exception 'the shortfall filter listed the wrong item'; end if;
 result:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"tab":"planned"}');
 if (result->>'total')::int is distinct from 2 or (result#>>'{summary,plannedQuantity}')::numeric is distinct from 5 then raise exception 'remaining planned material or planned filter failed'; end if;
 select id into target_location from public.inventory_locations where organization_id='97000000-0000-4000-8000-000000000002' and name='Location 02';
 result:=public.list_inventory_page('97000000-0000-4000-8000-000000000002',jsonb_build_object('location',target_location));
 if (result->>'total')::int is distinct from 0 or (result#>>'{summary,totalItems}')::int is distinct from 1105 then raise exception 'location filter lost global summary'; end if;
 result:=public.list_inventory_page('97000000-0000-4000-8000-000000000002','{"stock":"out_of_stock"}');
 if (result->>'total')::int is distinct from 0 then raise exception 'out-of-stock filter ignored'; end if;
end $$;

-- The movement history (werk-flow/werkflow-planning#374): 120 stock movements
-- share one timestamp, 23:30 UTC on 10 March, which is 11 March in Berlin. A
-- use and its correction on the job line join them; another organization's
-- movement must never appear.
insert into public.inventory_locations(id,organization_id,name,location_type,created_by) values
('97000000-0000-4000-8000-000000000020','97000000-0000-4000-8000-000000000003','Foreign Lager','storage','97000000-0000-4000-8000-000000000001');
insert into public.inventory_movements(organization_id,item_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,actor_id,reason,created_at)
select item.organization_id,item.id,location.id,'stock_in',1,number-1,number,'97000000-0000-4000-8000-000000000001','Zugang '||number,'2026-03-10 23:30:00+00'
from generate_series(1,120) number
join public.inventory_items item on item.organization_id='97000000-0000-4000-8000-000000000002' and item.name='Item 0001'
join public.inventory_locations location on location.organization_id=item.organization_id and location.name='Location 01';
insert into public.inventory_movements(organization_id,item_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,created_at)
select item.organization_id,item.id,'97000000-0000-4000-8000-000000000020','stock_in',1,0,1,'2026-03-10 23:30:00+00'
from public.inventory_items item where item.organization_id='97000000-0000-4000-8000-000000000003';
insert into public.job_material_use_events(id,organization_id,job_id,job_material_line_id,item_id,unit,quantity,cost_amount_cents,cost_price_quantity,actor_id,created_at)
select '97000000-0000-4000-8000-000000000021',line.organization_id,line.job_id,line.id,line.item_id,'piece',2,412,1,'97000000-0000-4000-8000-000000000001','2026-03-12 09:00:00+00'
from public.job_material_lines line join public.inventory_items item on item.id=line.item_id where item.name='Item 1055' and line.organization_id='97000000-0000-4000-8000-000000000002';
insert into public.job_material_use_events(organization_id,job_id,job_material_line_id,item_id,unit,quantity,cost_amount_cents,cost_price_quantity,corrects_event_id,note,actor_id,created_at)
select organization_id,job_id,job_material_line_id,item_id,unit,-1,cost_amount_cents,cost_price_quantity,id,'Zu viel gebucht',actor_id,'2026-03-12 10:00:00+00'
from public.job_material_use_events where id='97000000-0000-4000-8000-000000000021';
do $$
declare
 v_org constant uuid:='97000000-0000-4000-8000-000000000002';
 pages jsonb[]; result jsonb; seen int; location_one uuid;
begin
 pages:=array[public.list_inventory_movement_page(v_org,'{}'),public.list_inventory_movement_page(v_org,'{"page":2}'),public.list_inventory_movement_page(v_org,'{"page":3}')];
 if (pages[1]->>'total')::int is distinct from 122 then raise exception 'the movement total does not cover the whole organization, or counts a foreign movement'; end if;
 if jsonb_array_length(pages[1]->'rows') is distinct from 50 or jsonb_array_length(pages[2]->'rows') is distinct from 50 or jsonb_array_length(pages[3]->'rows') is distinct from 22 then raise exception 'a movement page is incomplete'; end if;
 select count(distinct row->>'id') into seen from unnest(pages) page, jsonb_array_elements(page->'rows') row;
 if seen is distinct from 122 then raise exception 'movement pages overlap or skip a row under equal timestamps'; end if;
 if (pages[1]->'rows'->0->>'kind') is distinct from 'job_use_correction' or (pages[1]->'rows'->1->>'kind') is distinct from 'job_use' then raise exception 'the history is not newest first, or a use event lacks its kind'; end if;
 if (pages[1]->'rows'->0->>'correctsEventId') is distinct from '97000000-0000-4000-8000-000000000021' then raise exception 'a correction does not name the event it corrects'; end if;
 if (pages[1]->'rows'->1->>'locationId') is not null or (pages[1]->'rows'->1->>'quantityBefore') is not null or (pages[1]->'rows'->1->>'unit') is distinct from 'piece' then raise exception 'a use event shows a stock effect or loses its unit'; end if;
 if exists(select 1 from unnest(pages) page, jsonb_array_elements(page->'rows') row, jsonb_object_keys(row) key where key ilike '%cost%') then raise exception 'the movement history carries a cost'; end if;
 if exists(select 1 from unnest(pages) page, jsonb_array_elements(page->'rows') row where row->>'itemName'='Foreign only') then raise exception 'a foreign movement appears in the history'; end if;
 if (pages[1]->>'hasAny')::boolean is not true or jsonb_array_length(pages[1]->'people') is distinct from 1 or (pages[1]->'people'->0->>'id') is distinct from '97000000-0000-4000-8000-000000000001' then raise exception 'the people who booked are not listed once each'; end if;

 select id into location_one from public.inventory_locations where organization_id=v_org and name='Location 01';
 result:=public.list_inventory_movement_page(v_org,jsonb_build_object('location',location_one));
 if (result->>'total')::int is distinct from 120 then raise exception 'the Lager filter keeps a use event or loses a movement'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"location":"97000000-0000-4000-8000-000000000020"}');
 if (result->>'total')::int is distinct from 0 then raise exception 'a foreign Lager shows its movements'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"kind":"job_use"}');
 if (result->>'total')::int is distinct from 1 then raise exception 'the kind filter does not separate a use from its correction'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"kind":"stock_in"}');
 if (result->>'total')::int is distinct from 120 then raise exception 'the kind filter lost a stock movement'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"person":"97000000-0000-4000-8000-000000000001"}');
 if (result->>'total')::int is distinct from 122 then raise exception 'the person filter lost a booking'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"person":"97000000-0000-4000-8000-0000000000ff"}');
 if (result->>'total')::int is distinct from 0 then raise exception 'the person filter ignored the person'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"from":"2026-03-11","to":"2026-03-11"}');
 if (result->>'total')::int is distinct from 120 then raise exception 'the date range does not use the Berlin day'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"to":"2026-03-10"}');
 if (result->>'total')::int is distinct from 0 then raise exception 'the date range end includes the next Berlin day'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"from":"2026-03-12"}');
 if (result->>'total')::int is distinct from 2 then raise exception 'the date range start lost a later booking'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"search":"literal %_"}');
 if (result->>'total')::int is distinct from 2 then raise exception 'the article search does not match a barcode literally'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"search":"item 0001"}');
 if (result->>'total')::int is distinct from 120 then raise exception 'the article search does not match the article name'; end if;
 result:=public.list_inventory_movement_page(v_org,'{"search":"Foreign only"}');
 if (result->>'total')::int is distinct from 0 or (result->>'hasAny')::boolean is not true then raise exception 'an empty filter result is not told apart from an empty history'; end if;
 result:=public.list_inventory_movement_page('97000000-0000-4000-8000-000000000003','{"search":"Item"}');
 if (result->>'total')::int is distinct from 0 then raise exception 'another organization reads this organization''s movements'; end if;

 if has_function_privilege('anon','public.list_inventory_movement_page(uuid,jsonb)','execute') or has_function_privilege('authenticated','public.list_inventory_movement_page(uuid,jsonb)','execute') then raise exception 'movement reader has direct client grant'; end if;
 if not has_function_privilege('service_role','public.list_inventory_movement_page(uuid,jsonb)','execute') then raise exception 'movement server reader grant missing'; end if;
end $$;

-- Compare complete answers, including the unfiltered people and hasAny when the page is empty.
savepoint movement_comparison;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('97000000-0000-4000-8000-000000000022','00000000-0000-0000-0000-000000000000','authenticated','authenticated','second-booking@example.test','',now(),'{}','{}',now(),now());
-- Mix both ledgers across the same page boundary. Include inactive records, a missing job
-- and location, and bookings whose article is missing or belongs to the other organization.
set local session_replication_role = replica;
do $$
declare
  org constant uuid := '97000000-0000-4000-8000-000000000002';
  actor constant uuid := '97000000-0000-4000-8000-000000000022';
  item uuid;
  place uuid;
  other_item uuid;
  missing uuid := gen_random_uuid();
  transfer uuid := gen_random_uuid();
begin
  update public.inventory_items set is_active=false, internal_sku='Rohr-12', manufacturer='Müller', supplier_article_number='L-875'
    where organization_id=org and name='Item 1055' returning id into strict item;
  update public.inventory_locations set is_active=false where organization_id=org and name='Location 02' returning id into strict place;
  select id into strict other_item from public.inventory_items where organization_id='97000000-0000-4000-8000-000000000003';
  insert into public.inventory_movements(organization_id,item_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,actor_id,transfer_id,created_at)
  values (org,missing,place,'stock_in',1,0,1,actor,null,'2026-03-15'),
    (org,other_item,place,'stock_in',1,0,1,actor,null,'2026-03-15'),
    (org,item,missing,'stock_out',-0.125,1,0.875,null,null,'2026-03-14'),
    (org,item,place,'transfer_out',-1,2,1,actor,transfer,'2026-03-13'),
    (org,item,(select id from public.inventory_locations where organization_id=org and name='Location 01'),
      'transfer_in',1,0,1,actor,transfer,'2026-03-13');
  insert into public.job_material_use_events(organization_id,job_id,job_material_line_id,item_id,unit,quantity,actor_id,created_at)
  select org,missing,gen_random_uuid(),item,'piece',n/10.0,actor,'2026-03-10 23:30:00+00' from generate_series(1,60) n;
end $$;
set local session_replication_role = origin;

-- The previous reader, from 20270810090000_transfer_inventory_stock.sql.
create function pg_temp.movement_before(p_organization_id uuid, p_query jsonb default '{}'::jsonb)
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
grant execute on function pg_temp.movement_before(uuid,jsonb) to service_role;
set local role service_role;
do $$
declare
  org constant uuid := '97000000-0000-4000-8000-000000000002';
  company uuid;
  query jsonb;
  place uuid;
begin
  select id into strict place from public.inventory_locations where organization_id=org and name='Location 01';
  for company, query in
    select org, filters || jsonb_build_object('page',page)
    from (values ('{}'::jsonb), ('{"kind":"transfer"}'), ('{"kind":"transfer_in"}'), ('{"kind":"stock_out"}'),
      ('{"kind":"job_use"}'), ('{"kind":"job_use_correction"}'), ('{"search":"literal %_"}'),
      ('{"search":"ROHR-12"}'), ('{"search":"mÜller"}'), ('{"search":"l-875"}'), ('{"search":"Foreign only"}'),
      ('{"person":"97000000-0000-4000-8000-000000000022"}'), (jsonb_build_object('location',place)),
      ('{"from":"2026-03-11","to":"2026-03-11"}'),
      ('{"kind":"job_use","search":"item 1055","person":"97000000-0000-4000-8000-000000000022","to":"2026-03-11"}')
    ) cases(filters) cross join generate_series(1,5) page
    union all
    select '97000000-0000-4000-8000-000000000003'::uuid, filters
    from (values ('{}'::jsonb), ('{"search":"Item"}')) foreign_company(filters)
  loop
    if public.list_inventory_movement_page(company,query) is distinct from pg_temp.movement_before(company,query) then
      raise exception 'movement page differs from the previous reader in % for %', company, query;
    end if;
  end loop;
end $$;
rollback to savepoint movement_comparison;

-- Employee pages filter before counting and paging, even beyond the former 10,000-row cap.
insert into public.inventory_locations(organization_id,name,location_type)
values ('97000000-0000-4000-8000-000000000002','Location 14','vehicle'),
  ('97000000-0000-4000-8000-000000000002','Location 15','vehicle');
insert into public.inventory_stock_levels(organization_id,item_id,location_id,quantity_on_hand)
select item.organization_id,item.id,location.id,3
from public.inventory_items item join public.inventory_locations location
  on location.organization_id=item.organization_id and (location.name between 'Location 02' and 'Location 10' or location.name='Location 14')
where item.organization_id='97000000-0000-4000-8000-000000000002';
update public.inventory_items set is_active=false where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 0001';
update public.inventory_items set track_quantity=false where organization_id='97000000-0000-4000-8000-000000000002' and name='Item 0002';
update public.inventory_locations set is_active=false where organization_id='97000000-0000-4000-8000-000000000002' and name='Location 10';
set local role service_role;
do $$ declare
 org constant uuid:='97000000-0000-4000-8000-000000000002';
 place uuid; result jsonb; first_page jsonb; second_page jsonb; last_page jsonb; second_places jsonb;
begin
 select id into place from public.inventory_locations where organization_id=org and name='Location 01';
 if (select count(*) from public.inventory_stock_levels where organization_id=org) <= 10000 then
   raise exception 'employee paging fixture must exceed the former stock cap'; end if;
 result:=public.list_employee_inventory_stock(org,'{}');
 select value into first_page from jsonb_array_elements(result->'places') where (value->>'id')::uuid=place;
 result:=public.list_employee_inventory_stock(org,jsonb_build_object(place::text,2));
 select value into second_page from jsonb_array_elements(result->'places') where (value->>'id')::uuid=place;
 result:=public.list_employee_inventory_stock(org,jsonb_build_object(place::text,23));
 select value into last_page from jsonb_array_elements(result->'places') where (value->>'id')::uuid=place;
 if (result->>'placeTotal')::int is distinct from 14
   or (first_page->>'total')::int is distinct from 1103
   or jsonb_array_length(first_page->'rows') is distinct from 50
   or jsonb_array_length(second_page->'rows') is distinct from 50
   or jsonb_array_length(last_page->'rows') is distinct from 3
   or (last_page->>'page')::int is distinct from 23 then
   raise exception 'employee stock must filter before returning a complete server page and total beyond 10,000 rows'; end if;
 if (first_page#>>'{rows,0,item,name}') is distinct from 'Item 0003'
   or (second_page#>>'{rows,0,item,name}') is distinct from 'Item 0053'
   or exists(select 1 from jsonb_array_elements(first_page->'rows') a
     join jsonb_array_elements(second_page->'rows') b on a.value->>'id'=b.value->>'id') then
   raise exception 'employee stock pages must be deterministic and disjoint'; end if;
 if jsonb_array_length(result->'places') is distinct from 12
   or exists(select 1 from jsonb_array_elements(result->'places') location
     where location->>'name' in ('Location 10','Foreign Lager')) then
   raise exception 'employee pages expose an archived or foreign Lager'; end if;
 if exists(select 1 from jsonb_array_elements(first_page->'rows') row
   where array(select jsonb_object_keys(row) order by 1) <> array['id','item','quantity']
     or array(select jsonb_object_keys(row->'item') order by 1) <> array['id','name','unit']) then
   raise exception 'employee stock pages carry more than safe stock facts'; end if;
 second_places:=public.list_employee_inventory_stock(org,'{}',2);
 if (second_places->>'placePage')::int is distinct from 2
   or (second_places->>'placeTotal')::int is distinct from 14
   or jsonb_array_length(second_places->'places') is distinct from 2
   or (select sum(jsonb_array_length(value->'rows')) from jsonb_array_elements(result->'places')) > 600
   or jsonb_array_length(second_places#>'{places,0,rows}') is distinct from 50
   or exists(select 1 from jsonb_array_elements(result->'places') a
     join jsonb_array_elements(second_places->'places') b on a.value->>'id'=b.value->>'id') then
   raise exception 'employee responses must bound stock to twelve disjoint places while later Lager stay reachable'; end if;
 if (select prosecdef from pg_proc where oid='public.list_employee_inventory_stock(uuid,jsonb,integer)'::regprocedure) then
   raise exception 'the service-role stock read needs no definer privileges'; end if;
 result:=public.list_employee_inventory_stock('97000000-0000-4000-8000-000000000003',jsonb_build_object(place::text,2));
 if jsonb_array_length(result->'places') is distinct from 1 then
   raise exception 'a foreign place page parameter changed the organization scope'; end if;
 if has_function_privilege('anon','public.list_employee_inventory_stock(uuid,jsonb,integer)','execute')
   or has_function_privilege('authenticated','public.list_employee_inventory_stock(uuid,jsonb,integer)','execute')
   or not has_function_privilege('service_role','public.list_employee_inventory_stock(uuid,jsonb,integer)','execute') then
   raise exception 'employee stock paging is a service-only reader'; end if;
end $$;
reset role;

-- One case table also drives stock-facts.test.ts. Work ownership is job-first:
-- project overrides never cascade, but project-owned lines use the derived state.
do $$
declare
  cases constant jsonb := $inventory_demand_cases$[
    {"name":"legacy job","target":"job","jobState":null,"projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"active job","target":"job","jobState":"not_started","projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"cancelled job","target":"job","jobState":"cancelled","projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"demand":0,"shortfall":0,"stockStatus":"in_stock"},
    {"name":"completed job","target":"job","jobState":"execution_complete","projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"legacy project","target":"project","jobState":null,"projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"cancelled project override","target":"project","jobState":null,"projectState":"cancelled","childStates":["not_started"],"status":"planned","planned":5,"taken":1,"demand":0,"shortfall":0,"stockStatus":"in_stock"},
    {"name":"derived cancelled project","target":"project","jobState":null,"projectState":null,"childStates":["cancelled","cancelled"],"status":"planned","planned":5,"taken":1,"demand":0,"shortfall":0,"stockStatus":"in_stock"},
    {"name":"mixed project children","target":"project","jobState":null,"projectState":null,"childStates":["cancelled","not_started"],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"active project override wins","target":"project","jobState":null,"projectState":"not_started","childStates":["cancelled"],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"active child of cancelled project","target":"job","jobState":"not_started","projectState":"cancelled","childStates":[],"status":"planned","planned":5,"taken":1,"demand":4,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"cancelled material line","target":"job","jobState":"not_started","projectState":null,"childStates":[],"status":"cancelled","planned":5,"taken":1,"demand":0,"shortfall":0,"stockStatus":"in_stock"},
    {"name":"reservation on active work","target":"job","jobState":"not_started","projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"held":2,"plannedOpen":4,"demand":2,"shortfall":1,"stockStatus":"shortfall"},
    {"name":"fully reserved active work","target":"job","jobState":"not_started","projectState":null,"childStates":[],"status":"planned","planned":5,"taken":1,"onHand":4,"held":4,"plannedOpen":4,"demand":0,"shortfall":0,"stockStatus":"in_stock"},
    {"name":"retained reservation on derived cancelled project","target":"project","jobState":null,"projectState":null,"childStates":["not_started"],"status":"planned","planned":5,"taken":0,"onHand":5,"held":5,"otherPlanned":5,"demand":5,"shortfall":5,"stockStatus":"shortfall"},
    {"name":"taken beyond plan","target":"job","jobState":"not_started","projectState":null,"childStates":[],"status":"planned","planned":1,"taken":5,"demand":0,"shortfall":0,"stockStatus":"in_stock"}
  ]$inventory_demand_cases$::jsonb;
  c jsonb;
  org uuid;
  project uuid;
  job uuid;
  item uuid;
  location uuid;
  result jsonb;
  child_state text;
  actor constant uuid := '97000000-0000-4000-8000-000000000001';
begin
  for c in select value from jsonb_array_elements(cases) loop
    org := gen_random_uuid(); project := gen_random_uuid(); job := null;
    item := gen_random_uuid(); location := gen_random_uuid();
    insert into public.organizations(id,name,admin_id,unique_code)
    values(org,'Haustechnik Sonnenberg GmbH ' || (c->>'name'),actor,org::text);
    insert into public.projects(id,organization_id,name,execution_state_override,created_by)
    values(project,org,'Heizungstausch',(c->>'projectState')::public.work_execution_state,actor);
    if c->>'target' = 'job' then
      job := gen_random_uuid();
      insert into public.jobs(id,organization_id,project_id,title,execution_state,created_by)
      values(job,org,project,'Heizung montieren',(c->>'jobState')::public.work_execution_state,actor);
    end if;
    for child_state in select jsonb_array_elements_text(c->'childStates') loop
      insert into public.jobs(organization_id,project_id,title,execution_state,created_by)
      values(org,project,'Heizung prüfen',child_state::public.work_execution_state,actor);
    end loop;
    insert into public.inventory_items(id,organization_id,name,item_type,unit)
    values(item,org,'Pressfitting 15 mm','material','piece');
    insert into public.inventory_locations(id,organization_id,name,location_type)
    values(location,org,'Hauptlager','storage');
    insert into public.inventory_stock_levels(organization_id,item_id,location_id,quantity_on_hand)
    values(org,item,location,coalesce((c->>'onHand')::numeric,3));
    insert into public.job_material_lines(organization_id,job_id,project_id,item_id,planned_quantity,taken_quantity,status)
    values(org,job,project,item,(c->>'planned')::numeric,(c->>'taken')::numeric,c->>'status');

    if c ? 'held' then
      perform public.set_job_material_reservation(org,actor,
        (select id from public.job_material_lines where organization_id = org and item_id = item),item,location,(c->>'held')::numeric);
      if c ? 'otherPlanned' then
      insert into public.jobs(organization_id,title,execution_state,created_by)
      values(org,'Anderen Heizkörper montieren','not_started',actor) returning id into job;
      insert into public.job_material_lines(organization_id,job_id,item_id,planned_quantity)
      values(org,job,item,(c->>'otherPlanned')::numeric);
      select id into job from public.jobs where organization_id = org and project_id = project;
      perform public.transition_work_execution_p1_15(org,actor,'job',job,
        (select execution_version from public.jobs where id = job),'cancelled','Kunde hat abgesagt');
      end if;
    end if;
    if coalesce((select unreserved_quantity from public.read_inventory_open_material_demand(org,array[item])),0)
        is distinct from (c->>'demand')::numeric
      or exists(select 1 from public.read_inventory_open_material_demand(
        '97000000-0000-4000-8000-000000000003',array[item]))
      or exists(select 1 from public.read_inventory_open_material_demand(org,'{}'::uuid[])) then
      raise exception 'the catalog demand reader must match lifecycle demand and keep the tenant and item boundaries: %',c->>'name';
    end if;
    result := public.list_inventory_page(org,'{}');
    if (result#>>'{summary,plannedQuantity}')::numeric is distinct from coalesce((c->>'plannedOpen')::numeric,(c->>'demand')::numeric)
      or (result#>>'{summary,shortfallItems}')::integer is distinct from (case when (c->>'shortfall')::numeric > 0 then 1 else 0 end) then
      raise exception 'only non-cancelled work contributes open planned demand and shortfall: %',c->>'name';
    end if;
    result := public.list_inventory_page(org,'{"tab":"planned"}');
    if (result->>'total')::integer is distinct from (case when coalesce((c->>'plannedOpen')::numeric,(c->>'demand')::numeric) > 0 then 1 else 0 end) then
      raise exception 'the planned tab must agree with the work lifecycle: %',c->>'name';
    end if;
    result := public.list_inventory_page(org,jsonb_build_object('stock',c->>'stockStatus'));
    if result->'ids' is distinct from jsonb_build_array(item) then
      raise exception 'the stock status filter must agree with the work lifecycle: %',c->>'name';
    end if;
    if c->>'name' = 'legacy project' then
      -- Flush metadata first, so only the execution event can supply the signal.
      set constraints all immediate;
      set constraints all deferred;
      update public.inventory_page_signals set updated_at = '2000-01-01' where organization_id = org;
      perform public.transition_work_execution_p1_15(org,actor,'project',project,
        (select execution_version from public.projects where id = project),'in_progress','Büro beginnt das Projekt');
      set constraints work_execution_inventory_signal immediate;
      set constraints work_execution_inventory_signal deferred;
      if (select updated_at from public.inventory_page_signals where organization_id = org) is distinct from now() then
        raise exception 'every explicit project override set signals inventory without a child-state premise';
      end if;
      update public.inventory_page_signals set updated_at = '2000-01-01' where organization_id = org;
      perform public.clear_project_execution_override(org,actor,project,
        (select execution_version from public.projects where id = project),'Projekt folgt seinen Aufträgen');
      set constraints work_execution_inventory_signal immediate;
      set constraints work_execution_inventory_signal deferred;
      if (select updated_at from public.inventory_page_signals where organization_id = org) is distinct from now() then
        raise exception 'every explicit project override clear signals inventory without a child-state premise';
      end if;
    end if;
    if c->>'name' = 'active job' then
      perform public.set_job_material_reservation(org,actor,
        (select id from public.job_material_lines where organization_id = org and item_id = item),item,location,2);
      perform public.transition_work_execution_p1_15(org,actor,'job',job,
        (select execution_version from public.jobs where id = job),'cancelled','Kunde hat abgesagt');
      result := public.list_inventory_page(org,'{}');
      if (result#>>'{summary,plannedQuantity}')::numeric is distinct from 0
        or exists(select 1 from public.inventory_reservations where organization_id = org and quantity > 0) then
        raise exception 'lifecycle cancellation removes open demand and releases reservations together';
      end if;
      perform public.transition_work_execution_p1_15(org,actor,'job',job,
        (select execution_version from public.jobs where id = job),'not_started','Kunde hat erneut beauftragt');
      result := public.list_inventory_page(org,'{}');
      if (result#>>'{summary,plannedQuantity}')::numeric is distinct from 4 then
        raise exception 'reopening a job restores its remaining open planned demand';
      end if;
    end if;
  end loop;
  if has_function_privilege('anon','public.read_inventory_open_material_demand(uuid,uuid[])','execute')
    or has_function_privilege('authenticated','public.read_inventory_open_material_demand(uuid,uuid[])','execute')
    or not has_function_privilege('service_role','public.read_inventory_open_material_demand(uuid,uuid[])','execute') then
    raise exception 'the shared open demand reader is callable only by the server';
  end if;
end $$;

-- The demand passes only lines with something left (werk-flow/werkflow-planning#1355). It must answer as the
-- function before it, whose body stands in below: one line per combination of its target, the state of its
-- job and project, its own status, its quantities and its reservations. In the first company every line has
-- its own item, so a difference names its combination; in the second fifty items share the same lines.
create temp table demand_company on commit drop as select o as company, gen_random_uuid() as id from generate_series(1,2) o;
create temp table demand_line on commit drop as
select row_number() over (partition by company order by target, job_state, project_state, child_states::text, owner, status, planned, taken, held)::int as n,
  gen_random_uuid() as id, gen_random_uuid() as item_id, gen_random_uuid() as job_id, gen_random_uuid() as project_id, combination.*,
  -- No path moves work to another company, but a function that forgets the company would obey its state.
  case when owner = 'foreign' then (select id from demand_company other where other.company <> combination.company) else organization_id end as work_organization_id
from (
  select distinct company.company, company.id as organization_id, target, job_state, project_state, child_states, owner, status, planned, taken, held
  from demand_company company,
    (select 'job' as target, job_state, project_state, null::text[] as child_states, 'own' as owner
      from unnest(array[null]::text[]||enum_range(null::public.work_execution_state)::text[]) job_state,
        unnest(array['no project',null,'not_started','cancelled']) project_state
     union all select 'project', null, project_state, null, 'own' from unnest(enum_range(null::public.work_execution_state)::text[]) project_state
     union all select 'project', null, null, children, 'own' from (values (null::text[]),(array['cancelled','cancelled']),(array['cancelled','not_started'])) derived(children)
     union all select 'project', null, 'not_started', array['cancelled'], 'own'
     union all values ('job','cancelled','no project',null::text[],'foreign'), ('project',null,'cancelled',null,'foreign')) work,
    unnest(array['planned','partially_taken','taken','returned','cancelled']) status,
    (values (5,0),(5,3),(5,5),(5,8),(0,0)) quantities(planned,taken),
    lateral unnest(array[0,1,greatest(planned-taken,0),greatest(planned-taken,0)+2]) held
) combination;
update demand_line line set item_id = other.item_id from demand_line other
where line.company = 2 and other.company = 2 and other.n = 1 + line.n % 50;
set local session_replication_role = replica;
insert into public.organizations(id,name,admin_id,unique_code)
select id,'Offenes Material '||company,'97000000-0000-4000-8000-000000000001',id::text from demand_company;
insert into public.projects(id,organization_id,name,execution_state_override,created_by)
select project_id,work_organization_id,'Projekt '||n,project_state::public.work_execution_state,'97000000-0000-4000-8000-000000000001'
from demand_line where project_state is distinct from 'no project';
insert into public.jobs(id,organization_id,project_id,title,execution_state,created_by)
select job_id,work_organization_id,case when project_state is distinct from 'no project' then project_id end,'Auftrag '||n,
  job_state::public.work_execution_state,'97000000-0000-4000-8000-000000000001'::uuid from demand_line where target = 'job'
union all select gen_random_uuid(),organization_id,project_id,'Teil '||n,child_state::public.work_execution_state,'97000000-0000-4000-8000-000000000001'::uuid
from demand_line, unnest(child_states) child_state;
insert into public.inventory_items(id,organization_id,name,item_type,unit)
select item_id,organization_id,'Artikel '||lpad(min(n)::text,5,'0'),'material','piece' from demand_line group by item_id,organization_id;
insert into public.inventory_locations(id,organization_id,name,location_type)
select md5(company.id::text||place)::uuid,company.id,'Lager '||place,'storage' from demand_company company, generate_series(1,2) place;
insert into public.inventory_stock_levels(organization_id,item_id,location_id,quantity_on_hand)
select organization_id,id,md5(organization_id::text||1)::uuid,3 from public.inventory_items where organization_id in (select id from demand_company);
insert into public.job_material_lines(id,organization_id,job_id,project_id,item_id,planned_quantity,taken_quantity,status)
select id,organization_id,case when target='job' then job_id end,case when target='project' then project_id end,item_id,planned,taken,status from demand_line;
-- A reservation above one stands in two Lager.
insert into public.inventory_reservations(organization_id,job_material_line_id,item_id,location_id,quantity)
select organization_id,id,item_id,md5(organization_id::text||place)::uuid,case when place=2 then 1 when held>1 then held-1 else held end
from demand_line, generate_series(1,2) place where held>0 and (place=1 or held>1);
set local session_replication_role = origin;
analyze public.job_material_lines;
analyze public.jobs;
analyze public.projects;
analyze public.inventory_items;
analyze public.inventory_stock_levels;
analyze public.inventory_reservations;

create function pg_temp.demand_answers() returns table(company integer, question text, answer jsonb) language sql as $$
  select company.company, 'items '||coalesce(list.name,'all'),
    (select jsonb_object_agg(demand.item_id, jsonb_build_array(demand.quantity, demand.unreserved_quantity))
      from public.read_inventory_open_material_demand(company.id, list.ids) demand)
  from demand_company company, lateral (values (null::text,null::uuid[]),('none','{}'),
    ('some',array(select item_id from demand_line where n%7=0)),
    ('foreign',array(select item_id from demand_line line where line.company<>company.company))) list(name,ids)
  union all
  -- The plan decides the order of supportIds, which is a set.
  select company.company, 'page '||query, page - 'supportIds'
    || jsonb_build_object('supportIds',(select jsonb_agg(value order by value) from jsonb_array_elements(page->'supportIds')))
  from demand_company company, unnest(array['{}','{"tab":"planned"}','{"stock":"shortfall"}','{"stock":"in_stock"}']) query,
    lateral (select public.list_inventory_page(company.id,query::jsonb) as page) read
$$;
create temp table demand_now on commit drop as select * from pg_temp.demand_answers();
savepoint demand_before;
create or replace function public.read_inventory_open_material_demand(p_organization_id uuid, p_item_ids uuid[] default null)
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
do $$ declare
  wrong text;
  zero_rows bigint;
begin
  create temp table demand_then on commit drop as select * from pg_temp.demand_answers();
  -- The one allowed difference: the function before answered 0 where an item now has no row.
  select count(*) into zero_rows from demand_then, jsonb_each(answer) item where question like 'items%' and (item.value->>0)::numeric = 0;
  update demand_then set answer = (select jsonb_object_agg(key,value) from jsonb_each(answer) where (value->>0)::numeric > 0) where question like 'items%';
  select string_agg(format('%s in company %s', question, company), ', ') into wrong
  from demand_now n full join demand_then t using (company, question) where n.answer is distinct from t.answer;
  if wrong is not null then
    raise exception 'the open material differs from the function before it: %; lines: %', wrong, (
      select string_agg(concat_ws(' ', target, coalesce(job_state,'-'), coalesce(project_state,'-'), child_states::text, owner, status, planned, taken, held), '; ')
      from (select line.* from demand_line line, demand_now n, demand_then t where line.company=1 and n.company=1 and t.company=1
        and n.question='items all' and t.question='items all' and n.answer->line.item_id::text is distinct from t.answer->line.item_id::text order by line.n limit 5) line);
  end if;
  -- The comparison holds something of each kind.
  select string_agg(kind, ', ') into wrong from unnest(array['job','project']) kind
  where not exists(select 1 from demand_line line, demand_now n where line.company=1 and line.target=kind and n.company=1 and n.question='items all' and n.answer ? line.item_id::text);
  if wrong is not null or zero_rows = 0 then
    raise exception 'the comparison holds no open line of a % or no item with nothing left (%)', wrong, zero_rows;
  end if;
end $$;
rollback to savepoint demand_before;

rollback;
