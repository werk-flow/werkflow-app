-- The billing review lists a released Nachtrag's change beside its order
-- (migration 20271020200000_bill_a_released_nachtrag_per_billing_step.sql).
-- A change's priced lines are sources of their own kind at their frozen
-- prices, billable once, with what steps handed on; a change released after a
-- step is all remaining; a change not yet released, disputed, declined or
-- withdrawn lists nothing and takes no new position, while a correction still
-- hands back what a step holds of it; material planned from a change is part
-- of its price; no signed-in role runs the new functions.
-- One rolled-back transaction.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.email, '', now(), '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Muster'),
  now(), now()
from (values
  ('39900000-0000-4000-8000-000000000001'::uuid, 'billchange-admin@example.test', 'Erika'),
  ('39900000-0000-4000-8000-000000000002'::uuid, 'billchange-buero@example.test', 'Max'),
  ('39900000-0000-4000-8000-000000000003'::uuid, 'billchange-monteur@example.test', 'Lena'),
  ('39900000-0000-4000-8000-000000000006'::uuid, 'billchange-foreign@example.test', 'Otto')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
('39900000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '39900000-0000-4000-8000-000000000001', 'BILLNACH'),
('39900000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '39900000-0000-4000-8000-000000000006', 'BILLNACF');
insert into public.organization_members (organization_id, user_id, role) values
('39900000-0000-4000-8000-000000000010', '39900000-0000-4000-8000-000000000002', 'buero'),
('39900000-0000-4000-8000-000000000010', '39900000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('39900000-0000-4000-8000-000000000020', '39900000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 40 a radiator in pieces, 41 a pipe in meters.
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
('39900000-0000-4000-8000-000000000040', '39900000-0000-4000-8000-000000000010', 'Heizkörper 600 x 1000',
 'material', 'piece', 'HK-610', true),
('39900000-0000-4000-8000-000000000041', '39900000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm',
 'material', 'meter', 'KR-15', true);
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39900000-0000-4000-8000-000000000050', '39900000-0000-4000-8000-000000000010', 'Heizung Hofweg 1',
 'BILLCHANGE-1', '39900000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39900000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('39900000-0000-4000-8000-000000000010', '39900000-0000-4000-8000-000000000050',
 '39900000-0000-4000-8000-000000000003', '39900000-0000-4000-8000-000000000001');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal and sqlstate is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role, authenticated;

create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role, authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from ids where name = p_name;
$$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

-- A priced Position: quantity, unit, net price, VAT rate and article.
create function pg_temp.priced(p_name text, p_quantity text, p_unit text, p_cents integer, p_amount integer,
  p_rate integer, p_item uuid) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('kind', 'free', 'name', p_name, 'description', '',
    'quantity', p_quantity, 'unit', p_unit, 'unitLabel', case p_unit when 'meter' then 'm' else 'Stk.' end,
    'unitPriceCents', p_cents, 'priceQuantity', 1, 'taxRateBasisPoints', p_rate, 'amountCents', p_amount,
    'source', case when p_item is not null then jsonb_build_object('kind', 'article', 'id', p_item) end,
    'purchaseCost', case when p_item is not null then jsonb_build_object('amountCents', 1000, 'priceQuantity', 1) end,
    'positionType', jsonb_build_object('kind', 'normal')));
$$;
grant execute on function pg_temp.priced(text, text, text, integer, integer, integer, uuid) to service_role;

-- Saves p_content with the server's p_totals, sends revision 1 and records its Annahme, as Büro.
create function pg_temp.send_and_accept(p_offer uuid, p_content jsonb, p_totals jsonb)
returns void language plpgsql as $$
declare
  v_document uuid := gen_random_uuid();
begin
  perform public.save_offer_content('39900000-0000-4000-8000-000000000002',
    '39900000-0000-4000-8000-000000000010', p_offer, 1, gen_random_uuid(), p_content,
    p_totals || '{"positionTypes": true}');
  perform public.send_offer('39900000-0000-4000-8000-000000000002', '39900000-0000-4000-8000-000000000010',
    p_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39900000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot ' || p_offer || '.pdf',
    2048, repeat('b', 64));
  perform public.accept_offer('39900000-0000-4000-8000-000000000002', '39900000-0000-4000-8000-000000000010',
    p_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'unterschrift',
    '', '{}', p_totals);
end;
$$;
grant execute on function pg_temp.send_and_accept(uuid, jsonb, jsonb) to service_role;

-- An office step on the Nachtrag at its current version, by Büro.
create function pg_temp.decide(p_step text, p_reason text default null, p_amount bigint default null)
returns jsonb language sql as $$
  select public.decide_order_extra('39900000-0000-4000-8000-000000000010', '39900000-0000-4000-8000-000000000002',
    pg_temp.id('extra'), (select version from public.order_extras where id = pg_temp.id('extra')),
    gen_random_uuid(), p_step, p_reason, p_amount);
$$;
grant execute on function pg_temp.decide(text, text, bigint) to service_role;

create function pg_temp.review(p_organization uuid default '39900000-0000-4000-8000-000000000010')
returns jsonb language sql as $$
  select public.get_billing_review(p_organization, 'job', '39900000-0000-4000-8000-000000000050');
$$;
grant execute on function pg_temp.review(uuid) to service_role;

-- A billing step of the job as Büro, while it holds p_expected steps.
create function pg_temp.save(p_positions jsonb, p_expected integer, p_corrects uuid default null,
  p_actor uuid default '39900000-0000-4000-8000-000000000002',
  p_organization uuid default '39900000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.save_billing_step(p_actor, p_organization, 'job', '39900000-0000-4000-8000-000000000050',
    p_expected, gen_random_uuid(), p_corrects, p_positions);
$$;
grant execute on function pg_temp.save(jsonb, integer, uuid, uuid, uuid) to service_role;

-- A position of the change line numbered p_number, at its own price unless p_cents names another.
create function pg_temp.changed(p_number text, p_quantity text, p_decision text default 'billable',
  p_reason text default null, p_cents bigint default null) returns jsonb language sql as $$
  select jsonb_build_object('sourceKind', 'nachtrag', 'sourceId', line.id, 'quantity', p_quantity,
    'decision', p_decision, 'reason', p_reason, 'unitPriceCents', coalesce(p_cents, line.unit_price_cents),
    'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points,
    'amountCents', round(p_quantity::numeric * coalesce(p_cents, line.unit_price_cents)),
    'unitLabel', line.unit_label)
  from public.order_change_lines line
  where line.organization_id = '39900000-0000-4000-8000-000000000010' and line.number = p_number;
$$;
grant execute on function pg_temp.changed(text, text, text, text, bigint) to service_role;

-- The order's flat rate, at its own price.
create function pg_temp.ordered(p_quantity text) returns jsonb language sql as $$
  select jsonb_build_object('sourceKind', 'auftragsumfang', 'sourceId', line.id, 'quantity', p_quantity,
    'decision', 'billable', 'reason', null, 'unitPriceCents', line.unit_price_cents,
    'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points,
    'amountCents', round(p_quantity::numeric * line.unit_price_cents), 'unitLabel', line.unit_label)
  from public.order_lines line where line.order_id = pg_temp.id('order');
$$;
grant execute on function pg_temp.ordered(text) to service_role;

-- The change's lines as the review lists them: number, quantity and what steps handed on.
create function pg_temp.change_lines() returns text[] language sql as $$
  select array_agg(format('%s %s %s/%s', line ->> 'number', line ->> 'quantity', line ->> 'billable',
      line ->> 'excluded') order by line ->> 'number')
  from jsonb_array_elements(pg_temp.review() -> 'changes') change
  cross join lateral jsonb_array_elements(change -> 'lines') line;
$$;
grant execute on function pg_temp.change_lines() to service_role;

set local role service_role;

-- The base offer becomes the job's order; a submitted Nachweis on the job opens a Nachtrag, whose
-- Nachtragsangebot is accepted: a radiator at 19 %, 2,5 m pipe at 7 % and a text line.
do $$
declare
  v_offer uuid := public.create_offer('39900000-0000-4000-8000-000000000002', '39900000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Hofweg 1', '39900000-0000-4000-8000-000000000020', null, null, 'job',
    '39900000-0000-4000-8000-000000000050');
  v_artifact uuid := gen_random_uuid();
  v_change_offer uuid;
begin
  perform pg_temp.send_and_accept(v_offer, jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000,
      'positions', jsonb_build_array(pg_temp.priced('Montagepauschale', '1', 'piece', 80000, 80000, 1900, null)))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
  perform public.convert_offer_to_work('39900000-0000-4000-8000-000000000002',
    '39900000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
  insert into ids select 'order', id from public.orders where offer_id = v_offer;
  insert into ids values ('artifact', v_artifact);
  perform public.create_work_artifact_revision('39900000-0000-4000-8000-000000000010',
    '39900000-0000-4000-8000-000000000003', v_artifact, v_artifact, null,
    '39900000-0000-4000-8000-000000000050', null, 'change_work', 'customer_facing', now(),
    'Zusätzlicher Heizkörper Bad',
    '{"changeDescription": "Heizkörper im Bad ergänzen", "changeReason": "Wunsch der Kundin", "requestedByContext": "Erika Musterfrau vor Ort"}',
    null, null, true, gen_random_uuid(), null);
  insert into ids select 'extra', id from public.order_extras where work_artifact_id = v_artifact;
  v_change_offer := public.create_extra_offer('39900000-0000-4000-8000-000000000002',
    '39900000-0000-4000-8000-000000000010', pg_temp.id('extra'),
    (select version from public.order_extras where id = pg_temp.id('extra')), gen_random_uuid());
  insert into ids values ('change offer', v_change_offer);
  perform pg_temp.send_and_accept(v_change_offer, jsonb_build_array(jsonb_build_object('title', 'Nachtrag Bad',
      'netCents', 48125, 'positions', jsonb_build_array(
        pg_temp.priced('Heizkörper 600 x 1000', '1', 'piece', 45000, 45000, 1900, '39900000-0000-4000-8000-000000000040'),
        pg_temp.priced('Kupferrohr 15 mm', '2.5', 'meter', 1250, 3125, 700, '39900000-0000-4000-8000-000000000041'),
        '{"kind": "text", "name": "Anschluss an den vorhandenen Strang", "description": ""}'::jsonb))),
    '{"netCents": 48125, "taxCents": 8769, "grossCents": 56894}');
end;
$$;

-- An agreed change not yet released lists nothing and takes no position; the first step bills the order.
do $$
begin
  if pg_temp.review() -> 'changes' is distinct from '[]'::jsonb then
    raise exception 'a change not yet released is not in the review: %', pg_temp.review() -> 'changes';
  end if;
  perform pg_temp.expect_refusal('a step names a change not yet released',
    $q$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.1', '1')), 0)$q$, 'source_not_found');
  perform pg_temp.save(jsonb_build_array(pg_temp.ordered('1')), 0);
end;
$$;

-- Released after that step, the change is all remaining: its priced lines at their frozen prices,
-- named after the Nachtragsangebot and the Nachweis; its planned material is part of its price.
do $$
declare
  v_change jsonb;
begin
  perform pg_temp.decide('released');
  v_change := pg_temp.review() -> 'changes' -> 0;
  if jsonb_array_length(pg_temp.review() -> 'changes') is distinct from 1
    or v_change ->> 'offerNumber' is distinct from (select offer_number from public.offers where id = pg_temp.id('change offer'))
    or v_change ->> 'title' is distinct from 'Zusätzlicher Heizkörper Bad'
    or (select array_agg(format('%s %s %s %s %s', line ->> 'name', line ->> 'unit', line ->> 'unitLabel',
          line ->> 'unitPriceCents', line ->> 'taxRateBasisPoints') order by line ->> 'number')
        from jsonb_array_elements(v_change -> 'lines') line)
      is distinct from array['Heizkörper 600 x 1000 piece Stk. 45000 1900', 'Kupferrohr 15 mm meter m 1250 700']
  then raise exception 'the released change lists its priced lines at their own prices: %', v_change; end if;
  if pg_temp.change_lines() is distinct from array['1.1 1.000 0/0', '1.2 2.500 0/0'] then
    raise exception 'a change released after a step is all remaining: %', pg_temp.change_lines();
  end if;
  if (select array_agg((material ->> 'fromOrder')::boolean) from jsonb_array_elements(pg_temp.review() -> 'material') material)
    is distinct from array[true, true]
  then raise exception 'material planned from the change is part of its price: %', pg_temp.review() -> 'material'; end if;
end;
$$;

-- Another organization reads no change while the same-organization review above lists it.
do $$
begin
  if pg_temp.review('39900000-0000-4000-8000-000000000011') -> 'changes' is distinct from '[]'::jsonb then
    raise exception 'another organization reads the job''s changes';
  end if;
end;
$$;

-- A step hands on the change's lines at their own prices; each is billable once.
do $$
declare
  v_step jsonb := pg_temp.save(jsonb_build_array(pg_temp.changed('1.1', '1'), pg_temp.changed('1.2', '1'),
    pg_temp.changed('1.2', '1.5', 'excluded', 'Gewährleistung')), 1);
  v_kept text[];
begin
  insert into ids values ('change step', (v_step ->> 'stepId')::uuid);
  if pg_temp.change_lines() is distinct from array['1.1 1.000 1.000/0', '1.2 2.500 1.000/1.500'] then
    raise exception 'the review shows what the step handed on of the change: %', pg_temp.change_lines();
  end if;
  select array_agg(format('%s %s %s %s %s %s %s', position.name, position.unit, position.unit_label,
      position.quantity, position.unit_price_cents, position.cost_amount_cents is null,
      position.source_key = position.change_line_id::text) order by position.position)
  into v_kept from public.billing_step_positions position where position.step_id = pg_temp.id('change step');
  if v_kept is distinct from array['Heizkörper 600 x 1000 piece Stk. 1.000 45000 t t',
      'Kupferrohr 15 mm meter m 1.000 1250 t t', 'Kupferrohr 15 mm meter m 1.500 1250 t t'] then
    raise exception 'a change position keeps its line''s text, unit and price and no cost: %', v_kept;
  end if;
  if (select array_agg(entry.value ->> 'sourceKind' || ' ' || line.number order by entry.ordinality)
      from jsonb_array_elements(pg_temp.review() -> 'steps' -> 1 -> 'positions') with ordinality entry(value, ordinality)
      left join public.order_change_lines line on line.id::text = entry.value ->> 'sourceId')
    is distinct from array['nachtrag 1.1', 'nachtrag 1.2', 'nachtrag 1.2']
  then raise exception 'the review names each change position''s line'; end if;
end;
$$;
select pg_temp.expect_refusal('the radiator billed twice',
  $$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.1', '1')), 2)$$, 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('more pipe than the change holds',
  $$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.2', '0.001')), 2)$$, 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a change line at another price than its own',
  $$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.1', '1', p_cents => 40000)), 2)$$, 'source_not_found');
select pg_temp.expect_refusal('a foreign admin bills the change in their organization',
  $$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.1', '1')), 0, null,
    '39900000-0000-4000-8000-000000000006', '39900000-0000-4000-8000-000000000011')$$, 'work_not_found');

-- Another job of the organization, with an order of its own, never bills this job's change.
reset role;
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39900000-0000-4000-8000-000000000051', '39900000-0000-4000-8000-000000000010', 'Bad Hofweg 1',
 'BILLCHANGE-2', '39900000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39900000-0000-4000-8000-000000000001');
set local role service_role;
do $$
declare
  v_offer uuid := public.create_offer('39900000-0000-4000-8000-000000000002', '39900000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Bad Hofweg 1', '39900000-0000-4000-8000-000000000020', null, null, 'job',
    '39900000-0000-4000-8000-000000000051');
begin
  perform pg_temp.send_and_accept(v_offer, jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000,
      'positions', jsonb_build_array(pg_temp.priced('Montagepauschale', '1', 'piece', 80000, 80000, 1900, null)))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
  perform public.convert_offer_to_work('39900000-0000-4000-8000-000000000002',
    '39900000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
  perform pg_temp.expect_refusal('another job of the organization bills this job''s change', format(
    $q$select public.save_billing_step('39900000-0000-4000-8000-000000000002',
      '39900000-0000-4000-8000-000000000010', 'job', '39900000-0000-4000-8000-000000000051', 0, gen_random_uuid(),
      null, jsonb_build_array(pg_temp.changed('1.1', '1')))$q$), 'source_not_found');
end;
$$;

-- A disputed Nachtrag lists nothing and takes no new position; a correction still hands back what the
-- step holds of it. Agreed again, its lines are back with what remains.
do $$
begin
  perform pg_temp.decide('disputed', 'Preis strittig');
  if pg_temp.review() -> 'changes' is distinct from '[]'::jsonb then
    raise exception 'a disputed Nachtrag is not in the review';
  end if;
  perform pg_temp.expect_refusal('a step names a disputed Nachtrag''s line',
    $q$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.2', '0.5')), 2)$q$, 'source_not_found');
  perform pg_temp.save(jsonb_build_array(jsonb_build_object('sourceKind', 'nachtrag',
      'sourceId', position.change_line_id, 'quantity', '-1', 'decision', 'billable', 'reason', null,
      'unitPriceCents', position.unit_price_cents, 'priceQuantity', position.price_quantity,
      'taxRateBasisPoints', position.tax_rate_basis_points, 'amountCents', -position.amount_cents,
      'unitLabel', position.unit_label, 'costAmountCents', null, 'costPriceQuantity', null)),
    2, pg_temp.id('change step'))
  from public.billing_step_positions position
  where position.step_id = pg_temp.id('change step') and position.position = 1;
  perform pg_temp.decide('agreed', p_amount => 48125);
  if pg_temp.change_lines() is distinct from array['1.1 1.000 0.000/0', '1.2 2.500 1.000/1.500'] then
    raise exception 'agreed again, the change shows what remains after the correction: %', pg_temp.change_lines();
  end if;
end;
$$;

-- A declined or withdrawn Nachtrag lists nothing.
do $$
begin
  perform pg_temp.decide('declined', 'Nicht ausgeführt');
  if pg_temp.review() -> 'changes' is distinct from '[]'::jsonb then
    raise exception 'a declined Nachtrag is not in the review';
  end if;
  perform pg_temp.decide('released');
  if jsonb_array_length(pg_temp.review() -> 'changes') is distinct from 1 then
    raise exception 'released again, the change is back';
  end if;
  perform public.record_work_artifact_action('39900000-0000-4000-8000-000000000010',
    '39900000-0000-4000-8000-000000000003', pg_temp.id('artifact'), pg_temp.id('artifact'), gen_random_uuid(),
    (select version from public.work_artifacts where id = pg_temp.id('artifact')), 'review_withdrawn', null, null,
    null, null, null);
  if (select lead_state from public.order_extras where id = pg_temp.id('extra')) is distinct from 'withdrawn'
    or pg_temp.review() -> 'changes' is distinct from '[]'::jsonb then
    raise exception 'a withdrawn Nachtrag is not in the review';
  end if;
  perform pg_temp.expect_refusal('a step names a withdrawn Nachtrag''s line',
    $q$select pg_temp.save(jsonb_build_array(pg_temp.changed('1.2', '0.5')), 3)$q$, 'source_not_found');
end;
$$;

-- No signed-in role runs the new functions, and a position's change line is one of its own organization.
reset role;
do $$
begin
  if not exists (
    select 1 from pg_constraint constraint_row
    where constraint_row.conrelid = 'public.billing_step_positions'::regclass and constraint_row.contype = 'f'
      and constraint_row.confrelid = 'public.order_change_lines'::regclass
      and (select array_agg(attribute.attname::text order by key.ordinality)
        from unnest(constraint_row.conkey) with ordinality key(attnum, ordinality)
        join pg_attribute attribute
          on attribute.attrelid = constraint_row.conrelid and attribute.attnum = key.attnum)
        is not distinct from array['change_line_id', 'organization_id'])
  then raise exception 'a position''s change line is bound to its organization by a composite key'; end if;
  if has_function_privilege('authenticated', 'app_private.billing_order_changes(uuid, text, uuid)', 'execute')
    or has_function_privilege('anon', 'app_private.billing_order_changes(uuid, text, uuid)', 'execute')
    or has_function_privilege('authenticated', 'app_private.billing_line_totals(uuid, uuid[], uuid[], uuid[])', 'execute')
    or has_function_privilege('anon', 'app_private.billing_line_totals(uuid, uuid[], uuid[], uuid[])', 'execute')
  then raise exception 'a signed-in role runs a billing function'; end if;
end;
$$;

rollback;
