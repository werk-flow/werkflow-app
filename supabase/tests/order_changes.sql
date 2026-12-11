-- A Nachtrag is priced as a Nachtragsangebot and its Annahme adds a change to
-- the order (migration
-- 20271020130000_price_a_nachtrag_as_an_offer_and_add_its_change_to_the_order.sql).
-- Only Admin and Büro write the Nachtragsangebot, at the Nachtrag's version,
-- once while one is open; its Annahme agrees the Nachtrag at the accepted net
-- and copies the change's lines once, also under a repeated Annahme; the
-- order's baseline never changes; the Nachtragsangebot never becomes work and
-- its Annahme is never withdrawn; an Annahme of a scope the Nachweis no longer
-- reports is refused; a release plans the change's articles once; the field
-- reads a released change without a price; the office reads the change's
-- totals for two tax rates; no signed-in role reads a table or runs a function.
-- One rolled-back transaction.
begin;

-- Tier 2: artifact triggers can lock a project lead even without a linked offer. Taking the
-- shared signal first would deadlock that decision against one with a linked offer.
do $$
declare
  v_function record;
  v_body text;
  v_artifact integer;
  v_signal integer;
  v_lock integer;
  v_material integer;
begin
  for v_function in
    select routine.oid, routine.proname from pg_proc routine
    join pg_namespace namespace on namespace.oid = routine.pronamespace
    where (namespace.nspname = 'public' and routine.proname in
      ('decide_order_extra', 'agree_order_extra_time_and_material'))
      or (namespace.nspname = 'app_private' and routine.proname = 'record_order_change')
  loop
    -- Positions of executable statements only: a comment naming a statement must not satisfy the order.
    v_body := regexp_replace(lower(pg_get_functiondef(v_function.oid)), '--[^\n]*', '', 'g');
    v_artifact := position('update public.work_artifacts' in v_body);
    v_signal := position('perform app_private.signal_order_change' in v_body);
    v_lock := position('perform app_private.touch_order_change_work' in v_body);
    v_material := position('perform app_private.plan_order_change_material' in v_body);
    if v_artifact = 0 or v_signal <= v_artifact then
      raise exception '% signals only after artifact triggers to prevent a lead/signal deadlock', v_function.proname;
    end if;
    if v_material > 0 and (v_lock = 0 or v_lock > v_material) then
      raise exception '% locks the job and lead before planning Nachtrag material', v_function.proname;
    end if;
  end loop;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.email, '', now(), '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Muster'),
  now(), now()
