begin;

-- An unplanned take on a line id the phone made (werk-flow/werkflow-planning#717).
-- The phone books material offline and names the new line of an unplanned
-- take itself, so its later use and return can name that line. The take
-- creates the line under that id; a resend books once; the same operation id
-- with another take is refused with attempt_changed and books nothing. An id
-- that names any existing line, of the same job, another job or another
-- organization, refuses the take and books nothing. Another organization's
-- job, an unassigned employee and a removed member are refused. Without a
-- line id the line gets a server-made id, and a call without an operation id
-- books every time, as before.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('71600000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'device-line-admin@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Admin","last_name":"Feldkamp"}'::jsonb, now(), now()),
('71600000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'device-line-worker@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Monteur","last_name":"Feldkamp"}'::jsonb, now(), now()),
('71600000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'device-line-foreign@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Fremd","last_name":"Ostrohr"}'::jsonb, now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('71600000-0000-4000-8000-000000000010', 'Haustechnik Feldkamp GmbH',
 '71600000-0000-4000-8000-000000000001', 'DEVLINE1'),
('71600000-0000-4000-8000-000000000011', 'Fremdfirma Ostrohr',
 '71600000-0000-4000-8000-000000000003', 'DEVLINE2');

insert into public.organization_members (organization_id, user_id, role) values
('71600000-0000-4000-8000-000000000010', '71600000-0000-4000-8000-000000000002', 'employee');

insert into public.inventory_items (id, organization_id, name, item_type, unit) values
('71600000-0000-4000-8000-000000000020', '71600000-0000-4000-8000-000000000010',
 'Pressfitting 15 mm', 'material', 'meter'),
('71600000-0000-4000-8000-000000000021', '71600000-0000-4000-8000-000000000011',
 'Pressfitting 22 mm', 'material', 'meter');

insert into public.inventory_locations (id, organization_id, name, location_type) values
('71600000-0000-4000-8000-000000000030', '71600000-0000-4000-8000-000000000010', 'Fahrzeug 1', 'storage'),
('71600000-0000-4000-8000-000000000031', '71600000-0000-4000-8000-000000000011', 'Lager Ostrohr', 'storage');

insert into public.jobs (id, organization_id, title, created_by) values
('71600000-0000-4000-8000-000000000050', '71600000-0000-4000-8000-000000000010',
 'Heizkörper tauschen', '71600000-0000-4000-8000-000000000001'),
('71600000-0000-4000-8000-000000000051', '71600000-0000-4000-8000-000000000010',
 'Wartung Therme', '71600000-0000-4000-8000-000000000001'),
('71600000-0000-4000-8000-000000000052', '71600000-0000-4000-8000-000000000011',
 'Fremder Auftrag', '71600000-0000-4000-8000-000000000003');

-- The worker is assigned to the first job only.
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('71600000-0000-4000-8000-000000000010', '71600000-0000-4000-8000-000000000050',
 '71600000-0000-4000-8000-000000000002', '71600000-0000-4000-8000-000000000001');

-- A line of the foreign organization, under an id a device might send.
insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity) values
('71600000-0000-4000-8000-000000000062', '71600000-0000-4000-8000-000000000011',
 '71600000-0000-4000-8000-000000000052', '71600000-0000-4000-8000-000000000021', 1);

-- The public function runs as its caller and is the server's only: the step
-- behind it holds the definer rights and is no client's either.
do $$
declare
  v_signature text;
begin
  foreach v_signature in array array[
    'public.take_unplanned_inventory_material(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid, uuid)',
    'app_private.book_unplanned_inventory_take(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid, uuid)'
  ] loop
    if has_function_privilege('anon', v_signature, 'EXECUTE')
      or has_function_privilege('authenticated', v_signature, 'EXECUTE')
      or not has_function_privilege('service_role', v_signature, 'EXECUTE')
    then
      raise exception '% must be executable by service_role only', v_signature;
    end if;
  end loop;
  if (select prosecdef from pg_proc where oid = 'public.take_unplanned_inventory_material'::regproc) then
    raise exception 'the public unplanned take must run as its caller, so its claim runs before the definer step';
  end if;
end $$;

set local role service_role;

do $$
declare
  v_org constant uuid := '71600000-0000-4000-8000-000000000010';
  v_foreign_org constant uuid := '71600000-0000-4000-8000-000000000011';
  v_admin constant uuid := '71600000-0000-4000-8000-000000000001';
  v_worker constant uuid := '71600000-0000-4000-8000-000000000002';
  v_foreign_admin constant uuid := '71600000-0000-4000-8000-000000000003';
  v_fitting constant uuid := '71600000-0000-4000-8000-000000000020';
  v_van constant uuid := '71600000-0000-4000-8000-000000000030';
  v_job constant uuid := '71600000-0000-4000-8000-000000000050';
  v_unassigned_job constant uuid := '71600000-0000-4000-8000-000000000051';
  v_foreign_job constant uuid := '71600000-0000-4000-8000-000000000052';
  v_device_line constant uuid := '71600000-0000-4000-8000-000000000060';
  v_other_device_line constant uuid := '71600000-0000-4000-8000-000000000061';
  v_foreign_line constant uuid := '71600000-0000-4000-8000-000000000062';
  v_take_key constant uuid := '71600000-0000-4000-8000-0000000000a1';
  v_use_key constant uuid := '71600000-0000-4000-8000-0000000000a2';
  v_return_key constant uuid := '71600000-0000-4000-8000-0000000000a3';
  v_reused_line_key constant uuid := '71600000-0000-4000-8000-0000000000a4';
  v_server_line_key constant uuid := '71600000-0000-4000-8000-0000000000a5';
  v_after numeric;
  v_repeat numeric;
  v_used numeric;
  v_line public.job_material_lines%rowtype;
  v_stock numeric;
  v_count integer;
  v_refusal text;
  v_expected text;
begin
  perform public.record_inventory_movement(v_org, v_admin, v_fitting, v_van, 'initial_count', 10);

  -- 1. The take creates the line under the device's id and books on it; its
  --    resend answers the first take and books nothing.
  v_after := public.take_unplanned_inventory_material(
    v_org, v_worker, v_job, null, v_fitting, v_van, 4, 'Für Auftrag entnommen', null, v_take_key, v_device_line
  );
  v_repeat := public.take_unplanned_inventory_material(
    v_org, v_worker, v_job, null, v_fitting, v_van, 4, 'Für Auftrag entnommen', null, v_take_key, v_device_line
  );
  select * into v_line from public.job_material_lines where id = v_device_line;
  select quantity_on_hand into v_stock from public.inventory_stock_levels
  where organization_id = v_org and item_id = v_fitting and location_id = v_van;
  if v_after is distinct from 6 or v_repeat is distinct from 6 or v_stock is distinct from 6
    or v_line.organization_id is distinct from v_org or v_line.job_id is distinct from v_job
    or not v_line.is_unplanned or v_line.taken_quantity is distinct from 4
    or (select count(*) from public.inventory_movements
        where organization_id = v_org and job_material_line_id = v_device_line) is distinct from 1
  then
    raise exception 'an unplanned take on a device line id must create that line and book once, got stock %, answers % and %',
      v_stock, v_after, v_repeat;
  end if;

  -- 1b. The office edits the line's notes; the take's resend still answers the
  --     first take: the claim compared the sent note, the line's are the office's.
  update public.job_material_lines set notes = 'Vom Büro ergänzt' where id = v_device_line;
  v_repeat := public.take_unplanned_inventory_material(
    v_org, v_worker, v_job, null, v_fitting, v_van, 4, 'Für Auftrag entnommen', null, v_take_key, v_device_line
  );
  if v_repeat is distinct from 6
    or (select count(*) from public.inventory_movements
        where organization_id = v_org and job_material_line_id = v_device_line) is distinct from 1
  then
    raise exception 'a resend after the office edited the line''s notes must answer the first take, got %', v_repeat;
  end if;

  -- 2. A use and a return name the device's line, each once on a resend.
  v_used := public.record_job_material_use(v_org, v_worker, v_device_line, 2, null, null, v_use_key);
  v_used := public.record_job_material_use(v_org, v_worker, v_device_line, 2, null, null, v_use_key);
  perform public.record_inventory_movement(
    v_org, v_worker, v_fitting, v_van, 'job_return', 1, v_job, null, v_device_line, null, null, v_return_key);
  perform public.record_inventory_movement(
    v_org, v_worker, v_fitting, v_van, 'job_return', 1, v_job, null, v_device_line, null, null, v_return_key);
  select * into v_line from public.job_material_lines where id = v_device_line;
  select quantity_on_hand into v_stock from public.inventory_stock_levels
  where organization_id = v_org and item_id = v_fitting and location_id = v_van;
  if v_used is distinct from 2 or v_line.used_quantity is distinct from 2
    or v_line.returned_quantity is distinct from 1 or v_stock is distinct from 7
  then
    raise exception 'a use and a return on the device line must each book once, got used %, returned %, stock %',
      v_line.used_quantity, v_line.returned_quantity, v_stock;
  end if;

  -- 3. Refusals book nothing: another take under the first take's id, a line
  --    id that names an existing line of this job, another job or another
  --    organization, another organization's job, an unassigned employee, and
  --    a use beyond what was taken.
  for v_refusal, v_expected in
    select refusal, expected from (values
      ('another quantity under the take''s id', 'attempt_changed'),
      ('another line under the take''s id', 'attempt_changed'),
      ('the device line again on its job', 'material_idempotency_conflict'),
      ('the device line on another job', 'material_idempotency_conflict'),
      ('another organization''s line id', 'material_idempotency_conflict'),
      ('another organization''s job', 'job_not_found'),
      ('a foreign member for this organization', 'not_authorized'),
      ('an unassigned employee', 'not_authorized'),
      ('a use beyond the take', 'use_exceeds_taken')
    ) as attempt(refusal, expected)
  loop
    begin
      case v_refusal
        when 'another quantity under the take''s id' then
          perform public.take_unplanned_inventory_material(
            v_org, v_worker, v_job, null, v_fitting, v_van, 3, 'Für Auftrag entnommen', null, v_take_key, v_device_line);
        when 'another line under the take''s id' then
          perform public.take_unplanned_inventory_material(
            v_org, v_worker, v_job, null, v_fitting, v_van, 4, 'Für Auftrag entnommen', null, v_take_key, v_other_device_line);
        when 'the device line again on its job' then
          perform public.take_unplanned_inventory_material(
            v_org, v_worker, v_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_device_line);
        when 'the device line on another job' then
          perform public.take_unplanned_inventory_material(
            v_org, v_admin, v_unassigned_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_device_line);
        when 'another organization''s line id' then
          perform public.take_unplanned_inventory_material(
            v_org, v_worker, v_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_foreign_line);
        when 'another organization''s job' then
          perform public.take_unplanned_inventory_material(
            v_org, v_admin, v_foreign_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_other_device_line);
        when 'a foreign member for this organization' then
          perform public.take_unplanned_inventory_material(
            v_org, v_foreign_admin, v_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_other_device_line);
        when 'an unassigned employee' then
          perform public.take_unplanned_inventory_material(
            v_org, v_worker, v_unassigned_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_other_device_line);
        when 'a use beyond the take' then
          perform public.record_job_material_use(v_org, v_worker, v_device_line, 2, null, null, v_reused_line_key);
      end case;
      raise exception 'no refusal';
    exception when others then
      if sqlerrm is distinct from v_expected then
        raise exception '% must be refused with %, got %', v_refusal, v_expected, sqlerrm;
      end if;
    end;
  end loop;

  select * into v_line from public.job_material_lines where id = v_device_line;
  select quantity_on_hand into v_stock from public.inventory_stock_levels
  where organization_id = v_org and item_id = v_fitting and location_id = v_van;
  if v_stock is distinct from 7 or v_line.taken_quantity is distinct from 4
    or v_line.used_quantity is distinct from 2 or v_line.returned_quantity is distinct from 1
    or v_line.job_id is distinct from v_job
    or exists (select 1 from public.job_material_lines where id = v_other_device_line)
    or (select organization_id from public.job_material_lines where id = v_foreign_line) is distinct from v_foreign_org
    or (select count(*) from public.inventory_movements where organization_id = v_org) is distinct from 3
    or (select count(*) from public.job_material_use_events where organization_id = v_org) is distinct from 1
  then
    raise exception 'a refused take or use must leave stock, lines, movements and events unchanged';
  end if;

  -- 4. Refusals hold no claim: the id a refused take named books later.
  v_after := public.take_unplanned_inventory_material(
    v_org, v_worker, v_job, null, v_fitting, v_van, 1, null, null, v_reused_line_key, v_other_device_line
  );
  if v_after is distinct from 6 or not exists (
    select 1 from public.job_material_lines
    where id = v_other_device_line and job_id = v_job and taken_quantity = 1
  ) then
    raise exception 'a refused take must leave its operation id free, got stock %', v_after;
  end if;

  -- 5. Without a line id the line gets a server-made id, as the web's take expects.
  v_after := public.take_unplanned_inventory_material(
    v_org, v_worker, v_job, null, v_fitting, v_van, 1, null, null, v_server_line_key
  );
  if v_after is distinct from 5 or not exists (
    select 1 from public.inventory_movements movement
    join public.job_material_lines line on line.id = movement.job_material_line_id
    where movement.operation_id = v_server_line_key and line.is_unplanned
      and line.id not in (v_device_line, v_other_device_line)
  ) then
    raise exception 'an unplanned take without a line id must create a line with a server-made id';
  end if;

  -- 6. A call without an operation id books every time, as before, and stores no id.
  perform public.take_unplanned_inventory_material(v_org, v_worker, v_job, null, v_fitting, v_van, 1, null, null);
  perform public.take_unplanned_inventory_material(v_org, v_worker, v_job, null, v_fitting, v_van, 1, null, null);
  select quantity_on_hand into v_stock from public.inventory_stock_levels
  where organization_id = v_org and item_id = v_fitting and location_id = v_van;
  select count(*) into v_count from public.inventory_movements
  where organization_id = v_org and movement_type = 'job_take' and operation_id is null;
  if v_stock is distinct from 3 or v_count is distinct from 2 then
    raise exception 'a take without an operation id must book every call with no stored id, got stock %, % takes', v_stock, v_count;
  end if;
end $$;

-- 7. A removed member's resend is refused: replay rechecks access.
reset role;
delete from public.organization_members
where organization_id = '71600000-0000-4000-8000-000000000010'
  and user_id = '71600000-0000-4000-8000-000000000002';
set local role service_role;
do $$
begin
  perform public.take_unplanned_inventory_material(
    '71600000-0000-4000-8000-000000000010', '71600000-0000-4000-8000-000000000002',
    '71600000-0000-4000-8000-000000000050', null, '71600000-0000-4000-8000-000000000020',
    '71600000-0000-4000-8000-000000000030', 4, 'Für Auftrag entnommen', null,
    '71600000-0000-4000-8000-0000000000a1', '71600000-0000-4000-8000-000000000060'
  );
  raise exception 'no refusal';
exception when others then
  if sqlerrm is distinct from 'not_authorized' then
    raise exception 'a removed member''s resend must be refused with not_authorized, got %', sqlerrm;
  end if;
end $$;

rollback;
