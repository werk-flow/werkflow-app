begin;

-- Reservations of planned job material (werk-flow/werkflow-planning#648): a
-- Lager never holds more reservations than stock, a take consumes its line's
-- reservation and shortens others, an office write below the reservations is
-- refused, cancelling or removing work releases them, and every change is
-- append-only history that no client role reads.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('c1800000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'reservation-admin@example.test', '', now(), '{}', '{}', now(), now()),
  ('c1800000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'reservation-employee@example.test', '', now(), '{}', '{}', now(), now()),
  ('c1800000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'reservation-foreign@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
values ('c1800000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
  'c1800000-0000-4000-8000-000000000001', 'RESERVE18'),
  ('c1800000-0000-4000-8000-000000000011', 'Großhandel Nordrohr Fremd',
  'c1800000-0000-4000-8000-000000000003', 'RESFOREIGN');
insert into public.organization_members (organization_id, user_id, role)
values ('c1800000-0000-4000-8000-000000000010', 'c1800000-0000-4000-8000-000000000002', 'employee');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('c1800000-0000-4000-8000-000000000020', 'c1800000-0000-4000-8000-000000000010',
  'Pressfitting 15 mm', 'material', 'piece'),
  ('c1800000-0000-4000-8000-000000000021', 'c1800000-0000-4000-8000-000000000010',
  'Kupferrohr 15 mm', 'material', 'meter');
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('c1800000-0000-4000-8000-000000000030', 'c1800000-0000-4000-8000-000000000010', 'Hauptlager', 'storage'),
  ('c1800000-0000-4000-8000-000000000031', 'c1800000-0000-4000-8000-000000000010', 'Fahrzeug 1', 'vehicle');
insert into public.projects (id, organization_id, name, created_by)
values ('c1800000-0000-4000-8000-000000000040', 'c1800000-0000-4000-8000-000000000010',
  'Neubau Lindenweg', 'c1800000-0000-4000-8000-000000000001'),
  ('c1800000-0000-4000-8000-000000000041', 'c1800000-0000-4000-8000-000000000010',
  'Sanierung Mühlenstraße', 'c1800000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, title, created_by, project_id)
values ('c1800000-0000-4000-8000-000000000050', 'c1800000-0000-4000-8000-000000000010', 'Bad Erdgeschoss',
  'c1800000-0000-4000-8000-000000000001', 'c1800000-0000-4000-8000-000000000040'),
  ('c1800000-0000-4000-8000-000000000051', 'c1800000-0000-4000-8000-000000000010', 'Heizung Keller',
  'c1800000-0000-4000-8000-000000000001', null),
  ('c1800000-0000-4000-8000-000000000052', 'c1800000-0000-4000-8000-000000000010', 'Notdienst Rohrbruch',
  'c1800000-0000-4000-8000-000000000001', null),
  ('c1800000-0000-4000-8000-000000000053', 'c1800000-0000-4000-8000-000000000010', 'Angebot Gäste-WC',
  'c1800000-0000-4000-8000-000000000001', null);
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
values ('c1800000-0000-4000-8000-000000000010', 'c1800000-0000-4000-8000-000000000052',
  'c1800000-0000-4000-8000-000000000002', 'c1800000-0000-4000-8000-000000000001');
-- Lines: A and B compete for fittings, C is the worker's job, D a job that will be deleted.
insert into public.job_material_lines (id, organization_id, job_id, project_id, item_id, planned_quantity)
values ('c1800000-0000-4000-8000-0000000000a1', 'c1800000-0000-4000-8000-000000000010',
  'c1800000-0000-4000-8000-000000000050', 'c1800000-0000-4000-8000-000000000040', 'c1800000-0000-4000-8000-000000000020', 8),
  ('c1800000-0000-4000-8000-0000000000b1', 'c1800000-0000-4000-8000-000000000010',
  'c1800000-0000-4000-8000-000000000051', null, 'c1800000-0000-4000-8000-000000000020', 6),
  ('c1800000-0000-4000-8000-0000000000c1', 'c1800000-0000-4000-8000-000000000010',
  'c1800000-0000-4000-8000-000000000052', null, 'c1800000-0000-4000-8000-000000000020', 3),
  ('c1800000-0000-4000-8000-0000000000d1', 'c1800000-0000-4000-8000-000000000010',
  'c1800000-0000-4000-8000-000000000053', null, 'c1800000-0000-4000-8000-000000000021', 5);

-- This assertion goes red on main before the migration exists.
do $$ begin
  if to_regprocedure('public.set_job_material_reservation(uuid,uuid,uuid,uuid,uuid,numeric)') is null then
    raise exception 'planned job material must be reservable through one database function';
  end if;
end $$;

create function pg_temp.refusal(command text) returns text language plpgsql as $$
begin execute command; return 'booked'; exception when others then return sqlerrm; end $$;
create function pg_temp.reserved(line uuid, place uuid) returns numeric language sql as $$
  select coalesce((select quantity from public.inventory_reservations
    where job_material_line_id = line and location_id = place), 0) $$;


-- Competing reservations never exceed stock; the second sees what is left.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  employee constant uuid := 'c1800000-0000-4000-8000-000000000002';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  line_a constant uuid := 'c1800000-0000-4000-8000-0000000000a1';
  line_b constant uuid := 'c1800000-0000-4000-8000-0000000000b1';
  detail text;
begin
  perform public.record_inventory_movement(org, admin, fitting, lager, 'initial_count', 6);
  if public.set_job_material_reservation(org, admin, line_a, fitting, lager, 6) is distinct from 6 then
    raise exception 'a reservation within stock and plan must be held';
  end if;
  begin
    perform public.set_job_material_reservation(org, admin, line_b, fitting, lager, 6);
    raise exception 'a second reservation of the same 6 pieces must be refused';
  exception when others then
    get stacked diagnostics detail = pg_exception_detail;
    if sqlerrm is distinct from 'reservation_exceeds_stock' or detail::numeric is distinct from 0 then
      raise exception 'the second reservation must name the shortfall: % %', sqlerrm, detail;
    end if;
  end;
  perform public.set_job_material_reservation(org, admin, line_a, fitting, lager, 4);
  begin
    perform public.set_job_material_reservation(org, admin, line_b, fitting, lager, 3);
    raise exception 'a reservation above what is left must be refused';
  exception when others then
    get stacked diagnostics detail = pg_exception_detail;
    if sqlerrm is distinct from 'reservation_exceeds_stock' or detail::numeric is distinct from 2 then
      raise exception 'the reservation must name the 2 pieces still free: % %', sqlerrm, detail;
    end if;
  end;
  perform public.set_job_material_reservation(org, admin, line_b, fitting, lager, 2);
  if (select sum(quantity) from public.inventory_reservations where location_id = lager) is distinct from 6 then
    raise exception 'the reservations of a Lager must add up to at most its stock';
  end if;
  -- Line B plans 6 and holds 2 at the Hauptlager: 5 more at the van fit the plan alone, but only 4 remain.
  perform public.record_inventory_movement(org, admin, fitting, 'c1800000-0000-4000-8000-000000000031', 'stock_in', 5);
  begin
    perform public.set_job_material_reservation(org, admin, line_b, fitting, 'c1800000-0000-4000-8000-000000000031', 5);
    raise exception 'a line must not hold more than its open planned quantity across Lager';
  exception when others then
    get stacked diagnostics detail = pg_exception_detail;
    if sqlerrm is distinct from 'reservation_exceeds_plan' or detail::numeric is distinct from 4 then
      raise exception 'the plan cap must count the line''s holds elsewhere: % %', sqlerrm, detail;
    end if;
  end;
  if pg_temp.refusal(format('select public.set_job_material_reservation(%L, %L, %L, %L, %L, 1)',
      org, employee, line_b, fitting, lager)) is distinct from 'not_authorized' then
    raise exception 'an employee must not reserve stock';
  end if;
  if pg_temp.refusal(format('select public.set_job_material_reservation(%L, %L, %L, %L, %L, 1)',
      'c1800000-0000-4000-8000-000000000011', 'c1800000-0000-4000-8000-000000000003', line_b, fitting, lager))
      not in ('line_not_found', 'not_authorized') then
    raise exception 'a foreign organization must not reach a line';
  end if;
  if pg_temp.refusal(format('select public.set_job_material_reservation(%L, %L, %L, %L, %L, 1)',
      org, admin, line_b, 'c1800000-0000-4000-8000-000000000021', lager))
      is distinct from 'material_line_item_changed' then
    raise exception 'a reservation for an article the line no longer holds must be refused';
  end if;
  -- The same quantity again writes no event.
  perform public.set_job_material_reservation(org, admin, line_b, fitting, lager, 2);
  if (select count(*) from public.inventory_reservation_events where job_material_line_id = line_b) is distinct from 1
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_a
      and kind = 'released' and quantity_delta = -2 and quantity_after = 4 and actor_id = admin) then
    raise exception 'every reservation change must be one attributable event';
  end if;
end $$;

-- The office's own writes never leave less stock than reserved.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  van constant uuid := 'c1800000-0000-4000-8000-000000000031';
  count_id uuid;
  detail text;
begin
  begin
    perform public.record_inventory_movement(org, admin, fitting, lager, 'stock_out', -1);
    raise exception 'a removal below the reservations must be refused';
  exception when others then
    get stacked diagnostics detail = pg_exception_detail;
    if sqlerrm is distinct from 'stock_reserved' or (detail::jsonb ->> 'itemId')::uuid is distinct from fitting
      or (detail::jsonb ->> 'reserved')::numeric is distinct from 6 then
      raise exception 'the removal must name the reserved stock: % %', sqlerrm, detail;
    end if;
  end;
  if pg_temp.refusal(format('select public.record_inventory_movement(%L, %L, %L, %L, %L, -1)',
      org, admin, fitting, lager, 'correction')) is distinct from 'stock_reserved' then
    raise exception 'a correction below the reservations must be refused';
  end if;
  if pg_temp.refusal(format('select public.transfer_inventory_stock(%L, %L, %L, %L, %L, 1, null, %L)',
      org, admin, fitting, lager, van, gen_random_uuid())) is distinct from 'stock_reserved' then
    raise exception 'a transfer out of reserved stock must be refused';
  end if;
  count_id := public.start_inventory_stock_count(org, admin, lager);
  perform public.save_inventory_stock_count_line(org, admin, count_id, fitting, 5);
  if pg_temp.refusal(format('select public.book_inventory_stock_count(%L, %L, %L, %s)', org, admin, count_id,
      public.review_inventory_stock_count(org, admin, count_id))) is distinct from 'stock_reserved' then
    raise exception 'a count booking below the reservations must be refused';
  end if;
  perform public.discard_inventory_stock_count(org, admin, count_id);
  -- More stock is never refused: an addition, as the CSV import books it, passes.
  perform public.record_inventory_movement(org, admin, fitting, lager, 'stock_in', 4);
  perform public.record_inventory_movement(org, admin, fitting, lager, 'stock_out', -4);
  if (select quantity_on_hand from public.inventory_stock_levels where item_id = fitting and location_id = lager) is distinct from 6 then
    raise exception 'stock above the reservations must stay free to book';
  end if;
end $$;

-- A take consumes its line's reservation first; a take for another job shortens the newest reservation.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  employee constant uuid := 'c1800000-0000-4000-8000-000000000002';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  line_a constant uuid := 'c1800000-0000-4000-8000-0000000000a1';
  line_b constant uuid := 'c1800000-0000-4000-8000-0000000000b1';
  line_c constant uuid := 'c1800000-0000-4000-8000-0000000000c1';
  take_id uuid;
begin
  -- 6 on hand; A holds 4, B holds 2. A takes 3: A keeps 1, nothing else changes.
  select movement_id into take_id from public.record_inventory_movement(org, admin, fitting, lager, 'job_take', -3,
    'c1800000-0000-4000-8000-000000000050', 'c1800000-0000-4000-8000-000000000040', line_a);
  if pg_temp.reserved(line_a, lager) is distinct from 1 or pg_temp.reserved(line_b, lager) is distinct from 2
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_a
      and kind = 'consumed' and quantity_delta = -3 and movement_id = take_id) then
    raise exception 'a take must consume its own line''s reservation first';
  end if;
  -- 3 on hand, 3 reserved. The worker takes 2 for job C: never refused, B (newest) loses 2.
  select movement_id into take_id from public.record_inventory_movement(org, employee, fitting, lager, 'job_take', -2,
    'c1800000-0000-4000-8000-000000000052', null, line_c);
  if pg_temp.reserved(line_b, lager) is distinct from 0 or pg_temp.reserved(line_a, lager) is distinct from 1
    or (select quantity_on_hand from public.inventory_stock_levels where item_id = fitting and location_id = lager) is distinct from 1
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_b
      and kind = 'shortened' and quantity_delta = -2 and quantity_after = 0 and movement_id = take_id
      and actor_id = employee) then
    raise exception 'a take for another job must shorten the newest reservation, never be refused';
  end if;
  if array(select public.list_shortened_material_lines(org, array[line_a, line_b, line_c]))
      is distinct from array[line_b] then
    raise exception 'only the line whose latest change was a take for other work reads as shortened';
  end if;
  -- An unplanned take shortens too.
  perform public.take_unplanned_inventory_material(org, employee, 'c1800000-0000-4000-8000-000000000052', null,
    fitting, lager, 1, null, null);
  if pg_temp.reserved(line_a, lager) is distinct from 0
    or (select sum(quantity) from public.inventory_reservations where item_id = fitting) is not null then
    raise exception 'an unplanned take must shorten the reservations it leaves without stock';
  end if;
end $$;

-- A reserved line keeps its article and plans at least what it holds; moving its job keeps it.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  pipe constant uuid := 'c1800000-0000-4000-8000-000000000021';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  line_a constant uuid := 'c1800000-0000-4000-8000-0000000000a1';
begin
  perform public.record_inventory_movement(org, admin, fitting, lager, 'stock_in', 10);
  perform public.set_job_material_reservation(org, admin, line_a, fitting, lager, 5);
  if pg_temp.refusal(format('update public.job_material_lines set planned_quantity = 7 where id = %L', line_a))
      is distinct from 'material_line_reserved' then
    raise exception 'a line must not plan less than its reservations and its take';
  end if;
  if pg_temp.refusal(format('update public.job_material_lines set item_id = %L where id = %L', pipe, line_a))
      is distinct from 'material_line_reserved' then
    raise exception 'a reserved line must keep its article';
  end if;
  update public.jobs set project_id = 'c1800000-0000-4000-8000-000000000041'
  where id = 'c1800000-0000-4000-8000-000000000050';
  update public.job_material_lines set project_id = 'c1800000-0000-4000-8000-000000000041' where id = line_a;
  if pg_temp.reserved(line_a, lager) is distinct from 5 then
    raise exception 'a job moved to another project must carry its reservations';
  end if;
end $$;

-- Cancelling a job releases its reservations, attributed to the person who cancelled.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  line_a constant uuid := 'c1800000-0000-4000-8000-0000000000a1';
  line_b constant uuid := 'c1800000-0000-4000-8000-0000000000b1';
  job_b constant uuid := 'c1800000-0000-4000-8000-000000000051';
begin
  perform public.set_job_material_reservation(org, admin, line_b, fitting, lager, 4);
  perform public.transition_work_execution_p1_15(org, admin, 'job', job_b,
    (select execution_version from public.jobs where id = job_b), 'cancelled', 'Kunde hat abgesagt');
  if pg_temp.reserved(line_b, lager) is distinct from 0 or pg_temp.reserved(line_a, lager) is distinct from 5
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_b
      and kind = 'work_cancelled' and quantity_delta = -4 and actor_id = admin) then
    raise exception 'a cancelled job must release only its own reservations, attributed';
  end if;
  if pg_temp.refusal(format('select public.set_job_material_reservation(%L, %L, %L, %L, %L, 1)',
      org, admin, line_b, fitting, lager)) is distinct from 'work_cancelled' then
    raise exception 'a cancelled job must not reserve again';
  end if;
end $$;

-- Removing a line releases first; deleting a job releases its lines' reservations; the history stays.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  employee constant uuid := 'c1800000-0000-4000-8000-000000000002';
  pipe constant uuid := 'c1800000-0000-4000-8000-000000000021';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  line_a constant uuid := 'c1800000-0000-4000-8000-0000000000a1';
  line_d constant uuid := 'c1800000-0000-4000-8000-0000000000d1';
  line_c constant uuid := 'c1800000-0000-4000-8000-0000000000c1';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  van constant uuid := 'c1800000-0000-4000-8000-000000000031';
  take_id uuid;
  removal text;
begin
  if pg_temp.refusal(format('select public.remove_job_material_line(%L, %L, %L)', org, employee, line_a))
      is distinct from 'not_authorized' then
    raise exception 'an employee must not remove a planned line';
  end if;
  -- Called before the check: a scalar subquery in the same condition would run first.
  removal := public.remove_job_material_line(org, admin, line_a);
  if removal is distinct from 'cancelled'
    or (select status from public.job_material_lines where id = line_a) is distinct from 'cancelled'
    or pg_temp.reserved(line_a, lager) is distinct from 0
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_a
      and kind = 'line_removed' and quantity_delta = -5 and actor_id = admin) then
    raise exception 'removing a reserved line must release it and keep the line for its history';
  end if;
  if pg_temp.refusal(format('select public.record_inventory_movement(%L, %L, %L, %L, %L, -1, %L, %L, %L)',
      org, admin, 'c1800000-0000-4000-8000-000000000020', lager, 'job_take',
      'c1800000-0000-4000-8000-000000000050', 'c1800000-0000-4000-8000-000000000041', line_a))
      is distinct from 'material_line_cancelled' then
    raise exception 'a take on a removed line must be refused';
  end if;
  -- What a removed line still holds can come back; the line stays removed.
  perform public.record_inventory_movement(org, admin, 'c1800000-0000-4000-8000-000000000020', lager, 'job_return', 1,
    'c1800000-0000-4000-8000-000000000050', 'c1800000-0000-4000-8000-000000000041', line_a);
  if (select status from public.job_material_lines where id = line_a) is distinct from 'cancelled'
    or pg_temp.refusal(format('select public.record_inventory_movement(%L, %L, %L, %L, %L, -1, %L, %L, %L)',
      org, admin, 'c1800000-0000-4000-8000-000000000020', lager, 'job_take',
      'c1800000-0000-4000-8000-000000000050', 'c1800000-0000-4000-8000-000000000041', line_a))
      is distinct from 'material_line_cancelled' then
    raise exception 'a return must leave a removed line removed, and it must take nothing more';
  end if;
  perform public.record_inventory_movement(org, admin, pipe, lager, 'initial_count', 20);
  perform public.set_job_material_reservation(org, admin, line_d, pipe, lager, 5);
  if pg_temp.refusal('update public.inventory_reservation_events set quantity_after = 0 where organization_id = ''c1800000-0000-4000-8000-000000000010''')
      is distinct from 'inventory_ledger_append_only'
    or pg_temp.refusal('delete from public.inventory_reservation_events where organization_id = ''c1800000-0000-4000-8000-000000000010''') is distinct from 'inventory_ledger_append_only' then
    raise exception 'the reservation history must be append-only';
  end if;
  delete from public.jobs where id = 'c1800000-0000-4000-8000-000000000053';
  if exists (select 1 from public.inventory_reservations where job_material_line_id = line_d)
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_d
      and kind = 'reserved')
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_d
      and kind = 'line_removed' and quantity_delta = -5 and actor_id is null) then
    raise exception 'deleting a job must release its reservations and keep their history';
  end if;
  perform public.record_inventory_movement(org, admin, pipe, lager, 'stock_out', -20);
  -- A take elsewhere that leaves the line nothing open releases its hold here, linked to the take,
  -- and that release is no acknowledgement of a shortening.
  perform public.set_job_material_reservation(org, admin, line_c, fitting, lager, 1);
  perform public.record_inventory_movement(org, admin, fitting, van, 'stock_in', 1);
  select movement_id into take_id from public.record_inventory_movement(org, admin, fitting, van, 'job_take', -1,
    'c1800000-0000-4000-8000-000000000052', null, line_c);
  if pg_temp.reserved(line_c, lager) is distinct from 0
    or not exists (select 1 from public.inventory_reservation_events where job_material_line_id = line_c
      and kind = 'released' and location_id = lager and movement_id = take_id) then
    raise exception 'a take must release what its line no longer needs elsewhere, linked to the take';
  end if;