from (values
  ('39500000-0000-4000-8000-000000000001'::uuid, 'change-admin@example.test', 'Erika'),
  ('39500000-0000-4000-8000-000000000002'::uuid, 'change-buero@example.test', 'Max'),
  ('39500000-0000-4000-8000-000000000003'::uuid, 'change-monteur@example.test', 'Lena'),
  ('39500000-0000-4000-8000-000000000006'::uuid, 'change-foreign@example.test', 'Otto')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
('39500000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '39500000-0000-4000-8000-000000000001', 'CHANGEOR'),
('39500000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '39500000-0000-4000-8000-000000000006', 'CHANGEFR');
insert into public.organization_members (organization_id, user_id, role) values
('39500000-0000-4000-8000-000000000010', '39500000-0000-4000-8000-000000000002', 'buero'),
('39500000-0000-4000-8000-000000000010', '39500000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('39500000-0000-4000-8000-000000000020', '39500000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 40 a radiator in pieces, 41 a pipe in meters.
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
('39500000-0000-4000-8000-000000000040', '39500000-0000-4000-8000-000000000010', 'Heizkörper 600 x 1000',
 'material', 'piece', 'HK-610', true),
('39500000-0000-4000-8000-000000000041', '39500000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm',
 'material', 'meter', 'KR-15', true);
-- The job the base offer is written for, with the Monteur on it.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39500000-0000-4000-8000-000000000050', '39500000-0000-4000-8000-000000000010', 'Heizung Hofweg 1',
 'CHANGE-1', '39500000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39500000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('39500000-0000-4000-8000-000000000010', '39500000-0000-4000-8000-000000000050',
 '39500000-0000-4000-8000-000000000003', '39500000-0000-4000-8000-000000000001');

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

-- Saves p_content with the server's p_totals and sends revision 1 as Büro.
create function pg_temp.send(p_offer uuid, p_content jsonb, p_totals jsonb)
returns void language plpgsql as $$
declare
  v_document uuid := gen_random_uuid();
begin
  perform public.save_offer_content('39500000-0000-4000-8000-000000000002',
    '39500000-0000-4000-8000-000000000010', p_offer, 1, gen_random_uuid(), p_content,
    p_totals || '{"positionTypes": true}');
  perform public.send_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
    p_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39500000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot ' || p_offer || '.pdf',
    2048, repeat('b', 64));
end;
$$;
grant execute on function pg_temp.send(uuid, jsonb, jsonb) to service_role;

-- Records the Annahme of the sent revision 1 under p_key as Büro.
create function pg_temp.accept(p_offer uuid, p_totals jsonb, p_key uuid) returns jsonb language sql as $$
  select public.accept_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
    p_offer, 2, p_key, 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '',
    '{}', p_totals);
$$;
grant execute on function pg_temp.accept(uuid, jsonb, uuid) to service_role;

-- Saves, sends and accepts.
create function pg_temp.send_and_accept(p_offer uuid, p_content jsonb, p_totals jsonb, p_key uuid)
returns jsonb language plpgsql as $$
begin
  perform pg_temp.send(p_offer, p_content, p_totals);
  return pg_temp.accept(p_offer, p_totals, p_key);
end;
$$;
grant execute on function pg_temp.send_and_accept(uuid, jsonb, jsonb, uuid) to service_role;

-- The change: a radiator at 19 %, 2,5 m pipe at 7 % and a text line. 481,25 € net, 87,69 € VAT.
create function pg_temp.change_content() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('title', 'Nachtrag Bad', 'netCents', 48125,
    'positions', jsonb_build_array(
      pg_temp.priced('Heizkörper 600 x 1000', '1', 'piece', 45000, 45000, 1900, '39500000-0000-4000-8000-000000000040'),
      pg_temp.priced('Kupferrohr 15 mm', '2.5', 'meter', 1250, 3125, 700, '39500000-0000-4000-8000-000000000041'),
      '{"kind": "text", "name": "Anschluss an den vorhandenen Strang", "description": ""}'::jsonb)));
$$;
grant execute on function pg_temp.change_content() to service_role;

-- A Regie- oder Änderungsnachweis on the job by the Monteur, submitted.
create function pg_temp.submit(p_artifact uuid, p_revision uuid, p_title text, p_expected bigint default null,
  p_corrects uuid default null) returns jsonb language sql as $$
  select public.create_work_artifact_revision('39500000-0000-4000-8000-000000000010',
    '39500000-0000-4000-8000-000000000003', p_artifact, p_revision, p_expected,
    '39500000-0000-4000-8000-000000000050', null, 'change_work', 'customer_facing', now(), p_title,
    '{"changeDescription": "Heizkörper im Bad ergänzen", "changeReason": "Wunsch der Kundin", "requestedByContext": "Erika Musterfrau vor Ort"}',
    p_corrects, case when p_corrects is not null then 'Menge ergänzt' end, true, gen_random_uuid(), null);
$$;
grant execute on function pg_temp.submit(uuid, uuid, text, bigint, uuid) to service_role;

-- The Nachtragsangebot of the Nachtrag p_extra at its current version, by p_actor in p_organization.
create function pg_temp.extra_offer(p_extra uuid, p_key uuid default gen_random_uuid(),
  p_actor uuid default '39500000-0000-4000-8000-000000000002',
  p_organization uuid default '39500000-0000-4000-8000-000000000010') returns uuid language sql as $$
  select public.create_extra_offer(p_actor, p_organization, p_extra,
    (select version from public.order_extras where id = p_extra), p_key);
$$;
grant execute on function pg_temp.extra_offer(uuid, uuid, uuid, uuid) to service_role;

-- An office step on the Nachtrag p_extra at its current version, by Büro.
create function pg_temp.decide(p_extra uuid, p_step text, p_reason text default null) returns jsonb language sql as $$
  select public.decide_order_extra('39500000-0000-4000-8000-000000000010', '39500000-0000-4000-8000-000000000002',
    p_extra, (select version from public.order_extras where id = p_extra), gen_random_uuid(), p_step, p_reason, null);
$$;
grant execute on function pg_temp.decide(uuid, text, text) to service_role;

