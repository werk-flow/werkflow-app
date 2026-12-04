-- A Regie- oder Änderungsnachweis on work with an order becomes a Nachtrag
-- (migration 20271003120000_record_an_extra_as_a_nachtrag.sql). The field
-- records who authorized it, how, when and the price basis, never an amount;
-- the submission opens the Nachtrag in the same call; the work's lead
-- confirms or returns it, a lead of other work cannot; only Admin and Büro
-- price, release, dispute or decline it, at the version they saw; each step
-- writes history that never changes; a new revision opens the decision
-- again; a withdrawn or voided Nachweis withdraws its Nachtrag; the field's
-- read holds no price; a foreign organization is refused; no signed-in role
-- reads either table, and a lead reads no coworker's draft, also not once voided.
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
  ('39400000-0000-4000-8000-000000000001'::uuid, 'extra-admin@example.test', 'Erika'),
  ('39400000-0000-4000-8000-000000000002'::uuid, 'extra-buero@example.test', 'Max'),
  ('39400000-0000-4000-8000-000000000003'::uuid, 'extra-monteur@example.test', 'Lena'),
  ('39400000-0000-4000-8000-000000000004'::uuid, 'extra-lead@example.test', 'Jonas'),
  ('39400000-0000-4000-8000-000000000005'::uuid, 'extra-other-lead@example.test', 'Paula'),
  ('39400000-0000-4000-8000-000000000006'::uuid, 'extra-foreign@example.test', 'Otto')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
