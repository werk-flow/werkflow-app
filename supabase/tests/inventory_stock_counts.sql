-- A count of one stock place books its reviewed differences
-- (migration 20270810100000_count_a_stock_place_and_book_its_differences.sql):
-- the first count of a place is its opening stock, a booking writes all
-- corrections or none, a quantity on hand changed since the review refuses
-- the booking and names its article, an entry since the review refuses it, a
-- second confirm books once, one count is open per location, an uncounted line
-- books nothing, an employee reads no count and books none, and a foreign
-- location, article or count is refused.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('99300000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'stock-count-admin@example.test', '', now(), '{}', '{}', now(), now()),
('99300000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'stock-count-employee@example.test', '', now(), '{}', '{}', now(), now()),
('99300000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'stock-count-foreign@example.test', '', now(), '{}', '{}', now(), now()),
('99300000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'stock-count-buero@example.test', '', now(), '{}', '{}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('99300000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg', '99300000-0000-4000-8000-000000000001', 'STKCNTA'),
('99300000-0000-4000-8000-000000000011', 'Fremdbetrieb', '99300000-0000-4000-8000-000000000003', 'STKCNTB');
insert into public.organization_members (organization_id, user_id, role) values
('99300000-0000-4000-8000-000000000010', '99300000-0000-4000-8000-000000000002', 'employee'),
('99300000-0000-4000-8000-000000000010', '99300000-0000-4000-8000-000000000004', 'buero');

insert into public.inventory_locations (id, organization_id, name, location_type, created_by) values
('99300000-0000-4000-8000-000000000020', '99300000-0000-4000-8000-000000000010', 'Transporter 1', 'vehicle',
 '99300000-0000-4000-8000-000000000001'),
('99300000-0000-4000-8000-000000000021', '99300000-0000-4000-8000-000000000011', 'Fremdlager', 'storage',
 '99300000-0000-4000-8000-000000000003');
insert into public.inventory_items (id, organization_id, name, item_type, unit, created_by) values
('99300000-0000-4000-8000-000000000031', '99300000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm', 'material',
 'meter', '99300000-0000-4000-8000-000000000001'),
('99300000-0000-4000-8000-000000000032', '99300000-0000-4000-8000-000000000010', 'Kugelhahn 3/4"', 'material',
 'piece', '99300000-0000-4000-8000-000000000001'),
('99300000-0000-4000-8000-000000000033', '99300000-0000-4000-8000-000000000010', 'Pressfitting 15 mm', 'material',
 'piece', '99300000-0000-4000-8000-000000000001'),
('99300000-0000-4000-8000-000000000034', '99300000-0000-4000-8000-000000000010', 'Thermostatkopf', 'material',
 'piece', '99300000-0000-4000-8000-000000000001'),
('99300000-0000-4000-8000-000000000039', '99300000-0000-4000-8000-000000000011', 'Fremdartikel', 'material',
 'piece', '99300000-0000-4000-8000-000000000003');

-- Raises unless p_sql fails with p_expected; names the broken invariant.
create function pg_temp.expect_refusal(p_sql text, p_expected text, p_invariant text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm = p_expected then return; end if;
    raise exception '%: expected %, got %', p_invariant, p_expected, sqlerrm;
  end;
  raise exception '%: expected %, nothing was refused', p_invariant, p_expected;
end;
$$;

create function pg_temp.stock(p_item uuid)
returns numeric
language sql
as $$
  select coalesce((select quantity_on_hand from public.inventory_stock_levels
    where item_id = p_item and location_id = '99300000-0000-4000-8000-000000000020'), 0)
$$;

create function pg_temp.corrections(p_count uuid)
returns integer
language sql
as $$
  select count(*)::integer from public.inventory_movements where stock_count_id = p_count
$$;

do $$
declare
  v_org constant uuid := '99300000-0000-4000-8000-000000000010';
  v_admin constant uuid := '99300000-0000-4000-8000-000000000001';
  v_buero constant uuid := '99300000-0000-4000-8000-000000000004';
  v_van constant uuid := '99300000-0000-4000-8000-000000000020';
  v_pipe constant uuid := '99300000-0000-4000-8000-000000000031';
  v_valve constant uuid := '99300000-0000-4000-8000-000000000032';
  v_fitting constant uuid := '99300000-0000-4000-8000-000000000033';
  v_first uuid;
  v_count uuid;
  v_revision integer;
  v_answer jsonb;
  v_movement record;
  v_detail text;
begin
  -- One open count per location: starting again opens the same count.
  v_first := public.start_inventory_stock_count(v_org, v_admin, v_van);
  if public.start_inventory_stock_count(v_org, v_buero, v_van) is distinct from v_first then
    raise exception 'one open count per location: a second start must open the open count';
  end if;
  perform pg_temp.expect_refusal(format(
    'insert into public.inventory_stock_counts (organization_id, location_id) values (%L, %L)', v_org, v_van),
    'duplicate key value violates unique constraint "inventory_stock_counts_one_open_per_location"',
    'one open count per location: a second open count must be refused');

  -- The opening count: the van holds nothing; the pipe is counted, the valve
  -- is added and left uncounted.
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_first, v_pipe, 12.5);
  perform public.save_inventory_stock_count_line(v_org, v_buero, v_first, v_valve, null);
  perform pg_temp.expect_refusal(format(
    'select public.save_inventory_stock_count_line(%L, %L, %L, %L, -1)', v_org, v_admin, v_first, v_pipe),
    'invalid_input', 'never below zero: a negative counted quantity must be refused');
  if public.read_inventory_stock_count(v_org, v_first)->'lines' @> '[{"itemId": "99300000-0000-4000-8000-000000000033"}]' then
    raise exception 'a count lists only articles with stock there or with a line';
  end if;
  v_revision := public.review_inventory_stock_count(v_org, v_admin, v_first);
  v_answer := public.book_inventory_stock_count(v_org, v_admin, v_first, v_revision);
  if v_answer->>'status' is distinct from 'booked' or (v_answer->>'corrections')::integer is distinct from 1 then
    raise exception 'the opening count must book one correction, got %', v_answer;
  end if;
  select * into v_movement from public.inventory_movements where stock_count_id = v_first;
  if v_movement.movement_type is distinct from 'correction' or v_movement.quantity_before is distinct from 0
    or v_movement.quantity_after is distinct from 12.5 or v_movement.quantity_delta is distinct from 12.5 or v_movement.actor_id is distinct from v_admin then
    raise exception 'the opening count must book 0 -> 12.5 as a correction by the booker';
  end if;
  if pg_temp.stock(v_pipe) is distinct from 12.5 then
    raise exception 'the opening count must set the stock to the counted quantity';
  end if;
  if exists (select 1 from public.inventory_stock_levels where item_id = v_valve) then
    raise exception 'an uncounted line books nothing, not even an empty stock row';
  end if;

  -- A second confirm books once; a booked count is read-only.
  v_answer := public.book_inventory_stock_count(v_org, v_admin, v_first, v_revision);
  if not (v_answer->>'alreadyBooked')::boolean or pg_temp.corrections(v_first) is distinct from 1 or pg_temp.stock(v_pipe) is distinct from 12.5 then
    raise exception 'a second confirm must answer the booking and book nothing, got %', v_answer;
  end if;
  perform pg_temp.expect_refusal(format(
    'select public.save_inventory_stock_count_line(%L, %L, %L, %L, 1)', v_org, v_admin, v_first, v_pipe),
    'count_booked', 'a booked count is read-only');
  perform pg_temp.expect_refusal(format(
    'select public.discard_inventory_stock_count(%L, %L, %L)', v_org, v_admin, v_first),
    'count_booked', 'a booked count cannot be discarded');

  -- A quantity on hand changed since the review refuses the booking and names
  -- its article; nothing is written until the count is reviewed again.
  perform public.record_inventory_movement(v_org, v_admin, v_fitting, v_van, 'stock_in', 5);
  v_count := public.start_inventory_stock_count(v_org, v_admin, v_van);
  if v_count is not distinct from v_first then
    raise exception 'a booked count must not stay the open count of its location';
  end if;
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_pipe, 10);
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_fitting, 5);
  v_revision := public.review_inventory_stock_count(v_org, v_admin, v_count);
  perform public.record_inventory_movement(v_org, v_admin, v_pipe, v_van, 'stock_out', -0.5);
  v_detail := null;
  begin
    perform public.book_inventory_stock_count(v_org, v_admin, v_count, v_revision);
  exception when others then
    if sqlerrm is distinct from 'count_changed' then raise; end if;
    get stacked diagnostics v_detail = pg_exception_detail;
  end;
  if v_detail::jsonb is distinct from jsonb_build_array(v_pipe) then
    raise exception 'a changed quantity on hand must refuse the booking and name its article, got %', v_detail;
  end if;
  if pg_temp.corrections(v_count) is distinct from 0 or pg_temp.stock(v_pipe) is distinct from 12 then
    raise exception 'a refused booking must write nothing';
  end if;

  -- An entry since the review refuses the booking too.
  v_revision := public.review_inventory_stock_count(v_org, v_admin, v_count);
  perform public.save_inventory_stock_count_line(v_org, v_buero, v_count, v_pipe, 11);
  v_answer := public.book_inventory_stock_count(v_org, v_admin, v_count, v_revision);
  if v_answer->>'status' is distinct from 'changed' or pg_temp.corrections(v_count) is distinct from 0 then
    raise exception 'an entry since the review must refuse the booking, got %', v_answer;
  end if;

  -- An article added from a stale screen keeps another manager's entry.
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_pipe, null, true);
  if (select counted_quantity from public.inventory_stock_count_lines
      where stock_count_id = v_count and item_id = v_pipe) is distinct from 11 then
    raise exception 'adding an article the count holds must keep its counted quantity';
  end if;

  -- An article counted in an open count keeps its unit until the count closes.
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, '99300000-0000-4000-8000-000000000034', 2);
  perform pg_temp.expect_refusal(format(
    'update public.inventory_items set unit = %L where id = %L', 'set', '99300000-0000-4000-8000-000000000034'),
    'unit_in_use', 'an article without stock that an open count counts must keep its unit');
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, '99300000-0000-4000-8000-000000000034', null);
  -- A quantity entered in the unit a stale screen still shows is refused.
  perform pg_temp.expect_refusal(format(
    'select public.save_inventory_stock_count_line(%L, %L, %L, %L, 2, false, %L)',
    v_org, v_admin, v_count, '99300000-0000-4000-8000-000000000034', 'meter'),
    'unit_changed', 'a quantity in another unit than the article''s must be refused');
  -- An article whose unit is outside the list keeps it too while it is counted.
  set local session_replication_role = replica;
  insert into public.inventory_items (id, organization_id, name, item_type, unit, created_by) values
  ('99300000-0000-4000-8000-000000000035', v_org, 'Dichtband', 'consumable', 'Stk.', v_admin);
  set local session_replication_role = origin;
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, '99300000-0000-4000-8000-000000000035', 3);
  perform pg_temp.expect_refusal(format(
    'update public.inventory_items set unit = %L where id = %L', 'piece', '99300000-0000-4000-8000-000000000035'),
    'unit_in_use', 'an article with „Einheit prüfen“ that an open count counts must keep its unit');
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, '99300000-0000-4000-8000-000000000035', null);

  -- All or none: an article archived since the review fails the booking, and
  -- nothing is written.
  v_revision := public.review_inventory_stock_count(v_org, v_admin, v_count);
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_fitting, 4);
  v_revision := public.review_inventory_stock_count(v_org, v_admin, v_count);
  update public.inventory_items set is_active = false where id = v_fitting;
  perform pg_temp.expect_refusal(format(
    'select public.book_inventory_stock_count(%L, %L, %L, %s)', v_org, v_admin, v_count, v_revision),
    'item_not_found', 'a booking with an unavailable article must fail');
  if pg_temp.corrections(v_count) is distinct from 0 or pg_temp.stock(v_pipe) is distinct from 12 or pg_temp.stock(v_fitting) is distinct from 5 then
    raise exception 'a failed booking must write no correction at all';
  end if;
  -- An archived article can still leave the count as „nicht gezählt“.
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_fitting, null);
  perform pg_temp.expect_refusal(format(
    'select public.save_inventory_stock_count_line(%L, %L, %L, %L, 1)', v_org, v_admin, v_count, v_fitting),
    'item_not_found', 'an archived article takes no counted quantity');
  update public.inventory_items set is_active = true where id = v_fitting;

  -- The reviewed differences book; a matching line books nothing.
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_fitting, 5);
  v_revision := public.review_inventory_stock_count(v_org, v_admin, v_count);
  v_answer := public.book_inventory_stock_count(v_org, v_buero, v_count, v_revision);
  if v_answer->>'status' is distinct from 'booked' or pg_temp.corrections(v_count) is distinct from 1
    or pg_temp.stock(v_pipe) is distinct from 11 or pg_temp.stock(v_fitting) is distinct from 5 then
    raise exception 'only the difference 12 -> 11 must book, got %', v_answer;
  end if;

  -- Discarding an open count leaves nothing behind.
  v_count := public.start_inventory_stock_count(v_org, v_admin, v_van);
  perform public.save_inventory_stock_count_line(v_org, v_admin, v_count, v_pipe, 3);
  perform public.discard_inventory_stock_count(v_org, v_admin, v_count);
  if exists (select 1 from public.inventory_stock_counts where id = v_count)
    or exists (select 1 from public.inventory_stock_count_lines where stock_count_id = v_count)
    or pg_temp.stock(v_pipe) is distinct from 11 then
    raise exception 'discarding an open count must leave nothing behind';
  end if;