-- Büro asks for a correction of the Nachweis's current revision, so its author writes the next one.
create function pg_temp.return_for_correction(p_artifact uuid) returns jsonb language sql as $$
  select public.record_work_artifact_action('39500000-0000-4000-8000-000000000010',
    '39500000-0000-4000-8000-000000000002', p_artifact,
    (select current_revision_id from public.work_artifacts where id = p_artifact), gen_random_uuid(),
    (select version from public.work_artifacts where id = p_artifact), 'correction_requested', 'Bitte ergänzen',
    null, '{"responsibility":"manager"}', null, null);
$$;
grant execute on function pg_temp.return_for_correction(uuid) to service_role;

create function pg_temp.field_scope() returns jsonb language sql as $$
  select public.get_work_scope('39500000-0000-4000-8000-000000000010', 'job', '39500000-0000-4000-8000-000000000050');
$$;
grant execute on function pg_temp.field_scope() to service_role;

create function pg_temp.change_material() returns bigint language sql as $$
  select count(*) from public.job_material_lines material
  join public.order_change_lines line on line.id = material.source_id and line.organization_id = material.organization_id
  where material.organization_id = '39500000-0000-4000-8000-000000000010' and material.source_kind = 'order_change_line'
    and material.job_id = '39500000-0000-4000-8000-000000000050';
$$;
grant execute on function pg_temp.change_material() to service_role;

-- Tier 2: a decision must not restart the completion fallback or reorder an Übergabe.
create function pg_temp.release_without_aging(p_extra uuid, p_kind text, p_work uuid) returns void
language plpgsql security definer as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_signal timestamptz;
  v_table text := case p_kind when 'job' then 'jobs' when 'project' then 'projects' end;
begin
  execute format('alter table public.%I disable trigger %I', v_table, v_table || '_updated_at');
  execute format('update public.%I set updated_at = %L where id = $1 and organization_id = $2',
    v_table, now() - interval '10 days') using p_work, '39500000-0000-4000-8000-000000000010'::uuid;
  execute format('alter table public.%I enable trigger %I', v_table, v_table || '_updated_at');
  execute format('select to_jsonb(work) from public.%I work where id = $1', v_table) into v_before using p_work;
  alter table public.billing_review_signals disable trigger billing_review_signals_updated_at;
  update public.billing_review_signals set updated_at = now() - interval '10 days'
  where organization_id = '39500000-0000-4000-8000-000000000010';
  alter table public.billing_review_signals enable trigger billing_review_signals_updated_at;
  perform pg_temp.decide(p_extra, 'released');
  execute format('select to_jsonb(work) from public.%I work where id = $1', v_table) into v_after using p_work;
  if v_before is null or v_after is distinct from v_before then
    raise exception 'a Nachtrag decision leaves the % row and handover age unchanged', p_kind;
  end if;
  select updated_at into v_signal from public.billing_review_signals
  where organization_id = '39500000-0000-4000-8000-000000000010';
  if v_signal is distinct from now() then
    raise exception 'a Nachtrag decision refreshes the billing review signal: got %, expected %', v_signal, now();
  end if;
end;
$$;
grant execute on function pg_temp.release_without_aging(uuid, text, uuid) to service_role;

set local role service_role;

-- The base offer for the job becomes its order; a submitted Nachweis on the job opens a Nachtrag.
do $$
declare
  v_offer uuid := public.create_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Hofweg 1', '39500000-0000-4000-8000-000000000020', null, null, 'job',
    '39500000-0000-4000-8000-000000000050');
  v_artifact uuid := gen_random_uuid();
begin
  perform pg_temp.send_and_accept(v_offer, jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000,
      'positions', jsonb_build_array(pg_temp.priced('Montagepauschale', '1', 'piece', 80000, 80000, 1900, null)))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}', gen_random_uuid());
  perform public.convert_offer_to_work('39500000-0000-4000-8000-000000000002',
    '39500000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
  insert into ids values ('base offer', v_offer), ('artifact', v_artifact);
  perform pg_temp.submit(v_artifact, v_artifact, 'Zusätzlicher Heizkörper Bad');
  insert into ids select 'extra', id from public.order_extras where work_artifact_id = v_artifact;
  insert into ids select 'order', id from public.orders where offer_id = v_offer;
end;
$$;

create temporary table baseline as
  select (select jsonb_agg(to_jsonb(line) order by line.position) from public.order_lines line
      where line.order_id = pg_temp.id('order')) as lines,
    (select to_jsonb(acceptance) from public.offer_acceptances acceptance
      join public.orders work_order on work_order.acceptance_id = acceptance.id
      where work_order.id = pg_temp.id('order')) as acceptance;

-- Only Admin and Büro of the organization write a Nachtragsangebot, at the version they saw.
select pg_temp.expect_refusal('the Monteur writes a Nachtragsangebot',
  $$select pg_temp.extra_offer(pg_temp.id('extra'), gen_random_uuid(), '39500000-0000-4000-8000-000000000003')$$,
  'not_authorized');
select pg_temp.expect_refusal('a foreign admin names the Nachtrag in their organization',
  $$select pg_temp.extra_offer(pg_temp.id('extra'), gen_random_uuid(), '39500000-0000-4000-8000-000000000006',
    '39500000-0000-4000-8000-000000000011')$$, 'order_extra_not_found');
select pg_temp.expect_refusal('a stale page writes a Nachtragsangebot', format(
  $$select public.create_extra_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
    %L, 99, gen_random_uuid())$$, pg_temp.id('extra')), 'order_extra_changed');

