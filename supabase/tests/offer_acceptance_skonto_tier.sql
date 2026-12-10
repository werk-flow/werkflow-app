-- The Annahme records the „Skonto für Anzahlung“ tier the customer ticked:
-- required when the accepted revision has tiers, refused when it has none,
-- frozen with the Annahme and its history, and read as the work's terms; the
-- previous build's Annahme, through the functions it calls, records none
-- (migration 20271204110000_record_the_skonto_tier_with_the_annahme.sql).
-- „Keine Stufe angekreuzt“ records that the customer ticked none: the work
-- gets no Skonto für Anzahlung from it, and it stays told apart from an
-- Annahme recorded without a choice
-- (20271204120000_record_an_annahme_without_a_ticked_skonto_tier.sql).
begin;

-- Every later migration must replace the recorders, preserving named calls from older builds.
do $$
declare
  v_name text;
  v_count bigint;
  v_signatures text;
begin
  foreach v_name in array array['accept_offer', 'accept_offer_with_document', 'accept_offer_with_skonto_choice',
    'accept_offer_with_document_and_skonto_choice'] loop
    select count(*), string_agg(oid::regprocedure::text, ', ')
      into v_count, v_signatures from pg_catalog.pg_proc
    where proname = v_name and pronamespace = 'public'::regnamespace;
    if v_count is distinct from 1::bigint then
      raise exception '% must have exactly one public signature, found %: %', v_name, v_count, v_signatures;
    end if;
  end loop;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('82100000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'tier-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('82100000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'tier-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('82100000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'tier-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('82100000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'tier-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('82100000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Stufe', '82100000-0000-4000-8000-000000000001', 'OFFTIER'),
('82100000-0000-4000-8000-000000000011', 'Fremde Haustechnik Stufe', '82100000-0000-4000-8000-000000000004', 'OFFTIERO');
insert into public.organization_members (organization_id, user_id, role) values
('82100000-0000-4000-8000-000000000010', '82100000-0000-4000-8000-000000000002', 'buero'),
('82100000-0000-4000-8000-000000000010', '82100000-0000-4000-8000-000000000003', 'employee');

insert into public.clients (id, organization_id, name, client_type, address) values
('82100000-0000-4000-8000-000000000020', '82100000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
insert into public.client_sites (id, organization_id, client_id, name, street, postal_code, city) values
('82100000-0000-4000-8000-000000000030', '82100000-0000-4000-8000-000000000010',
 '82100000-0000-4000-8000-000000000020', 'Haus Lindenhof', 'Hofweg 1', '10117', 'Berlin');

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

-- 20 % Anzahlung gives 2 % Skonto, 50 % gives 5 %.
create function pg_temp.tiers() returns jsonb language sql as $$
  select '[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200},
    {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}]'::jsonb;
$$;
create function pg_temp.fifty() returns jsonb language sql as $$
  select '{"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}'::jsonb;
$$;
create function pg_temp.twenty() returns jsonb language sql as $$
  select '{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}'::jsonb;
$$;
grant execute on function pg_temp.tiers(), pg_temp.fifty(), pg_temp.twenty() to service_role, authenticated;

create function pg_temp.version(p_offer uuid) returns integer language sql as $$
  select version from public.offers where id = p_offer;
$$;
grant execute on function pg_temp.version(uuid) to service_role;

-- A draft with one priced Position of 1.000,00 € net at 19 % and p_tiers, sent by post today.
create function pg_temp.sent_offer(p_name text, p_tiers jsonb) returns uuid language plpgsql as $$
declare
  v_offer uuid := public.create_offer('82100000-0000-4000-8000-000000000002',
    '82100000-0000-4000-8000-000000000010', gen_random_uuid(), p_name, '82100000-0000-4000-8000-000000000020',
    '82100000-0000-4000-8000-000000000030', null, null, null);
  v_document uuid := gen_random_uuid();
begin
  perform public.update_offer('82100000-0000-4000-8000-000000000002', '82100000-0000-4000-8000-000000000010',
    v_offer, pg_temp.version(v_offer), gen_random_uuid(), p_name, '82100000-0000-4000-8000-000000000030', null,
    null, (now() at time zone 'Europe/Berlin')::date + 30, '', '', '82100000-0000-4000-8000-000000000002',
    p_tiers);
  perform public.save_offer_content('82100000-0000-4000-8000-000000000002',
    '82100000-0000-4000-8000-000000000010', v_offer,
    (select content_version from public.offers where id = v_offer), gen_random_uuid(),
    '[{"title": "Montage", "netCents": 100000, "positions": [{"kind": "free", "name": "Montagepauschale",
      "description": "", "quantity": "1", "unit": "piece", "unitLabel": "Stk.", "unitPriceCents": 100000,
      "priceQuantity": 1, "taxRateBasisPoints": 1900, "amountCents": 100000,
      "positionType": {"kind": "normal"}}]}]'::jsonb,
    '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000, "positionTypes": true}');
  perform public.send_offer('82100000-0000-4000-8000-000000000002', '82100000-0000-4000-8000-000000000010',
    v_offer, pg_temp.version(v_offer), (select content_version from public.offers where id = v_offer),
    gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date, 'Hausverwaltung Lindenhof GmbH',
    'Hofweg 1, 10117 Berlin', '{"positionTypes": true, "adjustments": true, "skontoTiers": true}', v_document,
    '82100000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot ' || v_document || '.pdf',
    2048, repeat('c', 64));
  insert into ids values (p_name, v_offer);
  return v_offer;