end;
$$;

-- An employee books nothing, and a foreign location, article or count is refused.
do $$
declare
  v_org constant uuid := '99300000-0000-4000-8000-000000000010';
  v_foreign_org constant uuid := '99300000-0000-4000-8000-000000000011';
  v_employee constant uuid := '99300000-0000-4000-8000-000000000002';
  v_foreign_admin constant uuid := '99300000-0000-4000-8000-000000000003';
  v_admin constant uuid := '99300000-0000-4000-8000-000000000001';
  v_van constant uuid := '99300000-0000-4000-8000-000000000020';
  v_count uuid;
  v_foreign_count uuid;
begin
  v_count := public.start_inventory_stock_count(v_org, v_admin, v_van);
  perform pg_temp.expect_refusal(format('select public.start_inventory_stock_count(%L, %L, %L)', v_org, v_employee, v_van),
    'not_authorized', 'an employee starts no count');
  perform pg_temp.expect_refusal(format('select public.save_inventory_stock_count_line(%L, %L, %L, %L, 1)',
    v_org, v_employee, v_count, '99300000-0000-4000-8000-000000000031'),
    'not_authorized', 'an employee counts nothing');
  perform pg_temp.expect_refusal(format('select public.review_inventory_stock_count(%L, %L, %L)', v_org, v_employee, v_count),
    'not_authorized', 'an employee reviews no count');
  perform pg_temp.expect_refusal(format('select public.book_inventory_stock_count(%L, %L, %L, 0)', v_org, v_employee, v_count),
    'not_authorized', 'an employee books no count');
  perform pg_temp.expect_refusal(format('select public.discard_inventory_stock_count(%L, %L, %L)', v_org, v_employee, v_count),
    'not_authorized', 'an employee discards no count');

  perform pg_temp.expect_refusal(format('select public.start_inventory_stock_count(%L, %L, %L)', v_org, v_foreign_admin, v_van),
    'not_authorized', 'a foreign admin starts no count in the organization');
  perform pg_temp.expect_refusal(format('select public.start_inventory_stock_count(%L, %L, %L)',
    v_foreign_org, v_foreign_admin, v_van), 'location_not_found', 'a foreign location is refused');
  perform pg_temp.expect_refusal(format('select public.save_inventory_stock_count_line(%L, %L, %L, %L, 1)',
    v_org, v_admin, v_count, '99300000-0000-4000-8000-000000000039'), 'item_not_found', 'a foreign article is refused');
  v_foreign_count := public.start_inventory_stock_count(v_foreign_org, v_foreign_admin, '99300000-0000-4000-8000-000000000021');
  perform pg_temp.expect_refusal(format('select public.review_inventory_stock_count(%L, %L, %L)', v_org, v_admin, v_foreign_count),
    'count_not_found', 'a foreign count is refused');
  perform pg_temp.expect_refusal(format('select public.book_inventory_stock_count(%L, %L, %L, 0)', v_org, v_admin, v_foreign_count),
    'count_not_found', 'a foreign count is not booked');
  if public.read_inventory_stock_count(v_org, v_foreign_count) is not null then
    raise exception 'the reader must not answer a foreign count';
  end if;

  -- The keys keep every reference inside the organization, for every writer.
  perform pg_temp.expect_refusal(format(
    'insert into public.inventory_stock_count_lines (organization_id, stock_count_id, item_id) values (%L, %L, %L)',
    v_org, v_count, '99300000-0000-4000-8000-000000000039'),
    'insert or update on table "inventory_stock_count_lines" violates foreign key constraint "inventory_stock_count_lines_item_fkey"',
    'a count line must not name another organization''s article');
  -- A count holds its Lager against a delete, but not against its organization's deletion.
  perform pg_temp.expect_refusal(format(
    'delete from public.inventory_locations where id = %L', '99300000-0000-4000-8000-000000000021'),
    'update or delete on table "inventory_locations" violates foreign key constraint "inventory_stock_counts_location_fkey" on table "inventory_stock_counts"',
    'a Lager with a count must not be deleted on its own');
  delete from public.organizations where id = v_foreign_org;
  if exists (select 1 from public.inventory_stock_counts where id = v_foreign_count) then
    raise exception 'an organization with an open count must be deletable';
  end if;
  if has_table_privilege('service_role', 'public.inventory_stock_count_lines', 'insert')
    or has_table_privilege('service_role', 'public.inventory_stock_counts', 'update') then
    raise exception 'only the count functions write a count: service_role reads it';
  end if;
end;
$$;

-- Through the Data API an employee reads no count, a manager reads the counts
-- of the own organization, and no client reads a count line.
select set_config('request.jwt.claims', '{"sub":"99300000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.inventory_stock_counts) then
    raise exception 'an employee must read no count';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claims', '{"sub":"99300000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if not exists (select 1 from public.inventory_stock_counts)
    or exists (select 1 from public.inventory_stock_counts where organization_id is distinct from '99300000-0000-4000-8000-000000000010') then
    raise exception 'a manager must read the own organization''s counts only';
  end if;
  begin
    perform 1 from public.inventory_stock_count_lines;
    raise exception 'no client may read a count line';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

rollback;