-- Another offer's attempt key never answers a Nachtragsangebot with that offer.
do $$
declare
  v_key uuid := gen_random_uuid();
begin
  perform public.create_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
    v_key, 'Wartung Hofweg 1', '39500000-0000-4000-8000-000000000020', null, null, null, null);
  perform pg_temp.expect_refusal('a Nachtragsangebot under an ordinary offer''s key',
    format('select pg_temp.extra_offer(%L, %L)', pg_temp.id('extra'), v_key), 'invalid_input');
end;
$$;

-- The Nachtragsangebot is an offer of its own for the job's customer and job, named after the Nachweis; a
-- repeated press answers it, a second one is refused while it is open.
do $$
declare
  v_key uuid := gen_random_uuid();
  v_offer uuid := pg_temp.extra_offer(pg_temp.id('extra'), v_key);
  v_row public.offers;
begin
  insert into ids values ('change offer', v_offer);
  select * into v_row from public.offers where id = v_offer;
  if v_row.status is distinct from 'entwurf' or v_row.client_id is distinct from '39500000-0000-4000-8000-000000000020'
    or v_row.job_id is distinct from '39500000-0000-4000-8000-000000000050'
    or v_row.title is distinct from 'Nachtrag: Zusätzlicher Heizkörper Bad'
    or v_row.offer_number = (select offer_number from public.offers where id = pg_temp.id('base offer'))
  then raise exception 'a Nachtragsangebot is a draft offer of its own for the job: %', to_jsonb(v_row); end if;
  if not exists (select 1 from public.order_extra_offers where offer_id = v_offer
      and order_extra_id = pg_temp.id('extra') and order_id = pg_temp.id('order')
      and evidence_revision_id = pg_temp.id('artifact')) then
    raise exception 'the Nachtragsangebot names its Nachtrag, the priced revision and the order';
  end if;
  if pg_temp.extra_offer(pg_temp.id('extra'), v_key) is distinct from v_offer
    or (select count(*) from public.order_extra_offers where order_extra_id = pg_temp.id('extra')) <> 1 then
    raise exception 'a repeated press answers its Nachtragsangebot';
  end if;
  if public.get_offer_extra('39500000-0000-4000-8000-000000000010', v_offer) ->> 'extraId'
      is distinct from pg_temp.id('extra')::text
    or public.get_offer_extra('39500000-0000-4000-8000-000000000010', pg_temp.id('base offer')) is not null
    or public.get_offer_extra('39500000-0000-4000-8000-000000000011', v_offer) is not null then
    raise exception 'the offer''s page reads the Nachtrag of a Nachtragsangebot only, in its organization';
  end if;
end;
$$;
select pg_temp.expect_refusal('a second Nachtragsangebot while one is open',
  $$select pg_temp.extra_offer(pg_temp.id('extra'))$$, 'extra_offer_open');
select pg_temp.expect_refusal('a Nachtragsangebot before its Annahme becomes work', format(
  $$select public.convert_offer_to_work('39500000-0000-4000-8000-000000000002',
    '39500000-0000-4000-8000-000000000010', %L, 1, gen_random_uuid(), 'job', 'Bad')$$, pg_temp.id('change offer')),
  'offer_not_accepted');

-- The Annahme agrees the Nachtrag at the accepted net and copies the change once, also under a repeated
-- Annahme; the order's baseline stays as it was; no material is planned before a release.
do $$
declare
  v_key uuid := gen_random_uuid();
  v_totals jsonb := '{"netCents": 48125, "taxCents": 8769, "grossCents": 56894}';
  v_extra public.order_extras;
  v_change jsonb;