('39400000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '39400000-0000-4000-8000-000000000001', 'EXTRAORG'),
('39400000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '39400000-0000-4000-8000-000000000006', 'EXTRAFRM');
insert into public.organization_members (organization_id, user_id, role) values
('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000002', 'buero'),
('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000003', 'employee'),
('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000004', 'employee'),
('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000005', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('39400000-0000-4000-8000-000000000020', '39400000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- A project without an order, led by the other lead, with a job the Monteur works on.
insert into public.projects (id, organization_id, name, project_number, created_by) values
('39400000-0000-4000-8000-000000000030', '39400000-0000-4000-8000-000000000010', 'Sanierung Ahornweg',
 'EXTRA-P-2', '39400000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
('39400000-0000-4000-8000-000000000031', '39400000-0000-4000-8000-000000000010',
 '39400000-0000-4000-8000-000000000030', 'Lüftung', 'EXTRA-3', '39400000-0000-4000-8000-000000000001');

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

-- A Regie- oder Änderungsnachweis on the job, by the Monteur, submitted, with the facts recorded on site.
create function pg_temp.submit(p_artifact uuid, p_revision uuid, p_job uuid, p_content jsonb,
  p_expected bigint default null, p_corrects uuid default null) returns jsonb language sql as $$
  select public.create_work_artifact_revision('39400000-0000-4000-8000-000000000010',
    '39400000-0000-4000-8000-000000000003', p_artifact, p_revision, p_expected, p_job, null, 'change_work',
    'customer_facing', now(), 'Zusätzlicher Heizkörper Bad',
    jsonb_build_object('changeDescription', 'Heizkörper im Bad ergänzen', 'changeReason', 'Wunsch der Kundin',
      'requestedByContext', 'Erika Musterfrau vor Ort') || p_content,
    p_corrects, case when p_corrects is not null then 'Menge ergänzt' end, true, gen_random_uuid(), null);
$$;
grant execute on function pg_temp.submit(uuid, uuid, uuid, jsonb, bigint, uuid) to service_role;

-- One review step on the Nachweis's current revision by p_actor.
create function pg_temp.review(p_actor uuid, p_artifact uuid, p_action public.work_artifact_action_type,
  p_reason text default null) returns jsonb language sql as $$
  select public.record_work_artifact_action('39400000-0000-4000-8000-000000000010', p_actor, p_artifact,
    (select current_revision_id from public.work_artifacts where id = p_artifact), gen_random_uuid(),
    (select version from public.work_artifacts where id = p_artifact), p_action, p_reason, null,
    '{"responsibility":"work_lead"}', null, null);
$$;
grant execute on function pg_temp.review(uuid, uuid, public.work_artifact_action_type, text) to service_role;

-- An office step on the Nachtrag at its current version, by Büro unless named.
create function pg_temp.decide(p_step text, p_reason text default null, p_amount bigint default null,
  p_actor uuid default '39400000-0000-4000-8000-000000000002', p_key uuid default gen_random_uuid(),
  p_organization uuid default '39400000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.decide_order_extra(p_organization, p_actor, pg_temp.id('extra'),
    (select version from public.order_extras where id = pg_temp.id('extra')), p_key, p_step, p_reason, p_amount);
$$;
grant execute on function pg_temp.decide(text, text, bigint, uuid, uuid, uuid) to service_role;

set local role service_role;

-- An accepted offer becomes a project with an order; the Monteur works on its job, Jonas leads the
-- project, Paula leads the project without an order.
do $$
declare
  v_offer uuid := public.create_offer('39400000-0000-4000-8000-000000000002', '39400000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Hofweg 1', '39400000-0000-4000-8000-000000000020', null, null, null, null);
  v_document uuid := gen_random_uuid();
  v_answer jsonb;
begin
  perform public.save_offer_content('39400000-0000-4000-8000-000000000002',
    '39400000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
      jsonb_build_object('kind', 'free', 'name', 'Montagepauschale', 'description', '', 'quantity', '1',
        'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000, 'priceQuantity', 1,
        'taxRateBasisPoints', 1900, 'amountCents', 80000, 'positionType', jsonb_build_object('kind', 'normal'))))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
  perform public.send_offer('39400000-0000-4000-8000-000000000002', '39400000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39400000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('39400000-0000-4000-8000-000000000002', '39400000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
    'unterschrift', '', '{}', '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
  v_answer := public.convert_offer_to_work('39400000-0000-4000-8000-000000000002',
    '39400000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'project', 'Heizung Hofweg 1');
  insert into ids values ('project', (v_answer ->> 'workId')::uuid);
end;
$$;

reset role;
insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
('39400000-0000-4000-8000-000000000040', '39400000-0000-4000-8000-000000000010', pg_temp.id('project'),
 'Heizkörper', 'EXTRA-1', '39400000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000040',
 '39400000-0000-4000-8000-000000000003', '39400000-0000-4000-8000-000000000001'),
('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000031',
 '39400000-0000-4000-8000-000000000003', '39400000-0000-4000-8000-000000000001');
set local role service_role;
select public.name_work_lead('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000001',
  pg_temp.id('project'), null, '39400000-0000-4000-8000-000000000004', null);
select public.name_work_lead('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000001',
  '39400000-0000-4000-8000-000000000030', null, '39400000-0000-4000-8000-000000000005', null);

-- The submission opens the Nachtrag „gemeldet“ in the same call, unpriced and open, with the field's
-- authorization and price basis on the Nachweis and no amount anywhere. A Nachweis on work without an
-- order opens none.
do $$
declare
  v_artifact uuid := gen_random_uuid();
  v_extra public.order_extras;
  v_change public.work_artifact_change_details;
begin
  insert into ids values ('artifact', v_artifact);
  perform pg_temp.submit(v_artifact, v_artifact, '39400000-0000-4000-8000-000000000040',
    jsonb_build_object('authorizationState', 'authorized', 'authorizedBy', 'Erika Musterfrau',
      'authorizationChannel', 'verbal', 'authorizedOn', '2037-03-01', 'priceBasis', 'agreed_price',
      'amountCents', 99900, 'priceStatus', 'agreed'));
  select * into v_extra from public.order_extras where work_artifact_id = v_artifact;
  if v_extra.id is null or v_extra.lead_state is distinct from 'reported' or v_extra.decision is distinct from 'open'
    or v_extra.price_status is distinct from 'unpriced' or v_extra.amount_cents is not null
    or v_extra.evidence_revision_id is distinct from v_artifact or v_extra.job_id is distinct from '39400000-0000-4000-8000-000000000040'
  then raise exception 'a submitted Nachweis on ordered work opens an unpriced Nachtrag „gemeldet“: %', to_jsonb(v_extra); end if;
  insert into ids values ('extra', v_extra.id);
  select * into v_change from public.work_artifact_change_details where revision_id = v_artifact;
  if v_change.authorization_state is distinct from 'authorized' or v_change.authorized_by is distinct from 'Erika Musterfrau'
    or v_change.authorization_channel is distinct from 'verbal' or v_change.authorized_on is distinct from '2037-03-01'
    or v_change.price_basis is distinct from 'agreed_price' then
    raise exception 'the field records who authorized it, how, when and the price basis: %', to_jsonb(v_change);
  end if;
  if (select count(*) from public.order_extra_events where order_extra_id = v_extra.id and event_type = 'reported'
      and amount_cents is null) is distinct from 1 then
    raise exception 'the submission writes one history entry „gemeldet“ without an amount';
  end if;

  v_artifact := gen_random_uuid();
  perform pg_temp.submit(v_artifact, v_artifact, '39400000-0000-4000-8000-000000000031', '{}');
  if exists (select 1 from public.order_extras where work_artifact_id = v_artifact) then
    raise exception 'a Nachweis on work without an order opens no Nachtrag';
  end if;
end;
$$;

-- A field worker, a lead and a member of another organization take no office step.
select pg_temp.expect_refusal('the Monteur prices', $$select pg_temp.decide('priced', null, 45000,
  '39400000-0000-4000-8000-000000000003')$$, 'not_authorized');
select pg_temp.expect_refusal('the Monteur releases', $$select pg_temp.decide('released', null, null,
  '39400000-0000-4000-8000-000000000003')$$, 'not_authorized');
select pg_temp.expect_refusal('the lead releases', $$select pg_temp.decide('released', null, null,
  '39400000-0000-4000-8000-000000000004')$$, 'not_authorized');
select pg_temp.expect_refusal('a foreign admin names the Nachtrag in their organization',
  $$select pg_temp.decide('released', null, null, '39400000-0000-4000-8000-000000000006', gen_random_uuid(),
    '39400000-0000-4000-8000-000000000011')$$, 'order_extra_not_found');
select pg_temp.expect_refusal('a foreign admin names the Nachtrag in its organization',
  $$select pg_temp.decide('released', null, null, '39400000-0000-4000-8000-000000000006')$$, 'not_authorized');

-- A lead of other work cannot confirm; the work's lead returns it with a reason, a new revision reports it
-- again, and the lead confirms it. Each step is one history entry.
select pg_temp.expect_refusal('a lead of another project confirms',
  $$select pg_temp.review('39400000-0000-4000-8000-000000000005', pg_temp.id('artifact'), 'internal_approved')$$,
  'work_artifact_not_authorized');
do $$
begin
  perform pg_temp.review('39400000-0000-4000-8000-000000000004', pg_temp.id('artifact'), 'correction_requested',
    'Bitte die Menge ergänzen');
  if (select lead_state from public.order_extras where id = pg_temp.id('extra')) is distinct from 'returned'
    or (select reason from public.order_extra_events where order_extra_id = pg_temp.id('extra')
      and event_type = 'returned') is distinct from 'Bitte die Menge ergänzen' then
    raise exception 'the lead returns the Nachtrag with a reason';
  end if;
  insert into ids values ('revision 2', gen_random_uuid());
  perform pg_temp.submit(pg_temp.id('artifact'), pg_temp.id('revision 2'), '39400000-0000-4000-8000-000000000040',
    '{"priceBasis": "time_and_material"}', (select version from public.work_artifacts where id = pg_temp.id('artifact')),
    pg_temp.id('artifact'));
  if (select lead_state from public.order_extras where id = pg_temp.id('extra')) is distinct from 'reported'
    or (select evidence_revision_id from public.order_extras where id = pg_temp.id('extra')) is distinct from pg_temp.id('revision 2')
  then raise exception 'a new revision reports the Nachtrag again'; end if;
  perform pg_temp.review('39400000-0000-4000-8000-000000000004', pg_temp.id('artifact'), 'internal_approved');
  if (select lead_state from public.order_extras where id = pg_temp.id('extra')) is distinct from 'confirmed'
    or (select array_agg(event_type::text order by created_at, id) from public.order_extra_events
      where order_extra_id = pg_temp.id('extra')) is distinct from array['reported', 'returned', 'reported', 'confirmed']
  then raise exception 'each lead step writes one history entry'; end if;
end;
$$;

-- The office's open set holds the unpriced Nachtrag, the release keeps it there as unpriced, a price
-- takes it out, a dispute brings it back, a decline takes it out. A step that changes nothing, a stale
-- version and a dispute without reason are refused; a repeated press answers its first step.
create function pg_temp.open_extras() returns jsonb language sql as $$
  select coalesce((select jsonb_agg(item -> 'price_status') from jsonb_array_elements(
    public.read_manager_attention_sets('39400000-0000-4000-8000-000000000010', 50) -> 'order_extras') item),
    '[]'::jsonb);
$$;
create temporary table replay_expectation (attempt_key uuid, version integer);

do $$
declare
  v_key uuid := gen_random_uuid();
  v_version integer;
begin
  if pg_temp.open_extras() is distinct from '["unpriced"]' then
    raise exception 'an unpriced Nachtrag is in the office''s Aufgaben: %', pg_temp.open_extras();
  end if;
  perform pg_temp.expect_refusal('a fresh office step without an expected version', format(
    $q$select public.decide_order_extra('39400000-0000-4000-8000-000000000010',
      '39400000-0000-4000-8000-000000000002', %L, null, gen_random_uuid(), 'released', null, null)$q$,
    pg_temp.id('extra')), 'order_extra_changed');
  perform pg_temp.decide('released', null, null, '39400000-0000-4000-8000-000000000002', v_key);
  v_version := (select version from public.order_extras where id = pg_temp.id('extra'));
  insert into replay_expectation values (v_key, v_version);
  if (public.decide_order_extra('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000002',
      pg_temp.id('extra'), v_version - 1, v_key, 'released', null, null) ->> 'replay')::boolean is not true
    or (select count(*) from public.order_extra_events where attempt_key = v_key
      and organization_id = '39400000-0000-4000-8000-000000000010') is distinct from 1
  then raise exception 'a repeated press answers its first step'; end if;
  if pg_temp.open_extras() is distinct from '["unpriced"]'
    or (select decision from public.order_extras where id = pg_temp.id('extra')) is distinct from 'released' then
    raise exception 'a released unpriced Nachtrag stays in Aufgaben as unpriced';
  end if;
  perform pg_temp.expect_refusal('a second release', $q$select pg_temp.decide('released')$q$, 'order_extra_unchanged');
  perform pg_temp.expect_refusal('a dispute without reason', $q$select pg_temp.decide('disputed', 'x')$q$, 'invalid_input');
  perform pg_temp.expect_refusal('a stale version', format($q$select public.decide_order_extra(
    '39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000002', %L, %s, gen_random_uuid(),
    'priced', null, 45000)$q$, pg_temp.id('extra'), v_version - 1), 'order_extra_changed');
  perform pg_temp.decide('priced', null, 45000);
  if pg_temp.open_extras() is distinct from '[]' then raise exception 'a priced Nachtrag leaves the office''s Aufgaben'; end if;
  perform pg_temp.decide('disputed', 'Kundin bestreitet den Umfang');
  if pg_temp.open_extras() is distinct from '["disputed"]'
    or (select amount_cents from public.order_extras where id = pg_temp.id('extra')) is distinct from 45000 then
    raise exception 'a disputed Nachtrag keeps its amount and returns to Aufgaben';
  end if;
  perform pg_temp.decide('agreed', null, 42000, '39400000-0000-4000-8000-000000000001');
  perform pg_temp.decide('disputed', 'Kundin bestreitet erneut');
  perform pg_temp.decide('declined', 'Nicht beauftragt');
  if pg_temp.open_extras() is distinct from '[]' then raise exception 'a declined Nachtrag leaves the office''s Aufgaben'; end if;
  if (select array_agg(event_type::text || ':' || coalesce(amount_cents::text, '-') order by created_at, id)
      from public.order_extra_events where order_extra_id = pg_temp.id('extra') and actor_id is distinct from '39400000-0000-4000-8000-000000000004'
        and event_type not in ('reported')) is distinct from array['released:-', 'priced:45000', 'disputed:45000', 'agreed:42000',
        'disputed:42000', 'declined:42000']
  then raise exception 'each office step writes one history entry with the state it left'; end if;
end;
$$;

-- The field's and the lead's read holds the lead's state and the office's decision only: no price status,
-- amount, price step or version. The office's holds the price and every step.
do $$
declare
  v_field jsonb := public.get_artifact_extra_state('39400000-0000-4000-8000-000000000010', pg_temp.id('artifact'));
  v_office jsonb := public.get_work_extras('39400000-0000-4000-8000-000000000010', 'job',
    '39400000-0000-4000-8000-000000000040', 50);
begin
  if v_field is distinct from '{"leadState": "confirmed", "decision": "declined", "returnReason": null}'::jsonb then
    raise exception 'a lead''s or worker''s read has no price: %', v_field;
  end if;
  if v_office -> 0 ->> 'priceStatus' is distinct from 'disputed'
    or (v_office -> 0 ->> 'amountCents')::bigint is distinct from 42000
    or jsonb_array_length(v_office -> 0 -> 'events') is distinct from 10 then
    raise exception 'the office reads the price and every step: %', v_office;
  end if;
  if public.get_work_extras('39400000-0000-4000-8000-000000000011', 'job',
      '39400000-0000-4000-8000-000000000040', 50) is distinct from '[]'
    or jsonb_array_length(public.get_work_extras('39400000-0000-4000-8000-000000000010', 'job',
      '39400000-0000-4000-8000-000000000040', 0) -> 0 -> 'events') is distinct from 1
    or public.get_artifact_extra_state('39400000-0000-4000-8000-000000000011', pg_temp.id('artifact')) is not null
  then raise exception 'a foreign organization reads no Nachtrag'; end if;
end;
$$;

-- A decided step never changes and no Nachtrag is deleted but with its organization.
reset role;
select pg_temp.expect_refusal('a step is edited', format(
  'update public.order_extra_events set reason = %L where order_extra_id = %L and event_type = %L',
  'geändert', pg_temp.id('extra'), 'declined'), 'event_ledger_history_immutable');
select pg_temp.expect_refusal('a step is deleted', format(
  'delete from public.order_extra_events where order_extra_id = %L', pg_temp.id('extra')),
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('a Nachtrag is deleted', format(
  'delete from public.order_extras where id = %L', pg_temp.id('extra')), 'order_extra_history_cannot_be_deleted');
select pg_temp.expect_refusal('a Nachtrag moves to other work', format(
  'update public.order_extras set job_id = %L where id = %L', '39400000-0000-4000-8000-000000000031',
  pg_temp.id('extra')), 'order_extra_identity_immutable');

-- The Monteur's internal draft of another Regie- oder Änderungsnachweis on the led job.
insert into ids values ('draft', gen_random_uuid());
select public.create_work_artifact_revision('39400000-0000-4000-8000-000000000010',
  '39400000-0000-4000-8000-000000000003', pg_temp.id('draft'), pg_temp.id('draft'), null,
  '39400000-0000-4000-8000-000000000040', null, 'change_work', 'internal_only', now(), 'Entwurf Leitung',
  '{"changeDescription": "Noch offen", "changeReason": "Noch offen", "requestedByContext": "Kundin"}',
  null, null, false, null, null);

-- A second draft that the Monteur voids before anyone submitted it.
insert into ids values ('voided draft', gen_random_uuid());
select public.create_work_artifact_revision('39400000-0000-4000-8000-000000000010',
  '39400000-0000-4000-8000-000000000003', pg_temp.id('voided draft'), pg_temp.id('voided draft'), null,
  '39400000-0000-4000-8000-000000000040', null, 'change_work', 'internal_only', now(), 'Verworfener Entwurf',
  '{"changeDescription": "Verworfen", "changeReason": "Verworfen", "requestedByContext": "Kundin"}',
  null, null, false, null, null);
select public.void_work_artifact('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000003',
  pg_temp.id('voided draft'), gen_random_uuid(),
  (select version from public.work_artifacts where id = pg_temp.id('voided draft')), 'Doppelt erfasst');

-- No signed-in role reads either table; the lead reads the submitted Nachweis of the work they lead
-- through the Data API, never a coworker's draft, also not once voided, and the lead of other work reads none.
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '39400000-0000-4000-8000-000000000004',
    'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('a signed-in member reads the Nachträge',
    'select * from public.order_extras', '42501');
  perform pg_temp.expect_refusal('a signed-in member reads their history',
    'select * from public.order_extra_events', '42501');
  if not exists (select 1 from public.work_artifacts where id = pg_temp.id('artifact')) then
    raise exception 'the project lead reads the Regie- oder Änderungsnachweis of their work';
  end if;
  if exists (select 1 from public.work_artifacts where id = pg_temp.id('draft')) then
    raise exception 'the project lead reads no coworker''s draft';
  end if;
  if exists (select 1 from public.work_artifacts where id = pg_temp.id('voided draft')) then
    raise exception 'the project lead reads no coworker''s draft voided before its submission';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', '39400000-0000-4000-8000-000000000005',
    'role', 'authenticated')::text, true);
  if exists (select 1 from public.work_artifacts where id = pg_temp.id('artifact')) then
    raise exception 'a lead of other work reads no Nachweis of this work';
  end if;
  execute 'reset role';
end;
$$;

-- A new revision is a new scope: its decision and price open again, and the earlier steps stay, also after
-- the job moved to a project without an order. Withdrawn from review or voided, the Nachtrag takes no office
-- step and leaves the office's Aufgaben.
update public.jobs set project_id = '39400000-0000-4000-8000-000000000030'
where id = '39400000-0000-4000-8000-000000000040' and organization_id = '39400000-0000-4000-8000-000000000010';
set local role service_role;
do $$
declare
  v_voided uuid := gen_random_uuid();
begin
  insert into ids values ('revision 3', gen_random_uuid());
  perform pg_temp.submit(pg_temp.id('artifact'), pg_temp.id('revision 3'), '39400000-0000-4000-8000-000000000040',
    '{}', (select version from public.work_artifacts where id = pg_temp.id('artifact')), pg_temp.id('revision 2'));
  if (select row(decision, price_status, amount_cents, lead_state)::text from public.order_extras
      where id = pg_temp.id('extra')) is distinct from '(open,unpriced,,reported)'
    or (select evidence_revision_id from public.order_extras where id = pg_temp.id('extra'))
      is distinct from pg_temp.id('revision 3')
    or pg_temp.open_extras() is distinct from '["unpriced"]'
    or not exists (select 1 from public.order_extra_events where order_extra_id = pg_temp.id('extra')
      and event_type = 'declined' and revision_id = pg_temp.id('revision 2'))
  then raise exception 'a new revision opens the decision and the price again and keeps the earlier steps'; end if;

  if (public.decide_order_extra('39400000-0000-4000-8000-000000000010',
      '39400000-0000-4000-8000-000000000002', pg_temp.id('extra'), null,
      (select attempt_key from replay_expectation), 'released', null, null) ->> 'version')::integer
      is distinct from (select version from replay_expectation)
    or (select count(*) from public.order_extra_events
      where organization_id = '39400000-0000-4000-8000-000000000010'
        and attempt_key = (select attempt_key from replay_expectation)) is distinct from 1 then
    raise exception 'a release replay after a new Nachweis revision returns its original version without another event';
  end if;

  perform public.record_work_artifact_action('39400000-0000-4000-8000-000000000010',
    '39400000-0000-4000-8000-000000000003', pg_temp.id('artifact'), pg_temp.id('revision 3'), gen_random_uuid(),
    (select version from public.work_artifacts where id = pg_temp.id('artifact')), 'review_withdrawn', null, null,
    null, null, null);
  if (select lead_state from public.order_extras where id = pg_temp.id('extra')) is distinct from 'withdrawn'
    or pg_temp.open_extras() is distinct from '[]' then
    raise exception 'a Nachweis withdrawn from review withdraws its Nachtrag from the office''s Aufgaben';
  end if;
  perform pg_temp.expect_refusal('a withdrawn Nachtrag is released', $q$select pg_temp.decide('released')$q$,
    'order_extra_withdrawn');

  -- The job is back on the ordered project, so a new Nachweis opens a Nachtrag.
  update public.jobs set project_id = pg_temp.id('project')
  where id = '39400000-0000-4000-8000-000000000040' and organization_id = '39400000-0000-4000-8000-000000000010';
  perform pg_temp.submit(v_voided, v_voided, '39400000-0000-4000-8000-000000000040', '{}');
  perform public.void_work_artifact('39400000-0000-4000-8000-000000000010', '39400000-0000-4000-8000-000000000002',
    v_voided, gen_random_uuid(), (select version from public.work_artifacts where id = v_voided),
    'Doppelt erfasst');
  if (select lead_state from public.order_extras where work_artifact_id = v_voided) is distinct from 'withdrawn'
    or (select reason from public.order_extra_events event join public.order_extras extra
        on extra.id = event.order_extra_id and extra.organization_id = event.organization_id
      where extra.work_artifact_id = v_voided and event.event_type = 'withdrawn'
        and event.organization_id = '39400000-0000-4000-8000-000000000010') is distinct from 'Doppelt erfasst'
  then raise exception 'a voided Nachweis withdraws its Nachtrag with the reason'; end if;
  insert into ids values ('submitted then voided', v_voided);
end;
$$;

-- A Nachweis voided after its submission stays readable for the lead of its work.
reset role;
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '39400000-0000-4000-8000-000000000004',
    'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if not exists (select 1 from public.work_artifacts where id = pg_temp.id('submitted then voided')) then
    raise exception 'the project lead reads a Regie- oder Änderungsnachweis voided after its submission';
  end if;
  execute 'reset role';
end;
$$;

-- Deleting an organization removes its Nachträge with their history.
delete from public.organizations where id = '39400000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.order_extras where organization_id = '39400000-0000-4000-8000-000000000010')
    or exists (select 1 from public.order_extra_events where organization_id = '39400000-0000-4000-8000-000000000010') then
    raise exception 'organization cascade left Nachtrag rows';
  end if;
end;
$$;

rollback;