end;
$$;
grant execute on function pg_temp.sent_offer(text, jsonb) to service_role;

-- The office's Annahme of revision 1 with p_choice, as p_actor in p_organization.
create function pg_temp.accept(p_offer uuid, p_choice jsonb,
  p_actor uuid default '82100000-0000-4000-8000-000000000002',
  p_organization uuid default '82100000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.accept_offer_with_document_and_skonto_choice(p_actor, p_organization, p_offer,
    pg_temp.version(p_offer), gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
    'unterschrift', '', '{}', '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}', null, p_choice);
$$;
grant execute on function pg_temp.accept(uuid, jsonb, uuid, uuid) to service_role;

-- The previous build's Annahme, by name through its unchanged function, which takes no choice.
create function pg_temp.older_accept(p_offer uuid) returns jsonb language sql as $$
  select public.accept_offer_with_document(p_actor_id => '82100000-0000-4000-8000-000000000002',
    p_organization_id => '82100000-0000-4000-8000-000000000010', p_offer_id => p_offer,
    p_expected_version => pg_temp.version(p_offer), p_attempt_key => gen_random_uuid(), p_revision => 1,
    p_accepted_by_name => 'Erika Musterfrau', p_accepted_on => (now() at time zone 'Europe/Berlin')::date,
    p_channel => 'unterschrift', p_note => '', p_chosen_options => '{}',
    p_totals => '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}', p_document => null);
$$;
grant execute on function pg_temp.older_accept(uuid) to service_role;