begin
  perform pg_temp.send_and_accept(pg_temp.id('change offer'), pg_temp.change_content(), v_totals, v_key);
  select * into v_extra from public.order_extras where id = pg_temp.id('extra');
  if v_extra.price_status is distinct from 'agreed' or v_extra.amount_cents is distinct from 48125
    or v_extra.decision is distinct from 'open' then
    raise exception 'the Annahme agrees the Nachtrag at the accepted net: %', to_jsonb(v_extra);
  end if;
  if (select array_agg(row(position, number, kind, quantity, unit_price_cents, tax_rate_basis_points, amount_cents,
        item_id)::text order by position) from public.order_change_lines
      where organization_id = '39500000-0000-4000-8000-000000000010') is distinct from array[
        '(1,1.1,free,1.000,45000,1900,45000,39500000-0000-4000-8000-000000000040)',
        '(2,1.2,free,2.500,1250,700,3125,39500000-0000-4000-8000-000000000041)',
        '(3,,text,,,,,)']
  then raise exception 'the change holds the accepted lines in order with their article'; end if;
  if (public.accept_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
      pg_temp.id('change offer'), 2, v_key, 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
      'unterschrift', '', '{}', v_totals) ->> 'replay')::boolean is not true
    or (select count(*) from public.order_change_lines
      where organization_id = '39500000-0000-4000-8000-000000000010') <> 3
    or (select count(*) from public.order_extra_events where order_extra_id = pg_temp.id('extra')
      and event_type = 'agreed' and amount_cents = 48125
      and reason = 'Nachtragsangebot ' || (select offer_number from public.offers where id = pg_temp.id('change offer'))
        || ' angenommen') <> 1
  then raise exception 'a repeated Annahme adds the change once with one history entry'; end if;

  if (select jsonb_agg(to_jsonb(line) order by line.position) from public.order_lines line
      where line.order_id = pg_temp.id('order')) is distinct from (select lines from baseline)
    or (select to_jsonb(acceptance) from public.offer_acceptances acceptance
      join public.orders work_order on work_order.acceptance_id = acceptance.id
      where work_order.id = pg_temp.id('order')) is distinct from (select acceptance from baseline)
    or (select count(*) from public.orders where job_id = '39500000-0000-4000-8000-000000000050'
      and organization_id = '39500000-0000-4000-8000-000000000010') <> 1
  then raise exception 'the order''s baseline is unchanged after a change'; end if;

  v_change := public.get_work_orders('39500000-0000-4000-8000-000000000010', 'job',
    '39500000-0000-4000-8000-000000000050') -> 0 -> 'changes' -> 0;
  if v_change ->> 'offerId' is distinct from pg_temp.id('change offer')::text
    or (v_change ->> 'netCents')::bigint is distinct from 48125
    or (v_change ->> 'taxCents')::bigint is distinct from 8769
    or (v_change ->> 'grossCents')::bigint is distinct from 56894
    or v_change ->> 'decision' is distinct from 'open' or v_change ->> 'priceStatus' is distinct from 'agreed'
    or v_change ->> 'extraTitle' is distinct from 'Zusätzlicher Heizkörper Bad'
    or (select count(*) from jsonb_array_elements(v_change -> 'scope' -> 0 -> 'positions')) <> 3
  then raise exception 'the office reads the change under its order with its totals at 19 and 7 %%: %', v_change; end if;

  if pg_temp.change_material() is distinct from 0 or jsonb_array_length(pg_temp.field_scope()) is distinct from 1 then
    raise exception 'a change not yet released plans no material and is not the field''s scope';
  end if;
end;
$$;

-- The Nachtragsangebot never becomes work of its own, and its Annahme stands with its change.
select pg_temp.expect_refusal('an accepted Nachtragsangebot becomes work', format(
  $$select public.convert_offer_to_work('39500000-0000-4000-8000-000000000002',
    '39500000-0000-4000-8000-000000000010', %L, 3, gen_random_uuid(), 'job', 'Bad')$$, pg_temp.id('change offer')),
  'extra_offer_not_convertible');
select pg_temp.expect_refusal('the Annahme of a change is withdrawn', format(
  $$select public.withdraw_offer_acceptance('39500000-0000-4000-8000-000000000002',
    '39500000-0000-4000-8000-000000000010', %L, 3, gen_random_uuid(), 'Versehen')$$, pg_temp.id('change offer')),
  'offer_converted');
select pg_temp.expect_refusal('a second Nachtragsangebot for the accepted revision',
  $$select pg_temp.extra_offer(pg_temp.id('extra'))$$, 'extra_offer_accepted');