end $$;

-- The previous release cancels a line with a take directly: that releases its hold.
-- An archived article's hold can still be lowered and released, never raised.
do $$
declare
  org constant uuid := 'c1800000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1800000-0000-4000-8000-000000000001';
  fitting constant uuid := 'c1800000-0000-4000-8000-000000000020';
  lager constant uuid := 'c1800000-0000-4000-8000-000000000030';
  line_e constant uuid := 'c1800000-0000-4000-8000-0000000000e1';
begin
  insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity)
  values (line_e, org, 'c1800000-0000-4000-8000-000000000052', fitting, 4);
  perform public.record_inventory_movement(org, admin, fitting, lager, 'job_take', -1,
    'c1800000-0000-4000-8000-000000000052', null, line_e);
  perform public.set_job_material_reservation(org, admin, line_e, fitting, lager, 2);
  update public.inventory_items set is_active = false where id = fitting;
  if public.set_job_material_reservation(org, admin, line_e, fitting, lager, 1) is distinct from 1
    or pg_temp.refusal(format('select public.set_job_material_reservation(%L, %L, %L, %L, %L, 2)',
      org, admin, line_e, fitting, lager)) is distinct from 'item_not_found' then
    raise exception 'an archived article must lower its hold but never raise it';
  end if;
  if pg_temp.refusal(format('update public.job_material_lines set status = %L, planned_quantity = 1 where id = %L',
      'cancelled', line_e)) is distinct from 'material_line_reserved'
    or pg_temp.refusal(format('update public.job_material_lines set status = %L, item_id = %L where id = %L',
      'cancelled', 'c1800000-0000-4000-8000-000000000021', line_e)) is distinct from 'material_line_reserved' then
    raise exception 'a cancelling update must not carry a lower plan or another article past the hold';
  end if;
end $$;

-- The previous release's own write: a status-only cancellation as the service role.
set local role service_role;
update public.job_material_lines set status = 'cancelled' where id = 'c1800000-0000-4000-8000-0000000000e1';
reset role;
do $$ begin
  if pg_temp.reserved('c1800000-0000-4000-8000-0000000000e1', 'c1800000-0000-4000-8000-000000000030') is distinct from 0
    or not exists (select 1 from public.inventory_reservation_events
      where job_material_line_id = 'c1800000-0000-4000-8000-0000000000e1'
        and kind = 'line_removed' and quantity_delta = -1 and actor_id is null) then
    raise exception 'cancelling a reserved line directly must release its hold in the same statement';
  end if;
end $$;

-- No client role reads or writes a reservation.
set local role authenticated;
do $$ begin
  perform 1 from public.inventory_reservations;
  raise exception 'authenticated must not read reservations';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.inventory_reservation_events;
  raise exception 'authenticated must not read reservation history';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
