-- „Noch etwas anfordern“: the office asks the customer of a sent case for what is missing, and the answer lands in the
-- same case and the same Anfrage (migration 20271222120117_ask_a_customer_for_what_is_missing.sql). A link of one round
-- neither shows nor changes the other's, a sent case never looks unsent, and nothing a customer sent is lost.
-- photo_case_round_concurrency.sql proves two people at once.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', person.email, '', now(),
  '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Beispiel'), now(), now()
from (values
  ('12810000-0000-4000-8000-000000000001', 'round-admin@example.test', 'Erika'),
  ('12810000-0000-4000-8000-000000000002', 'round-buero@example.test', 'Max'),
  ('12810000-0000-4000-8000-000000000003', 'round-employee@example.test', 'Lena'),
  ('12810000-0000-4000-8000-000000000004', 'round-outsider@example.test', 'Otto'),
  ('12810000-0000-4000-8000-000000000005', 'round-unreleased@example.test', 'Ute')
) as person (id, email, first_name);
insert into public.organizations (id, name, admin_id, unique_code) values
('12810000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '12810000-0000-4000-8000-000000000001', 'RNDSQL'),
('12810000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '12810000-0000-4000-8000-000000000004', 'RNDSQO'),
('12810000-0000-4000-8000-000000000012', 'Haustechnik ohne Freigabe GmbH', '12810000-0000-4000-8000-000000000005', 'RNDSQU');
insert into public.organization_members (organization_id, user_id, role) values
('12810000-0000-4000-8000-000000000010', '12810000-0000-4000-8000-000000000002', 'buero'),
('12810000-0000-4000-8000-000000000010', '12810000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name) values
('12810000-0000-4000-8000-000000000301', '12810000-0000-4000-8000-000000000010', 'Rita Sommer');
insert into public.client_sites (id, organization_id, client_id, name) values
('12810000-0000-4000-8000-000000000303', '12810000-0000-4000-8000-000000000010', '12810000-0000-4000-8000-000000000301',
 'Musterweg 5');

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
create function pg_temp.expect(p_label text, p_found anyelement, p_wanted anyelement) returns void
language plpgsql as $$
begin
  if p_found is distinct from p_wanted then
    raise exception '%: found %, wanted %', p_label, p_found, p_wanted;
  end if;
end;
$$;

grant execute on function pg_temp.expect_refusal(text, text, text), pg_temp.expect(text, anyelement, anyelement)
  to service_role;

-- Grants: no client role reaches a round, the view or a function, and nobody deletes a round on its own.
do $$
declare
  v_role text;
  v_function text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_any_column_privilege(v_role, 'public.photo_case_rounds', 'SELECT,INSERT,UPDATE')
      or has_table_privilege(v_role, 'public.photo_case_rounds', 'SELECT,INSERT,UPDATE,DELETE')
      or has_any_column_privilege(v_role, 'public.photo_case_progress', 'SELECT') then
      raise exception '% reads or writes a further request', v_role;
    end if;
    foreach v_function in array array[
      'public.ask_photo_case_customer(uuid,uuid,uuid,uuid,text,uuid,text,text)',
      'public.open_photo_case_round(uuid,text)',
      'public.withdraw_photo_case_round(uuid,uuid,uuid,uuid)',
      'public.send_photo_case_round(uuid,text,uuid,text,uuid[])',
      'app_private.photo_link_state(public.photo_cases,text)',
      'app_private.add_photo_case_tokens(uuid,uuid,text,text,uuid)'
    ] loop
      if has_function_privilege(v_role, v_function, 'EXECUTE') then
        raise exception '% can execute %', v_role, v_function;
      end if;
    end loop;
  end loop;
  if has_table_privilege('service_role', 'public.photo_case_rounds', 'DELETE') then
    raise exception 'the server deletes a further request without its case';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.photo_case_rounds'::regclass) then
    raise exception 'photo_case_rounds runs without RLS';
  end if;
end;
$$;

set local role service_role;
insert into public.automation_releases (organization_id) values
('12810000-0000-4000-8000-000000000010'), ('12810000-0000-4000-8000-000000000011');

create function pg_temp.hash(p_name text) returns text language sql as $$
  select encode(extensions.digest(p_name, 'sha256'), 'hex');
$$;
-- A case by the name of its first link.
create function pg_temp.case_of(p_name text) returns uuid language sql as $$
  select token.case_id from public.photo_case_tokens token
  where token.organization_id = '12810000-0000-4000-8000-000000000010' and token.token_hash = pg_temp.hash(p_name);
$$;
create function pg_temp.request_of(p_name text) returns public.client_requests language sql as $$
  select request.* from public.client_requests request
  join public.photo_cases photo_case on photo_case.request_id = request.id
  where request.organization_id = '12810000-0000-4000-8000-000000000010' and photo_case.id = pg_temp.case_of(p_name);
$$;
create function pg_temp.progress(p_name text) returns public.photo_case_progress language sql as $$
  select progress.* from public.photo_case_progress progress
  where progress.organization_id = '12810000-0000-4000-8000-000000000010' and progress.id = pg_temp.case_of(p_name);
$$;
create function pg_temp.round_of(p_wanted text) returns public.photo_case_rounds language sql as $$
  select round.* from public.photo_case_rounds round
  where round.organization_id = '12810000-0000-4000-8000-000000000010' and round.wanted = p_wanted;
$$;
-- What the page behind a link shows: the server asks the function of the round the link was given for.
create function pg_temp.state_of(p_link text) returns text language sql as $$
  select coalesce(
    (select concat_ws(': ', opened.state, opened.wanted) from public.photo_case_tokens token
      cross join lateral public.open_photo_case_round(token.organization_id, token.token_hash) opened
      where token.organization_id = '12810000-0000-4000-8000-000000000010' and token.token_hash = pg_temp.hash(p_link)
        and token.round_id is not null),
    case when public.open_photo_case(pg_temp.hash(p_link)) then 'received' else 'ready' end);
$$;
create function pg_temp.photo_id(p_photo integer) returns uuid language sql as $$
  select ('12820000-0000-4000-8000-' || lpad(p_photo::text, 12, '0'))::uuid;
$$;
create function pg_temp.photo_path(p_name text, p_photo integer) returns text language sql as $$
  select '12810000-0000-4000-8000-000000000010/fotos/' || pg_temp.case_of(p_name) || '/'
    || pg_temp.photo_id(p_photo) || '.jpg';
$$;
create function pg_temp.store_photo(p_name text, p_link text, p_photo integer, p_slot text,
  p_topic text default 'nachgereicht', p_organization uuid default '12810000-0000-4000-8000-000000000010')
returns void language sql as $$
  select public.store_photo_case_file(p_organization, pg_temp.hash(p_link), pg_temp.photo_id(p_photo), p_topic, p_slot,
    'Foto', pg_temp.photo_path(p_name, p_photo), 1000);
$$;
-- The photos of a case as slot, number and whether they were sent.
create function pg_temp.photos(p_name text) returns text language sql as $$
  select string_agg(concat_ws(' ', file.title, right(file.id::text, 2), case when file.document_id is null then 'offen' end), ', '
    order by file.id)
  from public.photo_case_files file
  where file.organization_id = '12810000-0000-4000-8000-000000000010' and file.case_id = pg_temp.case_of(p_name);
$$;
create function pg_temp.is_queued(p_path text) returns boolean language sql as $$
  select exists (select 1 from public.storage_purge_queue queued
    where queued.organization_id = '12810000-0000-4000-8000-000000000010' and queued.storage_path = p_path);
$$;
create function pg_temp.create_case(p_name text, p_key uuid default gen_random_uuid()) returns void language sql as $$
  select public.create_photo_case('12810000-0000-4000-8000-000000000002', '12810000-0000-4000-8000-000000000010',
    p_key, 'Rita Sommer', null, pg_temp.hash(p_name), pg_temp.hash(p_name || '-code'));
$$;
create function pg_temp.send_first(p_name text) returns boolean language sql as $$
  select public.send_photo_case(pg_temp.hash(p_name), 'heizung', '{}', 'Heizung: Es bleibt kalt.', 'Es bleibt kalt.',
    null, 'Musterweg 5, 12345 Musterstadt');
$$;
create function pg_temp.ask(p_name text, p_link text, p_wanted text, p_replaces text default null,
  p_key uuid default gen_random_uuid(), p_actor uuid default '12810000-0000-4000-8000-000000000002',
  p_organization uuid default '12810000-0000-4000-8000-000000000010') returns void language sql as $$
  select public.ask_photo_case_customer(p_actor, p_organization, pg_temp.case_of(p_name), p_key, p_wanted,
    (pg_temp.round_of(p_replaces)).id, pg_temp.hash(p_link), pg_temp.hash(p_link || '-code'));
$$;
create function pg_temp.answer(p_link text, p_wanted text, p_answer text, p_photos integer[] default '{}',
  p_organization uuid default '12810000-0000-4000-8000-000000000010') returns boolean language sql as $$
  select public.send_photo_case_round(p_organization, pg_temp.hash(p_link), (pg_temp.round_of(p_wanted)).id, p_answer,
    array(select pg_temp.photo_id(photo) from unnest(p_photos) photo));
$$;
create function pg_temp.withdraw(p_name text, p_wanted text, p_actor uuid default '12810000-0000-4000-8000-000000000002',
  p_organization uuid default '12810000-0000-4000-8000-000000000010') returns void language sql as $$
  select public.withdraw_photo_case_round(p_actor, p_organization, pg_temp.case_of(p_name), (pg_temp.round_of(p_wanted)).id);
$$;

-- Nothing is asked for before the customer sent, without a text, or with one longer than the page shows.
select pg_temp.create_case('rita');
select pg_temp.expect_refusal('a further request on an unsent case',
  $sql$select pg_temp.ask('rita', 'zu-frueh', 'Typenschild')$sql$, 'photo_case_not_open');
select pg_temp.store_photo('rita', 'rita', 1, 'geraet', 'heizung');
select pg_temp.send_first('rita');
-- A tab answered B without the photo uploaded through A. A late retry through A must not replace C's photo.
savepoint discarded_photo;
select pg_temp.ask('rita', 'a', 'A');
select pg_temp.ask('rita', 'b', 'B', 'A');
select pg_temp.store_photo('rita', 'a', 2, 'eins');
select pg_temp.answer('b', 'B', 'Text aus dem anderen Tab');
select pg_temp.ask('rita', 'c', 'C');
select pg_temp.store_photo('rita', 'c', 3, 'eins');
select pg_temp.expect_refusal('a late registration of the photo discarded by B',
  $sql$select pg_temp.store_photo('rita', 'a', 2, 'eins')$sql$, 'photo_missing');
select pg_temp.expect('C keeps its own photo', pg_temp.photos('rita'), 'Foto 01, Foto 03 offen');
rollback to savepoint discarded_photo;

update public.photo_cases set link_opened_at = now() - interval '3 days', photos_at = now() - interval '3 days',
  received_at = now() - interval '3 days'
where organization_id = '12810000-0000-4000-8000-000000000010' and id = pg_temp.case_of('rita');
select pg_temp.expect_refusal('an empty request', $sql$select pg_temp.ask('rita', 'leer', '  ')$sql$, '23514');
select pg_temp.expect_refusal('a request that is too long',
  $sql$select pg_temp.ask('rita', 'lang', repeat('x', 501))$sql$, '23514');

-- Only Admin and Büro of the released organization ask and take back, and only for their own case.
create function pg_temp.expect_office_refusal(p_actor uuid, p_organization uuid, p_refusal text) returns void
language plpgsql as $$
begin
  perform pg_temp.expect_refusal(format('a further request by %s', p_actor), format(
    'select pg_temp.ask(''rita'', ''fremd'', ''Fremdes'', null, gen_random_uuid(), %L, %L)', p_actor, p_organization), p_refusal);
  perform pg_temp.expect_refusal(format('a withdrawal by %s', p_actor), format(
    'select pg_temp.withdraw(''rita'', ''Fremdes'', %L, %L)', p_actor, p_organization), p_refusal);
end;
$$;
select pg_temp.expect_office_refusal('12810000-0000-4000-8000-000000000003', '12810000-0000-4000-8000-000000000010', 'not_authorized');
select pg_temp.expect_office_refusal('12810000-0000-4000-8000-000000000004', '12810000-0000-4000-8000-000000000010', 'not_authorized');
select pg_temp.expect_office_refusal('12810000-0000-4000-8000-000000000005', '12810000-0000-4000-8000-000000000012', 'automation_not_released');
select pg_temp.expect_office_refusal('12810000-0000-4000-8000-000000000004', '12810000-0000-4000-8000-000000000011', 'photo_case_not_found');

-- Büro asks: the case waits for its customer again, although its own times and its Anfrage stay as they were.
select pg_temp.ask('rita', 'zweiter', ' Typenschild ', null, '12810000-0000-4000-8000-000000000101');
do $$
declare
  v_case public.photo_cases;
  v_progress public.photo_case_progress := pg_temp.progress('rita');
begin
  select photo_case.* into strict v_case from public.photo_cases photo_case
  where photo_case.organization_id = '12810000-0000-4000-8000-000000000010' and photo_case.id = pg_temp.case_of('rita');
  perform pg_temp.expect('the case keeps the times of its first sending',
    array[v_case.link_opened_at, v_case.photos_at, v_case.received_at],
    array_fill(now() - interval '3 days', array[3]));
  perform pg_temp.expect('the Anfrage stays open', (pg_temp.request_of('rita')).status::text, 'offen');
  perform pg_temp.expect('the case waits from the start again', num_nonnulls(v_progress.link_opened_at, v_progress.photos_at,
    v_progress.checked_at, v_progress.received_at), 0);
  perform pg_temp.expect('and still counts as sent', v_progress.sent_at, v_case.received_at);
  perform pg_temp.expect('since the office asked', v_progress.started_at, (pg_temp.round_of('Typenschild')).asked_at);
  perform pg_temp.expect('a reminder can become due', v_progress.request_open, true);
end;
$$;

-- A repeat after a lost answer is a further link for the same request, also when its page shows that request by now; the
-- same key never asks for something else.
select pg_temp.ask('rita', 'zweiter-wieder', ' Typenschild ', 'Typenschild', '12810000-0000-4000-8000-000000000101');
select pg_temp.expect('a repeat asks once', (select count(*) from public.photo_case_rounds
  where organization_id = '12810000-0000-4000-8000-000000000010'), 1::bigint);
select pg_temp.expect_refusal('the same key with another text', $sql$select pg_temp.ask('rita', 'anders', 'Anderes', null,
  '12810000-0000-4000-8000-000000000101')$sql$, 'attempt_changed');

-- The first round's link still says that everything arrived. The new one shows the request and notes its own opening.
select pg_temp.expect('the first link', pg_temp.state_of('rita'), 'received');
select pg_temp.expect('no opening is noted through the first link', (pg_temp.progress('rita')).link_opened_at, null);
select pg_temp.expect('the new link', pg_temp.state_of('zweiter'), 'asked: Typenschild');
select pg_temp.expect('the repeated link', pg_temp.state_of('zweiter-wieder'), 'asked: Typenschild');
select pg_temp.expect('the opening', (pg_temp.progress('rita')).link_opened_at, now());

-- No link does the other round's work.
select pg_temp.expect_refusal('the request through the first link', format(
  'select public.open_photo_case_round(%L, %L)', '12810000-0000-4000-8000-000000000010', pg_temp.hash('rita')), 'photo_link_invalid');
select pg_temp.expect_refusal('a further photo through the first link',
  $sql$select pg_temp.store_photo('rita', 'rita', 2, 'eins')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('an answer through the first link',
  $sql$select pg_temp.answer('rita', 'Typenschild', 'Hier')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a photo of the first round through the new link',
  $sql$select pg_temp.store_photo('rita', 'zweiter', 2, 'geraet', 'heizung')$sql$, 'photo_link_invalid');
select pg_temp.expect('a first sending through the new link changes nothing', pg_temp.send_first('zweiter'), true);
select public.remove_photo_case_file('12810000-0000-4000-8000-000000000010', pg_temp.hash('zweiter'), pg_temp.photo_id(1));
select pg_temp.expect('the new link takes no sent photo back', pg_temp.photos('rita'), 'Foto 01');

-- A link that is unknown, expired or a code, and one named for another organization, answers nothing.
create function pg_temp.expect_dead_link(p_label text, p_link text, p_organization uuid default '12810000-0000-4000-8000-000000000010')
returns void language plpgsql as $$
begin
  perform pg_temp.expect_refusal(p_label || ' answered', format(
    'select pg_temp.answer(%L, ''Typenschild'', ''Hier'', ''{}'', %L)', p_link, p_organization), 'photo_link_invalid');
  perform pg_temp.expect_refusal(p_label || ' opened', format(
    'select public.open_photo_case_round(%L, %L)', p_organization, pg_temp.hash(p_link)), 'photo_link_invalid');
  perform pg_temp.expect_refusal(p_label || ' stored a photo', format(
    'select pg_temp.store_photo(''rita'', %L, 2, ''eins'', ''nachgereicht'', %L)', p_link, p_organization), 'photo_link_invalid');
end;
$$;
select pg_temp.expect_dead_link('an unknown link', 'niemand');
select pg_temp.expect_dead_link('a code', 'zweiter-code');
select pg_temp.expect_dead_link('another organization', 'zweiter', '12810000-0000-4000-8000-000000000011');
reset role;
update public.photo_case_tokens set expires_at = now()
where organization_id = '12810000-0000-4000-8000-000000000010' and token_hash = pg_temp.hash('zweiter-wieder');
set local role service_role;
select pg_temp.expect_dead_link('an expired link', 'zweiter-wieder');

-- The request of another case is unknown to this one's link.
select pg_temp.create_case('jan', '12810000-0000-4000-8000-000000000102');
select pg_temp.send_first('jan');
select pg_temp.ask('jan', 'jan-zweiter', 'Absperrhahn');
select pg_temp.expect_refusal('a repeated creation while a further request is open',
  $sql$select pg_temp.create_case('jan-spaet', '12810000-0000-4000-8000-000000000102')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('an answer to another case''s request',
  $sql$select pg_temp.answer('zweiter', 'Absperrhahn', 'Hier')$sql$, 'photo_link_invalid');

-- A reminder counts from its own link and leaves the first round's time. A code opens what it was given for.
update public.photo_case_rounds set link_issued_at = now() - interval '3 days'
where organization_id = '12810000-0000-4000-8000-000000000010' and wanted = 'Typenschild';
update public.photo_cases set link_issued_at = now() - interval '4 days'
where organization_id = '12810000-0000-4000-8000-000000000010' and id = pg_temp.case_of('rita');
select public.issue_photo_case_link('12810000-0000-4000-8000-000000000002', '12810000-0000-4000-8000-000000000010',
  pg_temp.case_of('rita'), pg_temp.hash('erinnert'), pg_temp.hash('erinnert-code'));
select pg_temp.expect('the reminder counts from the new link', (pg_temp.progress('rita')).link_issued_at, now());
select pg_temp.expect('the first round keeps its link''s time', (select link_issued_at from public.photo_cases
  where organization_id = '12810000-0000-4000-8000-000000000010' and id = pg_temp.case_of('rita')), now() - interval '4 days');
select pg_temp.expect('the reminder''s link', pg_temp.state_of('erinnert'), 'asked: Typenschild');
select public.redeem_photo_case_code(pg_temp.hash('erinnert-code'), pg_temp.hash('aus-code'));
select pg_temp.expect('the code''s link', pg_temp.state_of('aus-code'), 'asked: Typenschild');
select public.redeem_photo_case_code(pg_temp.hash('rita-code'), pg_temp.hash('aus-erstem-code'));
select pg_temp.expect('a code of the first round', pg_temp.state_of('aus-erstem-code'), 'received');

-- Photos stand on the request, not on the first round, and a slot holds one until it is sent.
select pg_temp.store_photo('rita', 'zweiter', 2, 'eins');
select pg_temp.store_photo('rita', 'zweiter', 3, 'zwei');
select pg_temp.store_photo('rita', 'zweiter', 4, 'zwei');
select pg_temp.expect_refusal('another link cannot bring a replaced photo back',
  $sql$select pg_temp.store_photo('rita', 'erinnert', 3, 'zwei')$sql$, 'photo_missing');
select pg_temp.store_photo('rita', 'zweiter', 10, 'drei');
select public.remove_photo_case_file('12810000-0000-4000-8000-000000000010', pg_temp.hash('zweiter'), pg_temp.photo_id(10));
select pg_temp.expect_refusal('another link cannot bring a removed photo back',
  $sql$select pg_temp.store_photo('rita', 'erinnert', 10, 'drei')$sql$, 'photo_missing');
select public.remove_photo_case_file('12810000-0000-4000-8000-000000000010', pg_temp.hash('zweiter'), pg_temp.photo_id(11));
select pg_temp.expect_refusal('removal before registration protects the current photo of a further request',
  $sql$select pg_temp.store_photo('rita', 'zweiter', 11, 'eins')$sql$, 'photo_missing');
select pg_temp.expect('the photos before the answer', pg_temp.photos('rita'), 'Foto 01, Foto 02 offen, Foto 04 offen');
select pg_temp.expect('the opening names only the photos still waiting under the same lock',
  (select opened.photos from public.open_photo_case_round('12810000-0000-4000-8000-000000000010', pg_temp.hash('zweiter')) opened),
  jsonb_build_array(
    jsonb_build_object('id', pg_temp.photo_id(2), 'topic', 'nachgereicht', 'slot', 'eins'),
    jsonb_build_object('id', pg_temp.photo_id(4), 'topic', 'nachgereicht', 'slot', 'zwei')));
select pg_temp.expect('the replaced photo waits for the purge', pg_temp.is_queued(pg_temp.photo_path('rita', 3)), true);
select pg_temp.expect('photos came', (pg_temp.progress('rita')).photos_at, now());
select pg_temp.expect('the first round keeps its photos'' time', (select photos_at from public.photo_cases
  where organization_id = '12810000-0000-4000-8000-000000000010' and id = pg_temp.case_of('rita')), now() - interval '3 days');

-- An answer without anything, or with a photo that is gone, is refused and changes nothing.
select pg_temp.expect_refusal('an empty answer', $sql$select pg_temp.answer('zweiter', 'Typenschild', null)$sql$, 'photo_missing');
select pg_temp.expect_refusal('an answer with a photo that is gone',
  $sql$select pg_temp.answer('zweiter', 'Typenschild', 'Hier', '{2,3}')$sql$, 'photo_missing');
select pg_temp.expect('the request is still open', pg_temp.state_of('zweiter'), 'asked: Typenschild');

-- The answer goes to the same Anfrage, once: its text behind the description, its photos as documents.
select pg_temp.expect('the first answer', pg_temp.answer('zweiter', 'Typenschild', 'Es klebt unten.', '{2,4}'), false);
select pg_temp.expect('a repeat', pg_temp.answer('zweiter', 'Typenschild', 'Es klebt unten.', '{2,4}'), true);
select pg_temp.expect('a repeat through another link', pg_temp.answer('erinnert', 'Typenschild', 'Noch etwas'), true);
do $$
declare
  v_request public.client_requests := pg_temp.request_of('rita');
  v_round public.photo_case_rounds := pg_temp.round_of('Typenschild');
begin
  perform pg_temp.expect('the description', v_request.details, 'Es bleibt kalt.' || E'\n\n' || 'Nachgereicht am '
    || to_char(now() at time zone 'Europe/Berlin', 'DD.MM.YYYY') || E':\nEs klebt unten.');
  perform pg_temp.expect('the kept answer', v_round.answer, 'Es klebt unten.');
  perform pg_temp.expect('the photos', pg_temp.photos('rita'), 'Foto 01, Nachgereicht 1 02, Nachgereicht 2 04');
  perform pg_temp.expect('the documents of the Anfrage', (
    select string_agg(document.display_name, ', ' order by document.display_name) from public.documents document
    join public.document_links link on link.document_id = document.id and link.organization_id = document.organization_id
    where link.organization_id = '12810000-0000-4000-8000-000000000010' and link.request_id = v_request.id
  ), format('Foto zu %1$s.jpg, Nachgereicht 1 zu %1$s.jpg, Nachgereicht 2 zu %1$s.jpg', v_request.request_number));
  perform pg_temp.expect('the round of the photos', (select count(*) from public.photo_case_files file
    where file.organization_id = '12810000-0000-4000-8000-000000000010' and file.round_id = v_round.id), 2::bigint);
  perform pg_temp.expect('the history', (select count(*) from public.client_request_events event
    where event.organization_id = '12810000-0000-4000-8000-000000000010' and event.request_id = v_request.id
      and event.event_type = 'sent_by_customer' and event.created_by is null
      and event.event_payload ->> 'roundId' = v_round.id::text), 1::bigint);
  perform pg_temp.expect('the case is ready again', (pg_temp.progress('rita')).received_at, v_round.answered_at);
  perform pg_temp.expect('since its first sending', (pg_temp.progress('rita')).sent_at, now() - interval '3 days');
end;
$$;
select pg_temp.expect('the used link', pg_temp.state_of('zweiter'), 'received');
select pg_temp.expect_refusal('a photo through the used link',
  $sql$select pg_temp.store_photo('rita', 'zweiter', 5, 'drei')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a further link without anything open',
  $sql$select public.issue_photo_case_link('12810000-0000-4000-8000-000000000002', '12810000-0000-4000-8000-000000000010',
    pg_temp.case_of('rita'), pg_temp.hash('unnoetig'), pg_temp.hash('unnoetig-code'))$sql$, 'photo_case_received');
select pg_temp.expect_refusal('the repeated question after its answer', $sql$select pg_temp.ask('rita', 'spaet', ' Typenschild ',
  null, '12810000-0000-4000-8000-000000000101')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('taking back what was answered',
  $sql$select pg_temp.withdraw('rita', 'Typenschild')$sql$, 'photo_case_received');

-- A new request takes the place of the one the caller saw, and of no other.
select pg_temp.ask('rita', 'dritter', 'Zählerstand');
select pg_temp.expect_refusal('a second request beside the open one',
  $sql$select pg_temp.ask('rita', 'daneben', 'Heizkörper')$sql$, 'photo_case_changed');
select pg_temp.expect_refusal('a request in the place of an answered one',
  $sql$select pg_temp.ask('rita', 'daneben', 'Heizkörper', 'Typenschild')$sql$, 'photo_case_changed');
select pg_temp.expect_refusal('a repeated question while another one is open', $sql$select pg_temp.ask('rita', 'spaet',
  ' Typenschild ', null, '12810000-0000-4000-8000-000000000101')$sql$, 'photo_case_received');
select pg_temp.store_photo('rita', 'dritter', 6, 'eins');
select pg_temp.ask('rita', 'vierter', 'Heizkörper', 'Zählerstand');
select pg_temp.expect('the link of the replaced request', pg_temp.state_of('dritter'), 'asked: Heizkörper');
select pg_temp.expect_refusal('taking back the replaced request',
  $sql$select pg_temp.withdraw('rita', 'Zählerstand')$sql$, 'photo_case_changed');

-- The customer still answers the old one: it is kept under that request, and the new one stays open with its own photo.
select pg_temp.store_photo('rita', 'vierter', 9, 'zwei');
select pg_temp.expect('an answer to the replaced request', pg_temp.answer('dritter', 'Zählerstand', '4711', '{6}'), false);
select pg_temp.expect('its photo', (select file.round_id from public.photo_case_files file
  where file.organization_id = '12810000-0000-4000-8000-000000000010' and file.id = pg_temp.photo_id(6)),
  (pg_temp.round_of('Zählerstand')).id);
select pg_temp.expect('its photo has the next number, the newer request''s still waits', pg_temp.photos('rita'),
  'Foto 01, Nachgereicht 1 02, Nachgereicht 2 04, Nachgereicht 3 06, Foto 09 offen');
select pg_temp.expect('the exported documents identify the two answers without the file rows', (
  select array_agg(document.metadata ->> 'roundId' order by document.display_name)
  from public.documents document
  where document.organization_id = '12810000-0000-4000-8000-000000000010'
    and document.metadata ->> 'photoCaseId' = pg_temp.case_of('rita')::text
    and document.metadata ? 'roundId'
), array[(pg_temp.round_of('Typenschild')).id::text, (pg_temp.round_of('Typenschild')).id::text,
  (pg_temp.round_of('Zählerstand')).id::text]);
select pg_temp.expect('the answered link', pg_temp.state_of('dritter'), 'received');
select pg_temp.expect('the new link', pg_temp.state_of('vierter'), 'asked: Heizkörper');
select pg_temp.expect('something is still missing', (pg_temp.progress('rita')).received_at, null);
select pg_temp.expect('and its photo came', (pg_temp.progress('rita')).photos_at is not null, true);

-- A used link answers no later request, and no link an earlier one.
select pg_temp.expect_refusal('a later request through a used link',
  $sql$select pg_temp.answer('dritter', 'Heizkörper', 'Hier')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a later request through the first used link',
  $sql$select pg_temp.answer('zweiter', 'Heizkörper', 'Hier')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('an earlier request through a later link',
  $sql$select pg_temp.answer('vierter', 'Zählerstand', 'Hier')$sql$, 'photo_link_invalid');
select pg_temp.expect('the new request is untouched', pg_temp.state_of('vierter'), 'asked: Heizkörper');

-- Taken back: nothing is missing, and what was uploaded and never sent goes.
select pg_temp.store_photo('rita', 'vierter', 7, 'eins');
select pg_temp.withdraw('rita', 'Heizkörper');
select pg_temp.withdraw('rita', 'Heizkörper');
select pg_temp.expect('the unsent photo waits for the purge', pg_temp.is_queued(pg_temp.photo_path('rita', 7)), true);
select pg_temp.expect('the sent photos stay', pg_temp.photos('rita'),
  'Foto 01, Nachgereicht 1 02, Nachgereicht 2 04, Nachgereicht 3 06');
select pg_temp.expect('the link of the withdrawn request', pg_temp.state_of('vierter'), 'withdrawn');
select pg_temp.expect('the case is ready again', (pg_temp.progress('rita')).received_at is not null, true);
select pg_temp.expect_refusal('a photo for the withdrawn request',
  $sql$select pg_temp.store_photo('rita', 'vierter', 8, 'eins')$sql$, 'photo_case_withdrawn');
select pg_temp.expect_refusal('an answer to the withdrawn request',
  $sql$select pg_temp.answer('vierter', 'Heizkörper', 'Hier')$sql$, 'photo_case_withdrawn');
select pg_temp.expect('nothing of it reached the Anfrage', (pg_temp.request_of('rita')).details like '%Hier%', false);
-- The office asks again, perhaps because the withdrawn link went to the wrong person: that link neither shows nor takes
-- anything of the new request, and a repeated withdrawal does not touch it.
select pg_temp.ask('rita', 'fuenfter', 'Ganzer Raum');
select pg_temp.withdraw('rita', 'Heizkörper');
select pg_temp.expect('the withdrawn link stays withdrawn', pg_temp.state_of('vierter'), 'withdrawn');
select pg_temp.expect_refusal('a photo for the new request through the withdrawn link',
  $sql$select pg_temp.store_photo('rita', 'vierter', 8, 'eins')$sql$, 'photo_case_withdrawn');
select pg_temp.expect_refusal('an answer to the new request through the withdrawn link',
  $sql$select pg_temp.answer('vierter', 'Ganzer Raum', 'Hier')$sql$, 'photo_case_withdrawn');
select public.redeem_photo_case_code(pg_temp.hash('vierter-code'), pg_temp.hash('aus-altem-code'));
select pg_temp.expect('the withdrawn request''s code', pg_temp.state_of('aus-altem-code'), 'withdrawn');
select pg_temp.expect('the new link', pg_temp.state_of('fuenfter'), 'asked: Ganzer Raum');

-- A link follows its request through every replacement until that one is answered, and a photo the answer does not name
-- is not sent: it waits for the open request, and goes when none is open.
select pg_temp.ask('jan', 'jan-dritter', 'Seriennummer', 'Absperrhahn');
select pg_temp.ask('jan', 'jan-vierter', 'Kellertür', 'Seriennummer');
select pg_temp.store_photo('jan', 'jan-zweiter', 21, 'eins');
select pg_temp.store_photo('jan', 'jan-zweiter', 22, 'zwei');
select pg_temp.expect('a request between two others', pg_temp.answer('jan-zweiter', 'Seriennummer', 'A-17'), false);
select pg_temp.expect('no photo went with the words', pg_temp.photos('jan'), 'Foto 21 offen, Foto 22 offen');
-- The office cleared the number of the Anfrage: the answer arrives all the same.
update public.client_requests set request_number = null
where organization_id = '12810000-0000-4000-8000-000000000010' and id = (pg_temp.request_of('jan')).id;
select pg_temp.expect('the followed request', pg_temp.answer('jan-zweiter', 'Kellertür', null, '{21}'), false);
select pg_temp.expect('its repeat', pg_temp.answer('jan-zweiter', 'Kellertür', null, '{21}'), true);
select pg_temp.expect('the named photo alone was sent', pg_temp.photos('jan'), 'Nachgereicht 1 21');
select pg_temp.expect('its name without a number', (select document.display_name from public.documents document
  join public.photo_case_files file on file.document_id = document.id and file.organization_id = document.organization_id
  where file.organization_id = '12810000-0000-4000-8000-000000000010' and file.id = pg_temp.photo_id(21)), 'Nachgereicht 1.jpg');
select pg_temp.expect('the other one waits for the purge', pg_temp.is_queued(pg_temp.photo_path('jan', 22)), true);

-- A link that followed to a request ends with it when that one is taken back.
select pg_temp.ask('jan', 'jan-fuenfter', 'Lüftung');
select pg_temp.ask('jan', 'jan-sechster', 'Dachboden', 'Lüftung');
select pg_temp.expect('the link of the replaced request before', pg_temp.state_of('jan-fuenfter'), 'asked: Dachboden');
select pg_temp.store_photo('jan', 'jan-fuenfter', 23, 'eins');
select pg_temp.withdraw('jan', 'Dachboden');
select pg_temp.ask('jan', 'jan-siebter', 'Keller');
select pg_temp.store_photo('jan', 'jan-siebter', 24, 'eins');
select pg_temp.expect_refusal('a late registration through a link that followed the withdrawn request',
  $sql$select pg_temp.store_photo('jan', 'jan-fuenfter', 23, 'eins')$sql$, 'photo_case_withdrawn');
select pg_temp.expect('the new request keeps its photo after the retry', pg_temp.photos('jan'),
  'Nachgereicht 1 21, Foto 24 offen');
select pg_temp.expect('the link of the replaced request after', pg_temp.state_of('jan-fuenfter'), 'withdrawn');
select pg_temp.expect_refusal('an answer to the replaced request after the withdrawal',
  $sql$select pg_temp.answer('jan-fuenfter', 'Lüftung', 'Hier')$sql$, 'photo_case_withdrawn');
select pg_temp.expect('the newest link', pg_temp.state_of('jan-siebter'), 'asked: Keller');
select pg_temp.expect('a request that was answered before keeps its link''s state', pg_temp.state_of('jan-vierter'), 'received');

-- The deletion names how many answers its caller saw, and takes every round and photo along.
create function pg_temp.delete_case(p_name text, p_answers integer) returns void language sql as $$
  select public.delete_photo_case('12810000-0000-4000-8000-000000000002', '12810000-0000-4000-8000-000000000010',
    pg_temp.case_of(p_name), true, p_answers);
$$;
select pg_temp.expect_refusal('the deletion with an unread answer', $sql$select pg_temp.delete_case('rita', 1)$sql$, 'photo_case_has_request');
select pg_temp.expect_refusal('the deletion by a caller who does not say what it saw',
  $sql$select pg_temp.delete_case('rita', null)$sql$, 'photo_case_has_request');
reset role;
update public.documents set current_version_number = 2, category = 'report'
where organization_id = '12810000-0000-4000-8000-000000000010' and storage_path = pg_temp.photo_path('rita', 6);
set local role service_role;
select pg_temp.expect_refusal('the deletion with a later photo the office replaced',
  $sql$select pg_temp.delete_case('rita', 2)$sql$, 'photo_case_in_use');
reset role;
update public.documents set current_version_number = 1, category = 'photo'
where organization_id = '12810000-0000-4000-8000-000000000010' and storage_path = pg_temp.photo_path('rita', 6);
create temporary table deleted_case on commit drop as
select pg_temp.case_of('rita') as id, pg_temp.photo_path('rita', 6) as photo;
grant select on deleted_case to service_role;
set local role service_role;
select pg_temp.delete_case('rita', 2);
select pg_temp.expect('what the deleted case left', (select count(*) from (
  select case_id from public.photo_case_rounds where organization_id = '12810000-0000-4000-8000-000000000010'
  union all select case_id from public.photo_case_files where organization_id = '12810000-0000-4000-8000-000000000010'
  union all select case_id from public.photo_case_tokens where organization_id = '12810000-0000-4000-8000-000000000010'
) kept where kept.case_id = (select id from deleted_case)), 0::bigint);
select pg_temp.expect('no document of it is left', (select count(*) from public.documents document
  where document.organization_id = '12810000-0000-4000-8000-000000000010' and document.metadata ->> 'photoCaseId' = (select id::text from deleted_case)), 0::bigint);
select pg_temp.expect('a later photo waits for the purge', pg_temp.is_queued((select photo from deleted_case)), true);
select pg_temp.expect_refusal('the link of the deleted case', $sql$select pg_temp.state_of('fuenfter')$sql$, 'photo_link_invalid');

-- What the Anfrage became while the customer answered decides where the photos belong besides it. Every answer arrives.
create function pg_temp.answered_after(p_name text, p_decision text) returns text language plpgsql as $$
declare
  v_photo integer := ('x' || substr(md5(p_name), 1, 6))::bit(24)::integer;
begin
  perform pg_temp.create_case(p_name);
  perform pg_temp.send_first(p_name);
  perform pg_temp.ask(p_name, p_name || '-zweiter', p_name);
  update public.client_requests set client_id = '12810000-0000-4000-8000-000000000301'
  where organization_id = '12810000-0000-4000-8000-000000000010' and id = (pg_temp.request_of(p_name)).id;
  execute format(p_decision, (pg_temp.request_of(p_name)).id);
  perform pg_temp.expect(p_name || ': no reminder is due', (pg_temp.progress(p_name)).request_open, false);
  perform pg_temp.expect_refusal(p_name || ': another request',
    format('select pg_temp.ask(%1$L, ''nein'', ''Mehr'', %1$L)', p_name), 'photo_case_not_open');
  perform pg_temp.store_photo(p_name, p_name || '-zweiter', v_photo, 'eins');
  perform pg_temp.expect(p_name || ': the answer', pg_temp.answer(p_name || '-zweiter', p_name, null, array[v_photo]), false);
  perform pg_temp.expect(p_name || ': the case', (pg_temp.progress(p_name)).received_at, now());
  return (
    select concat_ws(' ', (pg_temp.request_of(p_name)).status::text, string_agg(case
      when link.request_id is not null then 'Anfrage' when link.job_id is not null then 'Auftrag'
      when link.project_id is not null then 'Projekt' when link.offer_id is not null then 'Angebot'
      when link.service_case_id is not null then 'Servicefall' end, '+' order by link.request_id nulls last))
    from public.photo_case_files file
    join public.document_links link on link.document_id = file.document_id and link.organization_id = file.organization_id
    where file.organization_id = '12810000-0000-4000-8000-000000000010' and file.id = pg_temp.photo_id(v_photo)
  );
end;
$$;
reset role;
insert into public.jobs (id, organization_id, client_id, title, created_by) values
('12810000-0000-4000-8000-000000000302', '12810000-0000-4000-8000-000000000010', '12810000-0000-4000-8000-000000000301',
 'Heizung prüfen', '12810000-0000-4000-8000-000000000001');
set local role service_role;
select pg_temp.expect('after the conversion into an Auftrag', pg_temp.answered_after('auftrag', $sql$
  select public.convert_client_request_to_job('12810000-0000-4000-8000-000000000010', '12810000-0000-4000-8000-000000000001',
    %L, '{"title": "Heizung", "job_number": "NACH-1", "client_id": "12810000-0000-4000-8000-000000000301"}',
    '{}', current_date, '{}', '[]', '{}', 'fingerprint', null, null, false, null, false)$sql$), 'umgewandelt Anfrage+Auftrag');
select pg_temp.expect('after it was added to work', pg_temp.answered_after('arbeit', $sql$
  select public.attach_client_request_to_work('12810000-0000-4000-8000-000000000010', '12810000-0000-4000-8000-000000000001',
    %L, '12810000-0000-4000-8000-000000000302', null, null, gen_random_uuid())$sql$), 'hinzugefuegt Anfrage+Auftrag');
-- A Servicefall takes no document of its Anfrage, neither of the first round nor of a later one.
select pg_temp.expect('after the conversion into a Servicefall', pg_temp.answered_after('servicefall', $sql$
  update public.client_requests set site_id = '12810000-0000-4000-8000-000000000303'
  where organization_id = '12810000-0000-4000-8000-000000000010' and id = %1$L;
  select public.create_service_case('12810000-0000-4000-8000-000000000010', gen_random_uuid(),
    jsonb_build_object('sourceRequestId', %1$L), '12810000-0000-4000-8000-000000000001', gen_random_uuid())$sql$), 'umgewandelt Anfrage');
select pg_temp.expect('after the closing', pg_temp.answered_after('geschlossen', $sql$
  select public.close_client_request('12810000-0000-4000-8000-000000000002', '12810000-0000-4000-8000-000000000010',
    %L, 'kein_bedarf', null)$sql$), 'geschlossen Anfrage');
select pg_temp.expect('the history of the Auftrag''s photo', (select count(*) from public.document_audit_events event
  where event.organization_id = '12810000-0000-4000-8000-000000000010' and event.event_type = 'linked'
    and event.event_payload ->> 'via' = 'photo_case' and event.actor_id is null), 2::bigint);

rollback;