-- A release plans the change's articles once with each line as source; the field reads the released change
-- after the order, as text, quantity and unit; a decline takes it from the field, a second release plans
-- nothing twice.
do $$
declare
  v_scope jsonb;
begin
  perform pg_temp.release_without_aging(pg_temp.id('extra'), 'job', '39500000-0000-4000-8000-000000000050');
  if pg_temp.change_material() is distinct from 2
    or (select planned_quantity from public.job_material_lines
      where item_id = '39500000-0000-4000-8000-000000000041' and source_kind = 'order_change_line'
        and organization_id = '39500000-0000-4000-8000-000000000010') is distinct from 2.5
  then raise exception 'a release plans each article line of the change as material'; end if;
  v_scope := pg_temp.field_scope();
  if jsonb_array_length(v_scope) is distinct from 2 or v_scope -> 0 ? 'change' or (v_scope -> 1 ->> 'change')::boolean is not true
    or v_scope -> 1 ->> 'offerNumber' is distinct from
      (select offer_number from public.offers where id = pg_temp.id('change offer'))
    or jsonb_array_length(v_scope -> 1 -> 'sections' -> 0 -> 'lines') is distinct from 3
  then raise exception 'the field reads the released change after the order: %', v_scope; end if;
  if v_scope::text ~* 'cents|price|amount|net|tax|gross' then
    raise exception 'the field''s scope holds no price: %', v_scope;
  end if;
  perform pg_temp.decide(pg_temp.id('extra'), 'declined', 'Nicht ausgeführt');
  if jsonb_array_length(pg_temp.field_scope()) is distinct from 1 then raise exception 'a declined change leaves the field''s scope'; end if;
  perform pg_temp.decide(pg_temp.id('extra'), 'released');
  if pg_temp.change_material() is distinct from 2 then raise exception 'a second release plans no material twice'; end if;
end;
$$;

-- A change keeps the state of the revision it priced: a new revision of the Nachweis neither hides nor declines
-- it. A Nachtragsangebot of an earlier revision blocks no new one, is not sent, and its Annahme is refused.
do $$
declare
  v_sent uuid;
  v_stale uuid;
begin
  perform pg_temp.return_for_correction(pg_temp.id('artifact'));
  insert into ids values ('revision 2', gen_random_uuid());
  perform pg_temp.submit(pg_temp.id('artifact'), pg_temp.id('revision 2'), 'Zwei Heizkörper Bad',
    (select version from public.work_artifacts where id = pg_temp.id('artifact')), pg_temp.id('artifact'));
  perform pg_temp.decide(pg_temp.id('extra'), 'declined', 'Zweiter Heizkörper nicht beauftragt');
  if jsonb_array_length(pg_temp.field_scope()) is distinct from 2
    or public.get_work_orders('39500000-0000-4000-8000-000000000010', 'job', '39500000-0000-4000-8000-000000000050')
      -> 0 -> 'changes' -> 0 ->> 'decision' is distinct from 'released'
  then raise exception 'a step on a newer revision leaves the change of the earlier one released'; end if;

  perform pg_temp.decide(pg_temp.id('extra'), 'released');
  v_sent := pg_temp.extra_offer(pg_temp.id('extra'));
  perform pg_temp.send(v_sent, pg_temp.change_content(), '{"netCents": 48125, "taxCents": 8769, "grossCents": 56894}');
  perform pg_temp.return_for_correction(pg_temp.id('artifact'));
  insert into ids values ('revision 3', gen_random_uuid());
  perform pg_temp.submit(pg_temp.id('artifact'), pg_temp.id('revision 3'), 'Drei Heizkörper Bad',
    (select version from public.work_artifacts where id = pg_temp.id('artifact')), pg_temp.id('revision 2'));
  perform pg_temp.expect_refusal('the Annahme of a revision the Nachweis no longer reports', format(
    $q$select pg_temp.accept(%L, '{"netCents": 48125, "taxCents": 8769, "grossCents": 56894}', gen_random_uuid())$q$,
    v_sent), 'order_extra_changed');
  if (public.get_offer_extra('39500000-0000-4000-8000-000000000010', v_sent) ->> 'current')::boolean is not false then
    raise exception 'the offer''s page says the Nachtragsangebot prices an earlier revision';
  end if;

  v_stale := pg_temp.extra_offer(pg_temp.id('extra'));
  if v_stale is null then raise exception 'a Nachtragsangebot of an earlier revision blocks no new one'; end if;
  perform pg_temp.return_for_correction(pg_temp.id('artifact'));
  insert into ids values ('revision 4', gen_random_uuid());
  perform pg_temp.submit(pg_temp.id('artifact'), pg_temp.id('revision 4'), 'Vier Heizkörper Bad',
    (select version from public.work_artifacts where id = pg_temp.id('artifact')), pg_temp.id('revision 3'));
  perform pg_temp.expect_refusal('sending a Nachtragsangebot of a revision the Nachweis no longer reports', format(
    $q$select pg_temp.send(%L, pg_temp.change_content(), '{"netCents": 48125, "taxCents": 8769, "grossCents": 56894}')$q$,
    v_stale), 'order_extra_changed');