-- An older caller of accept_offer itself, which takes no choice either.
create function pg_temp.oldest_accept(p_offer uuid) returns jsonb language sql as $$
  select public.accept_offer('82100000-0000-4000-8000-000000000002', '82100000-0000-4000-8000-000000000010',
    p_offer, pg_temp.version(p_offer), gen_random_uuid(), 1, 'Erika Musterfrau',
    (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '', '{}',
    '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}');
$$;
grant execute on function pg_temp.oldest_accept(uuid) to service_role;

create function pg_temp.recorded_tier(p_offer uuid) returns jsonb language sql as $$
  select skonto_tier from public.offer_acceptances where offer_id = p_offer order by created_at desc limit 1;
$$;
grant execute on function pg_temp.recorded_tier(uuid) to service_role;

create function pg_temp.convert(p_offer uuid) returns uuid language sql as $$
  select (public.convert_offer_to_work('82100000-0000-4000-8000-000000000002',
    '82100000-0000-4000-8000-000000000010', p_offer, pg_temp.version(p_offer), gen_random_uuid(), 'job',
    'Heizung Hofweg 1') ->> 'workId')::uuid;
$$;
grant execute on function pg_temp.convert(uuid) to service_role;

create function pg_temp.work_orders(p_job uuid,
  p_organization uuid default '82100000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.get_work_skonto_terms(p_organization, 'job', p_job) -> 'orders';
$$;
grant execute on function pg_temp.work_orders(uuid, uuid) to service_role;

set local role service_role;
select pg_temp.sent_offer('tiered', pg_temp.tiers());
select pg_temp.sent_offer('plain', '[]');
select pg_temp.sent_offer('older', pg_temp.tiers());
select pg_temp.sent_offer('oldest', pg_temp.tiers());
select pg_temp.sent_offer('corrected', pg_temp.tiers());
select pg_temp.sent_offer('none ticked', pg_temp.tiers());

-- A revision with tiers refuses an Annahme without one, a tier it does not offer, a tier together
-- with „none ticked“, and a choice of another shape; nothing is recorded.
select pg_temp.expect_refusal(format('the Annahme of a revision with tiers with the choice %s', bad.choice),
  format('select pg_temp.accept(%L, %L)', pg_temp.id('tiered'), bad.choice), 'invalid_input')
from (values
  ('{"tier": null}'),
  ('{"tier": {"prepaymentShareBasisPoints": 3000, "skontoBasisPoints": 300}}'),
  ('{"tier": {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 200}}'),
  ('{"tier": {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500, "chosen": true}}'),
  ('{"tier": {"prepaymentShareBasisPoints": "5000", "skontoBasisPoints": 500}}'),
  ('{"tier": [5000, 500]}'),
  ('{"tier": {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}, "note": ""}'),
  ('{"tier": null, "noneTicked": false}'),
  ('{"tier": {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}, "noneTicked": true}'),
  ('{"noneTicked": true}'),
  ('{"tier": null, "noneTicked": "true"}'),
  ('{"tier": null, "noneTicked": null}'),
  ('{"tier": null, "noneTicked": true, "note": ""}'),
  ('{}'),
  ('[]'),
  ('"5000"')
) bad (choice);
do $$
begin
  if exists (select 1 from public.offer_acceptances where offer_id = pg_temp.id('tiered'))
    or (select status from public.offers where id = pg_temp.id('tiered')) is distinct from 'gesendet' then
    raise exception 'a refused Annahme of a revision with tiers left a trace';
  end if;
end;
$$;

-- A revision without tiers refuses any tier, and „none ticked“, which it offered nothing to tick.
select pg_temp.expect_refusal('the Annahme of a revision without tiers with a tier',
  format('select pg_temp.accept(%L, %L)', pg_temp.id('plain'), jsonb_build_object('tier', pg_temp.twenty())),
  'invalid_input');
select pg_temp.expect_refusal('the Annahme of a revision without tiers with none ticked',
  format('select pg_temp.accept(%L, %L)', pg_temp.id('plain'), '{"tier": null, "noneTicked": true}'),
  'invalid_input');

-- Only Admin and Büro of the offer's organization record an Annahme with a tier.
select pg_temp.expect_refusal('an employee''s Annahme with a tier',
  format('select pg_temp.accept(%L, %L, ''82100000-0000-4000-8000-000000000003'')', pg_temp.id('tiered'),
    jsonb_build_object('tier', pg_temp.fifty())), 'not_authorized');
select pg_temp.expect_refusal('another organization''s Annahme with a tier',
  format('select pg_temp.accept(%L, %L, ''82100000-0000-4000-8000-000000000004'',
    ''82100000-0000-4000-8000-000000000011'')', pg_temp.id('tiered'), jsonb_build_object('tier', pg_temp.fifty())),
  'offer_not_found');
select pg_temp.expect_refusal('an employee''s Annahme with none ticked',
  format('select pg_temp.accept(%L, %L, ''82100000-0000-4000-8000-000000000003'')', pg_temp.id('none ticked'),
    '{"tier": null, "noneTicked": true}'), 'not_authorized');
select pg_temp.expect_refusal('another organization''s Annahme with none ticked',
  format('select pg_temp.accept(%L, %L, ''82100000-0000-4000-8000-000000000004'',
    ''82100000-0000-4000-8000-000000000011'')', pg_temp.id('none ticked'), '{"tier": null, "noneTicked": true}'),
  'offer_not_found');

-- The ticked tier is recorded with the Annahme, named by its history and read by the offer page;
-- a revision without tiers records none.
do $$
declare
  v_answer jsonb := pg_temp.accept(pg_temp.id('tiered'), jsonb_build_object('tier', pg_temp.fifty()));
  v_event public.offer_events;
begin
  select * into v_event from public.offer_events
  where offer_id = pg_temp.id('tiered') and event_type = 'accepted';
  if pg_temp.recorded_tier(pg_temp.id('tiered')) is distinct from pg_temp.fifty()
    or v_event.payload -> 'skontoTier' is distinct from pg_temp.fifty()
    or public.get_offer_decisions('82100000-0000-4000-8000-000000000010', pg_temp.id('tiered'))
      #> '{acceptances,0,skontoTier}' is distinct from pg_temp.fifty() then
    raise exception 'the Annahme % recorded the tier % with the history %', v_answer,
      pg_temp.recorded_tier(pg_temp.id('tiered')), v_event.payload;
  end if;
  perform pg_temp.accept(pg_temp.id('plain'), '{"tier": null}');
  select * into v_event from public.offer_events
  where offer_id = pg_temp.id('plain') and event_type = 'accepted';
  if (select status from public.offers where id = pg_temp.id('plain')) is distinct from 'angenommen'
    or pg_temp.recorded_tier(pg_temp.id('plain')) is not null
    or v_event.payload -> 'skontoTier' is distinct from 'null'::jsonb then
    raise exception 'the Annahme of a revision without tiers recorded the tier %',
      pg_temp.recorded_tier(pg_temp.id('plain'));
  end if;
end;
$$;

-- „Keine Stufe angekreuzt“ records the Annahme of a revision with tiers without a tier, marked as
-- none ticked in the row, its history and the offer page; a ticked tier and a revision without
-- tiers are not marked.
do $$
declare
  v_answer jsonb := pg_temp.accept(pg_temp.id('none ticked'), '{"tier": null, "noneTicked": true}');
  v_event public.offer_events;
  v_marked jsonb := (select jsonb_object_agg(offer.name, acceptance.skonto_none_ticked)
    from ids offer join public.offer_acceptances acceptance on acceptance.offer_id = offer.id);
begin
  select * into v_event from public.offer_events
  where offer_id = pg_temp.id('none ticked') and event_type = 'accepted';
  if (select status from public.offers where id = pg_temp.id('none ticked')) is distinct from 'angenommen'
    or pg_temp.recorded_tier(pg_temp.id('none ticked')) is not null
    or v_event.payload -> 'skontoTier' is distinct from 'null'::jsonb
    or v_event.payload -> 'skontoNoneTicked' is distinct from 'true'::jsonb
    or public.get_offer_decisions('82100000-0000-4000-8000-000000000010', pg_temp.id('none ticked'))
      #> '{acceptances,0,skontoNoneTicked}' is distinct from 'true'::jsonb
    or public.get_offer_decisions('82100000-0000-4000-8000-000000000010', pg_temp.id('tiered'))
      #> '{acceptances,0,skontoNoneTicked}' is distinct from 'false'::jsonb
    or v_marked is distinct from '{"none ticked": true, "tiered": false, "plain": false}'::jsonb then
    raise exception 'the Annahme % with none ticked recorded % with the history %, and the marks %', v_answer,
      pg_temp.recorded_tier(pg_temp.id('none ticked')), v_event.payload, v_marked;
  end if;
end;
$$;

-- Both recorders replay the same request and refuse a different tier under its key.
do $$
declare
  v_function text;
  v_offer uuid;
  v_version integer;
  v_key uuid;
  v_document_id uuid := gen_random_uuid();
  v_document jsonb;
  v_statement text;
  v_first jsonb;
  v_replay jsonb;
  v_refused boolean;
begin
  v_document := jsonb_build_object('documentId', v_document_id, 'fileName', 'Annahme Stufe.pdf',
    'storagePath', '82100000-0000-4000-8000-000000000010/' || v_document_id || '/Annahme.pdf',
    'mimeType', 'application/pdf', 'sizeBytes', 2048);
  foreach v_function in array array['accept_offer_with_skonto_choice',
    'accept_offer_with_document_and_skonto_choice'] loop
    v_offer := pg_temp.sent_offer(v_function, pg_temp.tiers());
    v_version := pg_temp.version(v_offer);
    v_key := gen_random_uuid();
    v_statement := format($call$select public.%I('82100000-0000-4000-8000-000000000002',
      '82100000-0000-4000-8000-000000000010', $1, $2, $3, 1, 'Erika Musterfrau',
      (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '', '{}',
      '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}', %s$4)$call$,
      v_function, case when v_function = 'accept_offer_with_document_and_skonto_choice' then '$5, ' else '' end);
    execute v_statement into v_first
      using v_offer, v_version, v_key, jsonb_build_object('tier', pg_temp.fifty()), v_document;
    execute v_statement into v_replay
      using v_offer, v_version, v_key, jsonb_build_object('tier', pg_temp.fifty()), v_document;
    if v_first ->> 'replay' is distinct from 'false'
      or v_replay ->> 'replay' is distinct from 'true'
      or v_first - 'replay' is distinct from v_replay - 'replay'
      or (select count(*) from public.offer_acceptances where offer_id = v_offer) <> 1
      or (select count(*) from public.offer_events where offer_id = v_offer and event_type = 'accepted') <> 1
    then
      raise exception '% did not replay the first Annahme exactly once', v_function;
    end if;
    v_refused := false;
    begin
      execute v_statement using v_offer, v_version, v_key,
        jsonb_build_object('tier', pg_temp.twenty()), v_document;
    exception when raise_exception then
      if sqlerrm is distinct from 'attempt_changed' then raise; end if;
      v_refused := true;
    end;
    if not v_refused or pg_temp.recorded_tier(v_offer) is distinct from pg_temp.fifty() then
      raise exception '% accepted a changed tier under the same key', v_function;
    end if;
  end loop;
  if (select count(*) from public.documents where id = v_document_id) <> 1
    or (select count(*) from public.offer_acceptance_documents where document_id = v_document_id) <> 1 then
    raise exception 'the repeated Annahme did not keep exactly one attached document';
  end if;
end;
$$;

-- The previous build's Annahme, which offered no choice, records no tier and is not marked as none
-- ticked, also for a revision with tiers, through accept_offer_with_document and through accept_offer
-- alike.
do $$
declare
  v_offer text;
begin
  perform pg_temp.older_accept(pg_temp.id('older'));
  perform pg_temp.oldest_accept(pg_temp.id('oldest'));
  foreach v_offer in array array['older', 'oldest'] loop
    if (select status from public.offers where id = pg_temp.id(v_offer)) is distinct from 'angenommen'
      or (select count(*) from public.offer_acceptances where offer_id = pg_temp.id(v_offer))
        is distinct from 1::bigint
      or pg_temp.recorded_tier(pg_temp.id(v_offer)) is not null
      or (select skonto_none_ticked from public.offer_acceptances where offer_id = pg_temp.id(v_offer)) then
      raise exception 'the previous build''s Annahme of % recorded the tier % or none ticked', v_offer,
        pg_temp.recorded_tier(pg_temp.id(v_offer));
    end if;
  end loop;
end;
$$;

-- A mistaken tier is corrected by a new Annahme after the withdrawal; the first keeps its tier.
select pg_temp.accept(pg_temp.id('corrected'), jsonb_build_object('tier', pg_temp.twenty()));
select public.withdraw_offer_acceptance('82100000-0000-4000-8000-000000000002',
  '82100000-0000-4000-8000-000000000010', pg_temp.id('corrected'), pg_temp.version(pg_temp.id('corrected')),
  gen_random_uuid(), 'Falsche Stufe erfasst');
select pg_temp.accept(pg_temp.id('corrected'), jsonb_build_object('tier', pg_temp.fifty()));
do $$
declare
  -- One transaction gives both Annahmen the same created_at, so the withdrawal tells them apart.
  v_tiers jsonb := (select jsonb_agg(acceptance.skonto_tier order by withdrawal.id is null)
    from public.offer_acceptances acceptance
    left join public.offer_acceptance_withdrawals withdrawal on withdrawal.acceptance_id = acceptance.id
    where acceptance.offer_id = pg_temp.id('corrected'));
begin
  if v_tiers is distinct from jsonb_build_array(pg_temp.twenty(), pg_temp.fifty())
    or public.get_offer_decisions('82100000-0000-4000-8000-000000000010', pg_temp.id('corrected'))
      #> '{acceptances,0,skontoTier}' is distinct from pg_temp.fifty() then
    raise exception 'the corrected Annahmen hold the tiers %', v_tiers;
  end if;
end;
$$;

-- The recorded tier never changes: the server role holds no update grant, and the ledger guard
-- refuses the owner too.
select pg_temp.expect_refusal('the server role changes the ticked tier',
  format('update public.offer_acceptances set skonto_tier = %L where offer_id = %L', pg_temp.twenty(),
    pg_temp.id('tiered')), '42501');
reset role;
select pg_temp.expect_refusal('the owner changes the ticked tier',
  format('update public.offer_acceptances set skonto_tier = %L where offer_id = %L', pg_temp.twenty(),
    pg_temp.id('tiered')), 'event_ledger_history_immutable');
select pg_temp.expect_refusal('the owner marks a ticked tier as none ticked',
  format('update public.offer_acceptances set skonto_tier = null, skonto_none_ticked = true where offer_id = %L',
    pg_temp.id('tiered')), 'event_ledger_history_immutable');
select pg_temp.expect_refusal('the owner deletes an Annahme with a tier',
  format('delete from public.offer_acceptances where offer_id = %L', pg_temp.id('tiered')),
  'event_ledger_history_immutable');
-- The checks hold for every writer: a tier of another shape is refused, and so is a tier marked as
-- none ticked.
select pg_temp.expect_refusal('an owner''s insert of a tier of another shape',
  format($statement$insert into public.offer_acceptances (organization_id, offer_id, revision, accepted_by_name,
    accepted_on, channel, scope, net_cents, tax_cents, gross_cents, skonto_tier)
    values ('82100000-0000-4000-8000-000000000010', %L, 1, 'Erika Musterfrau', current_date, 'email', '[]',
      0, 0, 0, '{"prepaymentShareBasisPoints": 0, "skontoBasisPoints": 500}')$statement$, pg_temp.id('tiered')),
  '23514');
select pg_temp.expect_refusal('an owner''s insert of a tier marked as none ticked',
  format($statement$insert into public.offer_acceptances (organization_id, offer_id, revision, accepted_by_name,
    accepted_on, channel, scope, net_cents, tax_cents, gross_cents, skonto_tier, skonto_none_ticked)
    values ('82100000-0000-4000-8000-000000000010', %L, 1, 'Erika Musterfrau', current_date, 'email', '[]',
      0, 0, 0, '{"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}', true)$statement$,
    pg_temp.id('tiered')),
  '23514');
set local role service_role;

-- The work's terms are the order's ticked tier alone, named as ticked; the previous build's
-- Annahme, which recorded no choice, leaves the revision's tiers and names none; an Annahme with
-- none ticked leaves no tier, so the work gets no Skonto für Anzahlung.
insert into ids values ('tiered job', pg_temp.convert(pg_temp.id('tiered')));
insert into ids values ('older job', pg_temp.convert(pg_temp.id('older')));
insert into ids values ('none ticked job', pg_temp.convert(pg_temp.id('none ticked')));
do $$
begin
  if pg_temp.work_orders(pg_temp.id('tiered job')) is distinct from jsonb_build_array(jsonb_build_object(
      'tiers', jsonb_build_array(pg_temp.fifty()), 'chosenTier', pg_temp.fifty()))
    or pg_temp.work_orders(pg_temp.id('older job'))
      is distinct from jsonb_build_array(jsonb_build_object('tiers', pg_temp.tiers(), 'chosenTier', null))
    or pg_temp.work_orders(pg_temp.id('none ticked job'))
      is distinct from jsonb_build_array(jsonb_build_object('tiers', '[]'::jsonb, 'chosenTier', null))
    or pg_temp.work_orders(pg_temp.id('tiered job'), '82100000-0000-4000-8000-000000000011') is not null then
    raise exception 'the work''s orders read %, %, % and another organization %',
      pg_temp.work_orders(pg_temp.id('tiered job')), pg_temp.work_orders(pg_temp.id('older job')),
      pg_temp.work_orders(pg_temp.id('none ticked job')),
      pg_temp.work_orders(pg_temp.id('tiered job'), '82100000-0000-4000-8000-000000000011');
  end if;
end;
$$;
reset role;

-- A field worker reads no Annahme and runs no recorder or reader; no client role does.
select set_config('request.jwt.claims',
  json_build_object('sub', '82100000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select pg_temp.expect_refusal('the employee''s Annahme read', 'select skonto_tier from public.offer_acceptances',
  '42501');
select pg_temp.expect_refusal('the employee''s Annahme',
  format($statement$select public.accept_offer_with_skonto_choice('82100000-0000-4000-8000-000000000003',
    '82100000-0000-4000-8000-000000000010', %L, 1, gen_random_uuid(), 1, 'Erika Musterfrau', current_date,
    'unterschrift', '', '{}', '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}',
    '{"tier": null}')$statement$, pg_temp.id('corrected')), '42501');
reset role;
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_column_privilege(v_role, 'public.offer_acceptances', 'skonto_tier', 'SELECT')
      or has_column_privilege(v_role, 'public.offer_acceptances', 'skonto_none_ticked', 'SELECT')
      or has_function_privilege(v_role,
        'public.accept_offer(uuid,uuid,uuid,integer,uuid,integer,text,date,text,text,text[],jsonb)', 'EXECUTE')
      or has_function_privilege(v_role,
        'public.accept_offer_with_skonto_choice(uuid,uuid,uuid,integer,uuid,integer,text,date,text,text,text[],jsonb,jsonb)',
        'EXECUTE')
      or has_function_privilege(v_role,
        'public.accept_offer_with_document(uuid,uuid,uuid,integer,uuid,integer,text,date,text,text,text[],jsonb,jsonb)',
        'EXECUTE')
      or has_function_privilege(v_role,
        'public.accept_offer_with_document_and_skonto_choice(uuid,uuid,uuid,integer,uuid,integer,text,date,text,text,text[],jsonb,jsonb,jsonb)',
        'EXECUTE')
      or has_function_privilege(v_role, 'public.get_work_skonto_terms(uuid,text,uuid)', 'EXECUTE') then
      raise exception '% reads a ticked tier or runs its functions', v_role;
    end if;
  end loop;
end;
$$;

rollback;