end;
$$;

-- A declined or withdrawn Nachtrag takes no Nachtragsangebot.
do $$
declare
  v_artifact uuid := gen_random_uuid();
begin
  perform pg_temp.submit(v_artifact, v_artifact, 'Handtuchheizkörper Gäste-WC');
  insert into ids select 'second extra', id from public.order_extras where work_artifact_id = v_artifact;
  perform pg_temp.decide(pg_temp.id('second extra'), 'declined', 'Nicht beauftragt');
  perform pg_temp.expect_refusal('a declined Nachtrag', $q$select pg_temp.extra_offer(pg_temp.id('second extra'))$q$,
    'order_extra_declined');
  perform public.record_work_artifact_action('39500000-0000-4000-8000-000000000010',
    '39500000-0000-4000-8000-000000000003', v_artifact, v_artifact, gen_random_uuid(),
    (select version from public.work_artifacts where id = v_artifact), 'review_withdrawn', null, null, null, null, null);
  perform pg_temp.expect_refusal('a withdrawn Nachtrag', $q$select pg_temp.extra_offer(pg_temp.id('second extra'))$q$,
    'order_extra_withdrawn');
end;
$$;

-- On a project's job, the field reads the project's changes and its own job's, never another job's; the
-- project's scope holds them all.
reset role;
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39500000-0000-4000-8000-000000000060', '39500000-0000-4000-8000-000000000010', 'Bad Hofweg 1',
 'CHANGE-2', '39500000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39500000-0000-4000-8000-000000000001'),
('39500000-0000-4000-8000-000000000061', '39500000-0000-4000-8000-000000000010', 'Küche Hofweg 1',
 'CHANGE-3', '39500000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39500000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('39500000-0000-4000-8000-000000000010', '39500000-0000-4000-8000-000000000060',
 '39500000-0000-4000-8000-000000000003', '39500000-0000-4000-8000-000000000001');
set local role service_role;
do $$
declare
  v_offer uuid := public.create_offer('39500000-0000-4000-8000-000000000002', '39500000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Sanierung Hofweg 1', '39500000-0000-4000-8000-000000000020', null, null, null, null);
  v_project uuid;
  v_artifact uuid := gen_random_uuid();
  v_extra uuid;
  v_change_offer uuid;
  v_change_number text;
  v_change jsonb;
begin
  perform pg_temp.send_and_accept(v_offer, jsonb_build_array(jsonb_build_object('title', 'Sanierung', 'netCents', 80000,
      'positions', jsonb_build_array(pg_temp.priced('Sanierungspauschale', '1', 'piece', 80000, 80000, 1900, null)))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}', gen_random_uuid());
  v_project := (public.convert_offer_to_work('39500000-0000-4000-8000-000000000002',
    '39500000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'project', 'Sanierung Hofweg 1') ->> 'workId')::uuid;
  update public.jobs set project_id = v_project
  where organization_id = '39500000-0000-4000-8000-000000000010'
    and id in ('39500000-0000-4000-8000-000000000060', '39500000-0000-4000-8000-000000000061');
  perform public.create_work_artifact_revision('39500000-0000-4000-8000-000000000010',
    '39500000-0000-4000-8000-000000000003', v_artifact, v_artifact, null, '39500000-0000-4000-8000-000000000060',
    null, 'change_work', 'customer_facing', now(), 'Zusätzliches Waschbecken',
    '{"changeDescription": "Waschbecken im Bad ergänzen", "changeReason": "Wunsch der Kundin", "requestedByContext": "Erika Musterfrau"}',
    null, null, true, gen_random_uuid(), null);
  select id into v_extra from public.order_extras
  where organization_id = '39500000-0000-4000-8000-000000000010' and work_artifact_id = v_artifact;
  v_change_offer := pg_temp.extra_offer(v_extra);
  select offer_number into v_change_number from public.offers where id = v_change_offer;
  v_change := jsonb_build_array(jsonb_build_object('change', true, 'offerNumber', v_change_number));
  perform pg_temp.send_and_accept(v_change_offer, pg_temp.change_content(),
    '{"netCents": 48125, "taxCents": 8769, "grossCents": 56894}', gen_random_uuid());
  perform pg_temp.release_without_aging(v_extra, 'project', v_project);
  if jsonb_array_length(public.get_work_scope('39500000-0000-4000-8000-000000000010', 'job',
      '39500000-0000-4000-8000-000000000060')) is distinct from 2
    or jsonb_array_length(public.get_work_scope('39500000-0000-4000-8000-000000000010', 'project', v_project))
      is distinct from 2
    or (public.get_work_scope('39500000-0000-4000-8000-000000000010', 'job',
      '39500000-0000-4000-8000-000000000060') @> v_change) is not true
    or (public.get_work_scope('39500000-0000-4000-8000-000000000010', 'project', v_project) @> v_change) is not true
  then raise exception 'the job and the project read the released change of the project''s order'; end if;
  if jsonb_array_length(public.get_work_scope('39500000-0000-4000-8000-000000000010', 'job',
      '39500000-0000-4000-8000-000000000061')) is distinct from 1
    or (public.get_work_scope('39500000-0000-4000-8000-000000000010', 'job',
      '39500000-0000-4000-8000-000000000061') @> v_change) is distinct from false
  then raise exception 'another job of the project reads no change from this job''s Nachweis'; end if;
  -- Withdrawn after the release, the Nachweis takes its change out of the field's scope, as out of billing.
  perform public.record_work_artifact_action('39500000-0000-4000-8000-000000000010',
    '39500000-0000-4000-8000-000000000003', v_artifact, v_artifact, gen_random_uuid(),
    (select version from public.work_artifacts where id = v_artifact), 'review_withdrawn', null, null, null, null, null);
  if (public.get_work_scope('39500000-0000-4000-8000-000000000010', 'job',
      '39500000-0000-4000-8000-000000000060') @> v_change) is distinct from false
    or (public.get_work_scope('39500000-0000-4000-8000-000000000010', 'project', v_project) @> v_change)
      is distinct from false
  then raise exception 'a withdrawn Nachweis leaves its change in the field''s scope'; end if;
end;
$$;

-- The link and the change never change.
reset role;
select pg_temp.expect_refusal('a change line is edited', format(
  'update public.order_change_lines set quantity = 3 where organization_id = %L',
  '39500000-0000-4000-8000-000000000010'), 'event_ledger_history_immutable');
select pg_temp.expect_refusal('a change line is deleted', format(
  'delete from public.order_change_lines where organization_id = %L', '39500000-0000-4000-8000-000000000010'),
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('a Nachtragsangebot''s link is moved', format(
  'update public.order_extra_offers set order_extra_id = %L where offer_id = %L', pg_temp.id('second extra'),
  pg_temp.id('change offer')), 'event_ledger_history_immutable');

-- No signed-in role reads either table or runs a function.
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '39500000-0000-4000-8000-000000000001',
    'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('a signed-in member reads the links', 'select * from public.order_extra_offers', '42501');
  perform pg_temp.expect_refusal('a signed-in member reads the change lines',
    'select * from public.order_change_lines', '42501');
  perform pg_temp.expect_refusal('a signed-in member writes a Nachtragsangebot', format(
    'select public.create_extra_offer(%L, %L, %L, 1, gen_random_uuid())', '39500000-0000-4000-8000-000000000001',
    '39500000-0000-4000-8000-000000000010', pg_temp.id('extra')), '42501');
  perform pg_temp.expect_refusal('a signed-in member reads an offer''s Nachtrag', format(
    'select public.get_offer_extra(%L, %L)', '39500000-0000-4000-8000-000000000010', pg_temp.id('change offer')),
    '42501');
  execute 'reset role';
end;
$$;

-- Deleting the organization removes its links and changes.
delete from public.organizations where id = '39500000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.order_extra_offers where organization_id = '39500000-0000-4000-8000-000000000010')
    or exists (select 1 from public.order_change_lines where organization_id = '39500000-0000-4000-8000-000000000010') then
    raise exception 'organization cascade left Nachtragsangebot or change rows';
  end if;
end;
$$;

rollback;
