-- „Fotos vor der Fahrt“: Admin and Büro of a released organization create a customer's case, issue further
-- links and delete a case without an Anfrage. Links and codes are stored as hashes only, and no client role
-- reads them (migration 20271222120040_collect_photos_of_a_customer_before_the_visit.sql). The customer opens the
-- case with the link or a code and sends it once, which makes one Anfrage; every link that opens nothing is
-- refused alike (migration 20271222120041_let_a_customer_send_a_case_through_the_link.sql). Photos belong to the case
-- of the link, and sending makes them documents of the Anfrage
-- (migration 20271222120045_let_a_customer_add_photos_to_a_case.sql). A program checks each photo once, against the
-- month's budget of the chat (migration 20271222120051_check_a_customers_photos_on_the_spot.sql). The office deletes a
-- sent case with its Anfrage and photos while nothing came from it
-- (migration 20271222120116_delete_a_sent_case_with_its_photos_and_anfrage.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12760000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('12760000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('12760000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('12760000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now()),
('12760000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-unreleased@example.test', '', now(), '{}',
 '{"first_name":"Ute","last_name":"Ohne"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('12760000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '12760000-0000-4000-8000-000000000001', 'PHOSQL'),
('12760000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '12760000-0000-4000-8000-000000000004', 'PHOSQO'),
('12760000-0000-4000-8000-000000000012', 'Haustechnik ohne Freigabe GmbH', '12760000-0000-4000-8000-000000000005', 'PHOSQU');
insert into public.organization_members (organization_id, user_id, role) values
('12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000002', 'buero'),
('12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000003', 'employee');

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
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- Grants: a client role writes nothing, reads no release and no token, and of a case only its change notice.
do $$
declare
  v_role text;
  v_table text;
  v_function text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_table in array array['public.automation_releases', 'public.photo_cases', 'public.photo_case_tokens',
      'public.photo_case_files', 'app_private.photo_case_removals'] loop
      if has_table_privilege(v_role, v_table, 'SELECT,INSERT,UPDATE,DELETE') then
        raise exception '% holds a privilege on the whole of %', v_role, v_table;
      end if;
    end loop;
    if has_any_column_privilege(v_role, 'public.automation_releases', 'SELECT')
      or has_any_column_privilege(v_role, 'public.photo_case_tokens', 'SELECT')
      or has_any_column_privilege(v_role, 'public.photo_case_files', 'SELECT')
      or has_any_column_privilege(v_role, 'app_private.photo_case_removals', 'SELECT') then
      raise exception '% reads a release, a token or a photo', v_role;
    end if;
    foreach v_function in array array[
      'public.create_photo_case(uuid,uuid,uuid,text,text,text,text)',
      'public.issue_photo_case_link(uuid,uuid,uuid,text,text)',
      'public.delete_photo_case(uuid,uuid,uuid,boolean,integer)',
      'public.photo_case_deletion_blocker(uuid,uuid)',
      'public.open_photo_case(text)',
      'public.redeem_photo_case_code(text,text)',
      'public.send_photo_case(text,text,jsonb,text,text,text,text)',
      'public.reserve_photo_case_file(uuid,text,uuid,text[])',
      'public.store_photo_case_file(uuid,text,uuid,text,text,text,text,integer)',
      'public.remove_photo_case_file(uuid,text,uuid)',
      'public.start_photo_check(uuid,text,uuid,bigint)',
      'public.save_photo_check(uuid,text,uuid,text,text,text,integer,text)',
      'app_private.reserve_organization_ai_run(uuid,text,bigint)',
      'app_private.lock_photo_case_by_link(text)',
      'app_private.lock_unsent_photo_case(uuid,text)',
      'app_private.note_photo_case_files(uuid,uuid)',
      'app_private.file_photo_case_photos(public.photo_cases,text,uuid,text)'
    ] loop
      if has_function_privilege(v_role, v_function, 'EXECUTE') then
        raise exception '% can execute %', v_role, v_function;
      end if;
    end loop;
  end loop;
  if has_any_column_privilege('anon', 'public.photo_cases', 'SELECT') then
    raise exception 'anon reads a photo case';
  end if;
  if (select array_agg(attname::text order by attname) from pg_attribute
      where attrelid = 'public.photo_cases'::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('authenticated', attrelid, attnum, 'SELECT'))
      is distinct from array['id', 'organization_id', 'updated_at'] then
    raise exception 'a signed-in session reads more of a photo case than its change notice';
  end if;
  if exists (select 1 from pg_class where oid in ('public.automation_releases'::regclass, 'public.photo_cases'::regclass,
      'public.photo_case_tokens'::regclass, 'public.photo_case_files'::regclass,
      'app_private.photo_case_removals'::regclass) and not relrowsecurity) then
    raise exception 'a photo case table runs without RLS';
  end if;
end;
$$;

set local role service_role;
insert into public.automation_releases (organization_id) values
('12760000-0000-4000-8000-000000000010'), ('12760000-0000-4000-8000-000000000011');

-- A hash as the server sends it, from a readable name.
create function pg_temp.hash(p_name text) returns text language sql as $$
  select encode(extensions.digest(p_name, 'sha256'), 'hex');
$$;
create function pg_temp.create_case(p_actor uuid, p_organization uuid, p_key uuid, p_name text, p_link text)
returns void language sql as $$
  select public.create_photo_case(p_actor, p_organization, p_key, p_name, ' ', pg_temp.hash(p_link), pg_temp.hash(p_link || '-code'));
$$;

-- Büro creates a case with a link for 14 days and a code for 24 hours.
select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000101', '  Erika Beispiel ', 'first');
create temp table ids on commit drop as
select photo_case.id from public.photo_cases photo_case
where photo_case.organization_id = '12760000-0000-4000-8000-000000000010';
do $$
declare
  v_case public.photo_cases;
begin
  select * into strict v_case from public.photo_cases photo_case where photo_case.id = (select id from ids)
    and photo_case.organization_id = '12760000-0000-4000-8000-000000000010';
  if v_case.customer_name is distinct from 'Erika Beispiel' or v_case.customer_phone is not null
    or v_case.created_by is distinct from '12760000-0000-4000-8000-000000000002'::uuid
    or num_nonnulls(v_case.link_opened_at, v_case.photos_at, v_case.checked_at, v_case.received_at, v_case.request_id) is distinct from 0 then
    raise exception 'the new case is not a trimmed one at its first stage: %', to_jsonb(v_case);
  end if;
  if (select jsonb_object_agg(token.kind, extract(epoch from token.expires_at - now()) / 3600)
      from public.photo_case_tokens token where token.organization_id = '12760000-0000-4000-8000-000000000010'
        and token.case_id = v_case.id) is distinct from '{"link": 336, "code": 24}'::jsonb then
    raise exception 'the link does not hold 14 days or the code not 24 hours';
  end if;
end;
$$;

-- A repeat under the same key is a further link for the same case: the reminder counts from it.
update public.photo_cases set link_issued_at = now() - interval '3 days'
where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010';
select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000101', '  Erika Beispiel ', 'repeat');
do $$
begin
  if (select array_agg(photo_case.link_issued_at) from public.photo_cases photo_case
      where photo_case.organization_id = '12760000-0000-4000-8000-000000000010') is distinct from array[now()]
    or (select count(*) from public.photo_case_tokens token
      where token.organization_id = '12760000-0000-4000-8000-000000000010' and token.case_id = (select id from ids)) <> 4 then
    raise exception 'a repeated creation made a second case, no usable link or kept the old reminder time';
  end if;
end;
$$;
select pg_temp.expect_refusal('a repeat for another customer',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    '12760000-0000-4000-8000-000000000101', 'Max Anders', 'changed')$sql$, 'attempt_changed');

-- Only hashes are stored: a readable link or code is refused, and the same one never opens two cases.
select pg_temp.expect_refusal('a readable link',
  $sql$select public.create_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Max Anders', null, 'ReadableLink', pg_temp.hash('readable-link-code'))$sql$, '23514');
select pg_temp.expect_refusal('a used link hash',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Max Anders', 'first')$sql$, '23505');
select pg_temp.expect_refusal('a case without a name',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    gen_random_uuid(), '  ', 'unnamed')$sql$, '23514');

-- An employee, another organization's Admin and an organization without the release are refused by every
-- function; an own release opens no other organization's case.
create function pg_temp.expect_every_refusal(p_actor uuid, p_organization uuid, p_refusal text) returns void
language plpgsql as $$
begin
  perform pg_temp.expect_refusal(format('a further link by %s', p_actor), format(
    'select public.issue_photo_case_link(%L, %L, %L, pg_temp.hash(''x''), pg_temp.hash(''y''))',
    p_actor, p_organization, (select id from ids)), p_refusal);
  perform pg_temp.expect_refusal(format('a deletion by %s', p_actor), format(
    'select public.delete_photo_case(%L, %L, %L)', p_actor, p_organization, (select id from ids)), p_refusal);
  if p_refusal <> 'photo_case_not_found' then
    perform pg_temp.expect_refusal(format('a new case by %s', p_actor), format(
      'select pg_temp.create_case(%L, %L, gen_random_uuid(), ''Max Anders'', ''z'')', p_actor, p_organization), p_refusal);
  end if;
end;
$$;
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000003', '12760000-0000-4000-8000-000000000010',
  'not_authorized');
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000004', '12760000-0000-4000-8000-000000000010',
  'not_authorized');
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000005', '12760000-0000-4000-8000-000000000012',
  'automation_not_released');
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000004', '12760000-0000-4000-8000-000000000011',
  'photo_case_not_found');

-- A further link keeps the earlier ones and moves the time the reminder counts from.
update public.photo_cases set link_issued_at = now() - interval '3 days'
where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010';
do $$
begin
  perform public.issue_photo_case_link('12760000-0000-4000-8000-000000000001', '12760000-0000-4000-8000-000000000010',
    (select id from ids), pg_temp.hash('further'), pg_temp.hash('further-code'));
  if (select photo_case.link_issued_at from public.photo_cases photo_case where photo_case.id = (select id from ids)
      and photo_case.organization_id = '12760000-0000-4000-8000-000000000010') is distinct from now()
    or (select count(*) from public.photo_case_tokens token
      where token.organization_id = '12760000-0000-4000-8000-000000000010' and token.expires_at > now()) <> 6 then
    raise exception 'a further link ended an earlier one or kept the old reminder time';
  end if;
end;
$$;

-- The customer's side. Its functions get a hash and nothing else that names a case.
create function pg_temp.send_case(p_link text, p_phone text default null, p_topic text default 'heizung')
returns boolean language sql as $$
  select public.send_photo_case(pg_temp.hash(p_link), p_topic, '{"seit": "heute"}', 'Heizung: Es bleibt kalt.',
    'Es bleibt kalt.', p_phone, 'Musterweg 5, 12345 Musterstadt');
$$;
create function pg_temp.expect_dead_link(p_label text, p_link text) returns void language plpgsql as $$
begin
  perform pg_temp.expect_refusal(p_label || ' opened', format(
    'select public.open_photo_case(pg_temp.hash(%L))', p_link), 'photo_link_invalid');
  perform pg_temp.expect_refusal(p_label || ' sent', format(
    'select pg_temp.send_case(%L)', p_link), 'photo_link_invalid');
end;
$$;
select public.create_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000102', 'Max Kunde', '0170 5550101', pg_temp.hash('kunde'), pg_temp.hash('kunde-code'));
create function pg_temp.customer_case() returns public.photo_cases language sql as $$
  select photo_case.* from public.photo_cases photo_case
  where photo_case.organization_id = '12760000-0000-4000-8000-000000000010'
    and photo_case.attempt_key = '12760000-0000-4000-8000-000000000102';
$$;

-- An unknown link, a code used as a link and an expired link open nothing and change nothing.
select pg_temp.expect_dead_link('an unknown link', 'nobody');
select pg_temp.expect_dead_link('a code instead of a link', 'kunde-code');
reset role;
update public.photo_case_tokens set expires_at = now()
where organization_id = '12760000-0000-4000-8000-000000000010' and token_hash = pg_temp.hash('kunde');
set local role service_role;
select pg_temp.expect_dead_link('an expired link', 'kunde');

-- An ended release closes the links and codes that are out, until WerkFlow gives it again.
reset role;
update public.photo_case_tokens set expires_at = now() + interval '1 day'
where organization_id = '12760000-0000-4000-8000-000000000010' and token_hash = pg_temp.hash('kunde');
delete from public.automation_releases where organization_id = '12760000-0000-4000-8000-000000000010';
set local role service_role;
select pg_temp.expect_dead_link('a link of an ended release', 'kunde');
select pg_temp.expect_refusal('a code of an ended release',
  $sql$select public.redeem_photo_case_code(pg_temp.hash('kunde-code'), pg_temp.hash('from-code'))$sql$, 'photo_link_invalid');
insert into public.automation_releases (organization_id) values ('12760000-0000-4000-8000-000000000010');
do $$
begin
  if (pg_temp.customer_case()).link_opened_at is not null then
    raise exception 'a refused link opened the case';
  end if;
end;
$$;

-- The first opening is noted, a later one leaves it.
do $$
declare
  v_sent boolean := public.open_photo_case(pg_temp.hash('kunde'));
begin
  if v_sent or (pg_temp.customer_case()).link_opened_at is distinct from now() then
    raise exception 'the first opening is not noted, or an unsent case counts as sent';
  end if;
  update public.photo_cases photo_case set link_opened_at = now() - interval '1 hour'
  where photo_case.organization_id = '12760000-0000-4000-8000-000000000010' and photo_case.id = (pg_temp.customer_case()).id;
  perform public.open_photo_case(pg_temp.hash('kunde'));
  if (pg_temp.customer_case()).link_opened_at is distinct from now() - interval '1 hour' then
    raise exception 'a second opening moved the first one';
  end if;
end;
$$;

-- The refusals above left the code usable. It yields one link: a repeat of that attempt finds it, another does not.
select pg_temp.expect_refusal('a link used as a code',
  $sql$select public.redeem_photo_case_code(pg_temp.hash('kunde'), pg_temp.hash('from-code'))$sql$, 'photo_link_invalid');
do $$
begin
  perform public.redeem_photo_case_code(pg_temp.hash('kunde-code'), pg_temp.hash('from-code'));
  perform public.redeem_photo_case_code(pg_temp.hash('kunde-code'), pg_temp.hash('from-code'));
  if (select jsonb_object_agg(token.kind || token.token_hash, extract(epoch from token.expires_at - now()) / 3600)
      from public.photo_case_tokens token where token.organization_id = '12760000-0000-4000-8000-000000000010'
        and token.case_id = (pg_temp.customer_case()).id)
      is distinct from jsonb_build_object('link' || pg_temp.hash('kunde'), 24, 'link' || pg_temp.hash('from-code'), 336) then
    raise exception 'the redeemed code still stands, or did not yield one link for 14 days';
  end if;
end;
$$;
select pg_temp.expect_refusal('a used code',
  $sql$select public.redeem_photo_case_code(pg_temp.hash('kunde-code'), pg_temp.hash('second-attempt'))$sql$, 'photo_link_invalid');

-- Photos. The path names organization, case and photo; the page makes the photo's id up.
create function pg_temp.photo_path(p_photo text) returns text language sql as $$
  select '12760000-0000-4000-8000-000000000010/fotos/' || (pg_temp.customer_case()).id || '/' || p_photo || '.jpg';
$$;
create function pg_temp.store_photo(
  p_photo text, p_slot text, p_topic text default 'heizung', p_link text default 'kunde',
  p_organization uuid default '12760000-0000-4000-8000-000000000010', p_path text default null
) returns void language sql as $$
  select public.store_photo_case_file(p_organization, pg_temp.hash(p_link), p_photo::uuid, p_topic, p_slot, 'Typenschild',
    coalesce(p_path, pg_temp.photo_path(p_photo)), 1000);
$$;
create function pg_temp.reserve_photo(p_photo text, p_link text default 'kunde') returns boolean language sql as $$
  select public.reserve_photo_case_file('12760000-0000-4000-8000-000000000010', pg_temp.hash(p_link), p_photo::uuid,
    array[pg_temp.photo_path(p_photo), '12760000-0000-4000-8000-000000000010/staging/' || p_photo]);
$$;
-- What the case holds now, as slot and photo, and whether a path waits for the purge.
create function pg_temp.photos() returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(file.topic || ' ' || file.slot, right(file.id::text, 1)), '{}')
  from public.photo_case_files file where file.organization_id = '12760000-0000-4000-8000-000000000010'
    and file.case_id = (pg_temp.customer_case()).id;
$$;
create function pg_temp.is_queued(p_path text) returns boolean language sql as $$
  select exists (select 1 from public.storage_purge_queue queued
    where queued.organization_id = '12760000-0000-4000-8000-000000000010' and queued.storage_path = p_path);
$$;

-- Both keys of an upload wait for the purge before anything is written, and a stored photo needs no second upload.
do $$
begin
  if pg_temp.reserve_photo('12770000-0000-4000-8000-000000000001')
    or not pg_temp.is_queued(pg_temp.photo_path('12770000-0000-4000-8000-000000000001'))
    or not pg_temp.is_queued('12760000-0000-4000-8000-000000000010/staging/12770000-0000-4000-8000-000000000001') then
    raise exception 'a new upload counts as stored, or its keys do not wait for the purge';
  end if;
  if (pg_temp.customer_case()).photos_at is not null then raise exception 'a reserved upload counts as a photo'; end if;
  perform pg_temp.store_photo('12770000-0000-4000-8000-000000000001', 'typenschild');
  perform pg_temp.store_photo('12770000-0000-4000-8000-000000000001', 'typenschild');
  if pg_temp.photos() is distinct from '{"heizung typenschild": "1"}'::jsonb
    or not pg_temp.reserve_photo('12770000-0000-4000-8000-000000000001')
    or (pg_temp.customer_case()).photos_at is distinct from now() then
    raise exception 'a photo is not stored once, or the case does not say when photos came: %', pg_temp.photos();
  end if;
end;
$$;

-- When the purge is due it spares the photo the case holds and takes what is left of the upload.
do $$
declare
  v_claimed text[];
begin
  update public.storage_purge_queue set purge_after = now() where organization_id = '12760000-0000-4000-8000-000000000010';
  select array_agg(claimed.storage_path) into v_claimed from public.claim_storage_purge(100000) claimed
  where claimed.organization_id = '12760000-0000-4000-8000-000000000010';
  if v_claimed is distinct from array['12760000-0000-4000-8000-000000000010/staging/12770000-0000-4000-8000-000000000001'] then
    raise exception 'the purge takes a stored photo or leaves its upload: %', v_claimed;
  end if;
end;
$$;

-- A photo is refused through a dead link, another organization's id, another path and an unknown topic; none of it
-- changes the case. The link of another case reaches no photo of this one.
select pg_temp.expect_refusal('a photo through an unknown link',
  $sql$select pg_temp.store_photo('12770000-0000-4000-8000-000000000002', 'geraet', 'heizung', 'nobody')$sql$, 'photo_link_invalid');
select pg_temp.expect_refusal('an upload through an unknown link',
  $sql$select pg_temp.reserve_photo('12770000-0000-4000-8000-000000000002', 'nobody')$sql$, 'photo_link_invalid');
select pg_temp.expect_refusal('a photo for another organization', $sql$select pg_temp.store_photo(
  '12770000-0000-4000-8000-000000000002', 'geraet', 'heizung', 'kunde', '12760000-0000-4000-8000-000000000011')$sql$, 'photo_link_invalid');
select pg_temp.expect_refusal('a photo stored through the link of another case',
  $sql$select pg_temp.store_photo('12770000-0000-4000-8000-000000000001', 'geraet', 'heizung', 'first')$sql$, '23514');
select pg_temp.expect_refusal('a path outside the case', $sql$select pg_temp.store_photo(
  '12770000-0000-4000-8000-000000000002', 'geraet', p_path => pg_temp.photo_path('12770000-0000-4000-8000-000000000001'))$sql$, '23514');
select pg_temp.expect_refusal('a photo of an unknown topic',
  $sql$select pg_temp.store_photo('12770000-0000-4000-8000-000000000002', 'geraet', 'gas')$sql$, '23514');
select pg_temp.expect_refusal('a removal through an unknown link', $sql$select public.remove_photo_case_file(
  '12760000-0000-4000-8000-000000000010', pg_temp.hash('nobody'), '12770000-0000-4000-8000-000000000001')$sql$, 'photo_link_invalid');
select public.remove_photo_case_file('12760000-0000-4000-8000-000000000010', pg_temp.hash('first'),
  '12770000-0000-4000-8000-000000000001');
do $$
begin
  if pg_temp.photos() is distinct from '{"heizung typenschild": "1"}'::jsonb then
    raise exception 'a refused call or the link of another case changed the photos: %', pg_temp.photos();
  end if;
end;
$$;

-- Even a valid document id must belong to this case's organization.
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
values ('12770000-0000-4000-8000-000000000090', '12760000-0000-4000-8000-000000000011',
  '12760000-0000-4000-8000-000000000011/fremd.jpg', 'Fremd.jpg', 'Fremd.jpg', 1000, '12760000-0000-4000-8000-000000000004');
select pg_temp.expect_refusal('a photo linked to another organization''s document', $sql$
  update public.photo_case_files set storage_path = null, document_id = '12770000-0000-4000-8000-000000000090'
  where organization_id = '12760000-0000-4000-8000-000000000010' and case_id = (pg_temp.customer_case()).id
    and id = '12770000-0000-4000-8000-000000000001'$sql$, '23503');

-- A new photo takes the place of the earlier one, and a removed one goes; both files wait for the purge. The last
-- removal also takes back that photos came.
delete from public.storage_purge_queue where organization_id = '12760000-0000-4000-8000-000000000010';
do $$
begin
  perform pg_temp.store_photo('12770000-0000-4000-8000-000000000003', 'typenschild');
  if pg_temp.photos() is distinct from '{"heizung typenschild": "3"}'::jsonb
    or not pg_temp.is_queued(pg_temp.photo_path('12770000-0000-4000-8000-000000000001')) then
    raise exception 'a new photo did not take the place of the earlier one: %', pg_temp.photos();
  end if;
  perform pg_temp.expect_refusal('a late repeat of a replaced photo',
    $sql$select pg_temp.store_photo('12770000-0000-4000-8000-000000000001', 'typenschild')$sql$, 'photo_missing');
  if pg_temp.photos() is distinct from '{"heizung typenschild": "3"}'::jsonb then
    raise exception 'a late repeat brought back the replaced photo: %', pg_temp.photos();
  end if;
  for v_press in 1..2 loop
    perform public.remove_photo_case_file('12760000-0000-4000-8000-000000000010', pg_temp.hash('kunde'),
      '12770000-0000-4000-8000-000000000003');
  end loop;
  if pg_temp.photos() is distinct from '{}'::jsonb or (pg_temp.customer_case()).photos_at is not null
    or not pg_temp.is_queued(pg_temp.photo_path('12770000-0000-4000-8000-000000000003')) then
    raise exception 'the removed photo stands, or its file does not wait for the purge';
  end if;
  perform pg_temp.store_photo('12770000-0000-4000-8000-000000000004', 'geraet');
  perform pg_temp.store_photo('12770000-0000-4000-8000-000000000005', 'typenschild');
  perform pg_temp.store_photo('12770000-0000-4000-8000-000000000006', 'raum', 'bad');
end;
$$;

-- Removal wins even before registration, also when the finish uses another link of the same case.
select pg_temp.reserve_photo('12770000-0000-4000-8000-000000000009');
select public.remove_photo_case_file('12760000-0000-4000-8000-000000000010', pg_temp.hash('from-code'),
  '12770000-0000-4000-8000-000000000009');
select pg_temp.expect_refusal('a late registration after removal',
  $sql$select pg_temp.store_photo('12770000-0000-4000-8000-000000000009', 'geraet')$sql$, 'photo_missing');
do $$
begin
  if not pg_temp.is_queued(pg_temp.photo_path('12770000-0000-4000-8000-000000000009'))
    or pg_temp.photos() ->> 'heizung geraet' is distinct from '4' then
    raise exception 'a late registration displaced the current photo or lost the purge of the removed copy';
  end if;
end;
$$;

-- The check of a photo. Its reservation belongs to no thread and no person, needs no switch of the chat and turns it
-- not on; a photo has one, and only through the link of its own case.
create function pg_temp.start_check(p_photo text, p_reserve bigint default 2000, p_link text default 'kunde',
  p_organization uuid default '12760000-0000-4000-8000-000000000010') returns text language sql as $$
  select started.verdict from public.start_photo_check(p_organization, pg_temp.hash(p_link), p_photo::uuid, p_reserve) started;
$$;
create function pg_temp.save_check(p_photo text, p_readability text, p_model text default null, p_link text default 'kunde')
returns text language sql as $$
  select public.save_photo_check('12760000-0000-4000-8000-000000000010', pg_temp.hash(p_link), p_photo::uuid,
    p_readability, null, p_model, null, null);
$$;
create function pg_temp.checked(p_photo text) returns text language sql as $$
  select file.readability from public.photo_case_files file
  where file.organization_id = '12760000-0000-4000-8000-000000000010' and file.id = p_photo::uuid;
$$;
do $$
declare
  v_verdict text;
  v_started record;
begin
  perform pg_temp.store_photo('12770000-0000-4000-8000-00000000000a', 'anzeige');
  if pg_temp.start_check('12770000-0000-4000-8000-00000000000a', p_link => 'first') is distinct from 'photo_missing' then
    raise exception 'the link of another case starts the check of this one''s photo';
  end if;
  select * into v_started from public.start_photo_check('12760000-0000-4000-8000-000000000010', pg_temp.hash('kunde'),
    '12770000-0000-4000-8000-00000000000a', 2000);
  if v_started.verdict is distinct from 'reserved' or v_started.slot is distinct from 'anzeige'
    or v_started.storage_path is distinct from pg_temp.photo_path('12770000-0000-4000-8000-00000000000a') then
    raise exception 'the check of a stored photo did not start: %', to_jsonb(v_started);
  end if;
  v_verdict := pg_temp.start_check('12770000-0000-4000-8000-00000000000a');
  if v_verdict is distinct from 'repeated' then raise exception 'a photo is checked twice: %', v_verdict; end if;
  if (select jsonb_agg(jsonb_build_array(run.id = v_started.run_id, run.thread_id, run.user_id, run.status, run.idempotency_key))
      from public.ai_runs run where run.organization_id = '12760000-0000-4000-8000-000000000010')
      is distinct from jsonb_build_array(jsonb_build_array(true, null, null, 'reserved',
        'photo-check:' || (pg_temp.customer_case()).id || ':12770000-0000-4000-8000-00000000000a')) then
    raise exception 'the ledger does not hold one run that names its photo check';
  end if;
  if (select settings.enabled from public.ai_organization_settings settings
      where settings.organization_id = '12760000-0000-4000-8000-000000000010') is distinct from false then
    raise exception 'a photo check switched the chat on';
  end if;
end;
$$;
select pg_temp.expect_refusal('a check through an unknown link',
  $sql$select pg_temp.start_check('12770000-0000-4000-8000-00000000000a', p_link => 'nobody')$sql$, 'photo_link_invalid');
select pg_temp.expect_refusal('a check for another organization', $sql$select pg_temp.start_check(
  '12770000-0000-4000-8000-00000000000a', p_organization => '12760000-0000-4000-8000-000000000011')$sql$, 'photo_link_invalid');
select pg_temp.expect_refusal('a check without a reservation',
  $sql$select pg_temp.start_check('12770000-0000-4000-8000-000000000004', 0)$sql$, 'ai_reservation_invalid');

-- One budget: what a check holds is gone for the chat, and what the chat holds for the next check.
select public.set_ai_organization_enabled('12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000001', true);
select public.create_ai_thread('12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000001',
  '12780000-0000-4000-8000-000000000001', 'Budget');
do $$
declare
  v_verdict text;
begin
  v_verdict := (select reserved.verdict from public.reserve_ai_run('12760000-0000-4000-8000-000000000010',
    '12760000-0000-4000-8000-000000000001', '12780000-0000-4000-8000-000000000001', 'chat-1', 49998001) reserved);
  if v_verdict is distinct from 'budget_exhausted' then
    raise exception 'the chat does not see what a photo check holds: %', v_verdict;
  end if;
  v_verdict := (select reserved.verdict from public.reserve_ai_run('12760000-0000-4000-8000-000000000010',
    '12760000-0000-4000-8000-000000000001', '12780000-0000-4000-8000-000000000001', 'chat-2', 49998000) reserved);
  if v_verdict is distinct from 'reserved' then raise exception 'the rest of the budget is not free: %', v_verdict; end if;
  v_verdict := pg_temp.start_check('12770000-0000-4000-8000-000000000004', 1);
  if v_verdict is distinct from 'budget_exhausted' then
    raise exception 'a photo check goes past the budget the chat used up: %', v_verdict;
  end if;
  perform public.settle_ai_run('12760000-0000-4000-8000-000000000010', run.id, 'succeeded') from public.ai_runs run
  where run.organization_id = '12760000-0000-4000-8000-000000000010' and run.idempotency_key = 'chat-2';
end;
$$;

-- A result moves the case on. A better photo of a motif is asked for once, also after its row was replaced, and the
-- late result of a replaced photo changes nothing. Data come only from a readable photo.
select pg_temp.expect_refusal('an unknown result',
  $sql$select pg_temp.save_check('12770000-0000-4000-8000-00000000000a', 'gefaehrlich')$sql$, '23514');
select pg_temp.expect_refusal('data of a photo nobody can read',
  $sql$select pg_temp.save_check('12770000-0000-4000-8000-00000000000a', 'unscharf', 'Therma 24-S')$sql$, '23514');
select pg_temp.expect_refusal('a result through an unknown link', $sql$select pg_temp.save_check(
  '12770000-0000-4000-8000-00000000000a', 'lesbar', p_link => 'nobody')$sql$, 'photo_link_invalid');
do $$
begin
  if pg_temp.save_check('12770000-0000-4000-8000-00000000000a', 'unscharf', p_link => 'first') is not null
    or pg_temp.checked('12770000-0000-4000-8000-00000000000a') is not null
    or (pg_temp.customer_case()).checked_at is not null then
    raise exception 'the link of another case, or a refused result, reached the photo';
  end if;
  if pg_temp.save_check('12770000-0000-4000-8000-00000000000a', 'unscharf') is distinct from 'unscharf'
    or (pg_temp.customer_case()).checked_at is distinct from now()
    or (pg_temp.customer_case()).asked_again is distinct from array['heizung/anzeige'] then
    raise exception 'the first unreadable photo asks for no better one: %', to_jsonb(pg_temp.customer_case());
  end if;
  perform pg_temp.store_photo('12770000-0000-4000-8000-00000000000b', 'anzeige');
  if (pg_temp.customer_case()).checked_at is not null then
    raise exception 'the case counts as checked although its checked photo was replaced';
  end if;
  if pg_temp.save_check('12770000-0000-4000-8000-00000000000a', 'zu_dunkel') is not null
    or pg_temp.checked('12770000-0000-4000-8000-00000000000b') is not null
    or (pg_temp.customer_case()).checked_at is not null then
    raise exception 'the late result of the replaced photo reached the new one';
  end if;
  if pg_temp.start_check('12770000-0000-4000-8000-00000000000b') is distinct from 'reserved'
    or pg_temp.save_check('12770000-0000-4000-8000-00000000000b', 'spiegelt') is not null
    or pg_temp.checked('12770000-0000-4000-8000-00000000000b') is distinct from 'spiegelt' then
    raise exception 'the second photo is not read, or a better one is asked for twice';
  end if;
  perform public.remove_photo_case_file('12760000-0000-4000-8000-000000000010', pg_temp.hash('kunde'),
    '12770000-0000-4000-8000-00000000000b');
  if pg_temp.save_check('12770000-0000-4000-8000-00000000000b', 'lesbar') is not null
    or (pg_temp.customer_case()).checked_at is not null or (pg_temp.customer_case()).photos_at is distinct from now() then
    raise exception 'the result of a removed photo changed the case';
  end if;
end;
$$;

-- A sending that fails leaves no Anfrage, an open case and its photos.
select pg_temp.expect_refusal('an unknown topic', $sql$select pg_temp.send_case('kunde', null, 'gas')$sql$, '23514');
do $$
begin
  if (pg_temp.customer_case()).received_at is not null
    or pg_temp.photos() is distinct from '{"heizung geraet": "4", "heizung typenschild": "5", "bad raum": "6"}'::jsonb
    or exists (select 1 from public.client_requests request
      where request.organization_id = '12760000-0000-4000-8000-000000000010') then
    raise exception 'a failed sending changed something';
  end if;
end;
$$;

-- Sending through the code's link makes one open Anfrage with its number and history, also when it comes twice and
-- through the other link. Without an own number the Anfrage takes the one the office entered.
do $$
begin
  if pg_temp.send_case('from-code') or not pg_temp.send_case('from-code', '0151 5550199')
    or not pg_temp.send_case('kunde', '0151 5550199') then
    raise exception 'the first sending counts as a repeat, or a repeat does not say that nothing was changed';
  end if;
end;
$$;
do $$
declare
  v_case public.photo_cases := pg_temp.customer_case();
  v_request public.client_requests;
begin
  select request.* into strict v_request from public.client_requests request
  where request.organization_id = '12760000-0000-4000-8000-000000000010';
  if v_case.received_at is distinct from now() or v_case.request_id is distinct from v_request.id
    or v_case.topic is distinct from 'heizung' or v_case.answers is distinct from '{"seit": "heute"}'::jsonb then
    raise exception 'the sent case does not hold its Anfrage and answers: %', to_jsonb(v_case);
  end if;
  if v_request.status::text is distinct from 'offen' or v_request.request_number is null or v_request.created_by is not null
    or v_request.caller_name is distinct from 'Max Kunde' or v_request.caller_phone is distinct from '0170 5550101'
    or v_request.caller_address is distinct from 'Musterweg 5, 12345 Musterstadt'
    or v_request.summary is distinct from 'Heizung: Es bleibt kalt.' then
    raise exception 'the Anfrage does not hold what the customer sent: %', to_jsonb(v_request);
  end if;
  if (select jsonb_agg(jsonb_build_array(event.event_type, event.event_payload)) from public.client_request_events event
      where event.organization_id = '12760000-0000-4000-8000-000000000010' and event.request_id = v_request.id)
      is distinct from jsonb_build_array(jsonb_build_array('sent_by_customer', jsonb_build_object('photoCaseId', v_case.id))) then
    raise exception 'the Anfrage does not say once that its customer sent it';
  end if;
  if not public.open_photo_case(pg_temp.hash('kunde')) then
    raise exception 'the link of a sent case does not say so';
  end if;
end;
$$;

-- The photos of the sent topic are documents of the Anfrage, once: the row names the member who gave the link, the
-- mark and the history say that the customer sent them. The photo of the topic the customer left waits for the purge.
do $$
declare
  v_case public.photo_cases := pg_temp.customer_case();
  v_name text;
begin
  if (select jsonb_agg(jsonb_build_array(document.storage_path, document.uploaded_by, document.metadata = jsonb_build_object('photoCaseId', v_case.id, 'documentId', document.id), document.category,
        link.request_id, event.actor_id, event.event_payload ->> 'source') order by document.storage_path)
      from public.documents document
      join public.document_links link on link.document_id = document.id and link.organization_id = document.organization_id
      join public.document_audit_events event on event.document_id = document.id and event.organization_id = document.organization_id
      where document.organization_id = '12760000-0000-4000-8000-000000000010')
      is distinct from (select jsonb_agg(jsonb_build_array(pg_temp.photo_path('12770000-0000-4000-8000-00000000000' || photo),
        v_case.created_by, true, 'photo', v_case.request_id, null, 'photo_case')
        order by photo) from unnest(array['4', '5']) as photo) then
    raise exception 'the sent photos are not documents of the Anfrage';
  end if;
  -- Both photos ask for the same name. The first already holds it in the library when the second arrives.
  select 'Typenschild zu ' || request.request_number into strict v_name from public.client_requests request
  where request.organization_id = v_case.organization_id and request.id = v_case.request_id;
  if (select array_agg(document.display_name order by document.storage_path) from public.documents document
      where document.organization_id = v_case.organization_id)
      is distinct from array[v_name || '.jpg', v_name || ' (1).jpg']
    or exists (select 1 from public.documents document
      join public.document_audit_events event on event.document_id = document.id and event.organization_id = document.organization_id
      where document.organization_id = v_case.organization_id and (
        document.display_name not like 'Typenschild zu ANF-%.jpg'
        or document.original_file_name is distinct from document.display_name
        or event.event_payload ->> 'displayName' is distinct from document.display_name
      )) then
    raise exception 'a taken photo name is not numbered consistently in the library, download and history';
  end if;
  if exists (select 1 from public.photo_case_files file where file.organization_id = v_case.organization_id
      and file.case_id = v_case.id and (file.storage_path is not null or file.document_id is null)) then
    raise exception 'the case still owns a sent photo';
  end if;
  if pg_temp.photos() is distinct from '{"heizung geraet": "4", "heizung typenschild": "5"}'::jsonb
    or v_case.photos_at is distinct from now()
    or not pg_temp.is_queued(pg_temp.photo_path('12770000-0000-4000-8000-000000000006'))
    or pg_temp.is_queued(pg_temp.photo_path('12770000-0000-4000-8000-000000000004')) then
    raise exception 'the photo of the other topic stands, or a sent one waits for the purge';
  end if;
end;
$$;

-- A sent case takes no photo and gives none back.
select pg_temp.expect_refusal('an upload after the sending',
  $sql$select pg_temp.reserve_photo('12770000-0000-4000-8000-000000000007')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a photo after the sending',
  $sql$select pg_temp.store_photo('12770000-0000-4000-8000-000000000007', 'anzeige')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a removal after the sending', $sql$select public.remove_photo_case_file(
  '12760000-0000-4000-8000-000000000010', pg_temp.hash('kunde'), '12770000-0000-4000-8000-000000000004')$sql$, 'photo_case_received');

select pg_temp.expect_refusal('a check after the sending',
  $sql$select pg_temp.start_check('12770000-0000-4000-8000-000000000004')$sql$, 'photo_case_received');

-- A check that ends after the sending still tells the office what the photo shows, and asks the customer for nothing.
do $$
begin
  if pg_temp.save_check('12770000-0000-4000-8000-000000000004', 'unscharf') is not null
    or pg_temp.save_check('12770000-0000-4000-8000-000000000005', 'lesbar', 'Therma 24-S') is distinct from 'lesbar' then
    raise exception 'a check that ends after the sending asks for another photo';
  end if;
  if (pg_temp.customer_case()).checked_at is distinct from now()
    or (select file.model from public.photo_case_files file where file.id = '12770000-0000-4000-8000-000000000005'
      and file.organization_id = '12760000-0000-4000-8000-000000000010') is distinct from 'Therma 24-S' then
    raise exception 'a result after the sending is lost';
  end if;
end;
$$;

-- A photo the office deleted for good leaves the case too; the case's deletion leaves the others in the library.
reset role;
delete from public.documents where organization_id = '12760000-0000-4000-8000-000000000010'
  and storage_path = pg_temp.photo_path('12770000-0000-4000-8000-000000000004');
do $$
begin
  if pg_temp.photos() is distinct from '{"heizung typenschild": "5"}'::jsonb then
    raise exception 'a deleted document still stands on the case: %', pg_temp.photos();
  end if;
end;
$$;
set local role service_role;
delete from public.photo_cases where organization_id = '12760000-0000-4000-8000-000000000010'
  and id = (pg_temp.customer_case()).id;
reset role;
do $$
begin
  if (select count(*) from public.documents where organization_id = '12760000-0000-4000-8000-000000000010') <> 1 then
    raise exception 'the deleted case took a sent photo out of the library';
  end if;
end;
$$;
delete from public.client_requests where organization_id = '12760000-0000-4000-8000-000000000010';

-- A sent case gets no further link, and one that became an Anfrage is not deleted.
insert into public.client_requests (id, organization_id, summary) values
('12760000-0000-4000-8000-000000000201', '12760000-0000-4000-8000-000000000010', 'Heizung ausgefallen');
set local role service_role;
select pg_temp.expect_refusal('an Anfrage on an unsent case',
  $sql$update public.photo_cases set request_id = '12760000-0000-4000-8000-000000000201'
    where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010'$sql$, '23514');
update public.photo_cases set received_at = now(), request_id = '12760000-0000-4000-8000-000000000201'
where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010';
select pg_temp.expect_refusal('a further link on a sent case',
  $sql$select public.issue_photo_case_link('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    (select id from ids), pg_temp.hash('late'), pg_temp.hash('late-code'))$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a repeated creation of a sent case',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    '12760000-0000-4000-8000-000000000101', '  Erika Beispiel ', 'lateRepeat')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('the deletion of a case with an Anfrage',
  $sql$select public.delete_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    (select id from ids))$sql$, 'photo_case_has_request');

-- A manager's session hears of its organization's cases; a field worker and another organization do not.
reset role;
create function pg_temp.rows_read_by(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(id) into v_count from public.photo_cases
  where organization_id::text like '12760000-0000-4000-8000-%';
  execute 'reset role';
  return v_count;
end;
$$;
do $$
begin
  if pg_temp.rows_read_by('12760000-0000-4000-8000-000000000001') is distinct from 1
    or pg_temp.rows_read_by('12760000-0000-4000-8000-000000000002') is distinct from 1 then
    raise exception 'Admin or Büro does not hear of its organization''s photo case';
  end if;
  if pg_temp.rows_read_by('12760000-0000-4000-8000-000000000003') is distinct from 0
    or pg_temp.rows_read_by('12760000-0000-4000-8000-000000000004') is distinct from 0 then
    raise exception 'a field worker or another organization reads a photo case';
  end if;
end;
$$;

-- Without its Anfrage the case can go, and its links, codes and photos go with it; the files wait for the purge.
insert into public.photo_case_files (id, organization_id, case_id, topic, slot, title, storage_path, size_bytes)
select '12770000-0000-4000-8000-000000000008', '12760000-0000-4000-8000-000000000010', ids.id, 'bad', 'raum', 'Ganzes Bad',
  '12760000-0000-4000-8000-000000000010/fotos/' || ids.id || '/12770000-0000-4000-8000-000000000008.jpg', 1000 from ids;
delete from public.client_requests where id = '12760000-0000-4000-8000-000000000201'
  and organization_id = '12760000-0000-4000-8000-000000000010';
set local role service_role;
select public.delete_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  (select id from ids));
do $$
begin
  if exists (select 1 from public.photo_cases where organization_id = '12760000-0000-4000-8000-000000000010')
    or exists (select 1 from public.photo_case_tokens where organization_id = '12760000-0000-4000-8000-000000000010') then
    raise exception 'the deleted case left itself or a link';
  end if;
  if not pg_temp.is_queued('12760000-0000-4000-8000-000000000010/fotos/' || (select id from ids)
      || '/12770000-0000-4000-8000-000000000008.jpg') then
    raise exception 'the photo of the deleted case does not wait for the purge';
  end if;
end;
$$;

-- A sent case goes with its Anfrage and its photos, and only while nothing came from it. Its Anfrage has a customer
-- and is closed: „Erledigt“ keeps nobody from deleting.
select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000103', 'Rita Sommer', 'rita');
reset role;
create temporary table sent_ids on commit drop as
select photo_case.id as case_id, null::uuid as request_id from public.photo_cases photo_case
where photo_case.organization_id = '12760000-0000-4000-8000-000000000010'
  and photo_case.attempt_key = '12760000-0000-4000-8000-000000000103';
grant select, update on sent_ids to service_role;
set local role service_role;
create function pg_temp.sent_photo_path(p_photo text) returns text language sql as $$
  select '12760000-0000-4000-8000-000000000010/fotos/' || case_id || '/' || p_photo || '.jpg' from sent_ids;
$$;
create function pg_temp.sent_photo() returns uuid language sql as $$
  select file.document_id from public.photo_case_files file join sent_ids on sent_ids.case_id = file.case_id
  where file.organization_id = '12760000-0000-4000-8000-000000000010' and file.slot = 'geraet';
$$;
create function pg_temp.delete_sent_case(p_with_request boolean default true) returns void language sql as $$
  select public.delete_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    (select case_id from sent_ids), p_with_request);
$$;
select pg_temp.store_photo('12770000-0000-4000-8000-000000000011', 'geraet', 'heizung', 'rita',
  p_path => pg_temp.sent_photo_path('12770000-0000-4000-8000-000000000011'));
select pg_temp.store_photo('12770000-0000-4000-8000-000000000012', 'typenschild', 'heizung', 'rita',
  p_path => pg_temp.sent_photo_path('12770000-0000-4000-8000-000000000012'));

-- The office opened the confirmation while the case was unsent, and the customer sends before it confirms.
select pg_temp.send_case('rita');
update sent_ids set request_id = (select photo_case.request_id from public.photo_cases photo_case
  where photo_case.organization_id = '12760000-0000-4000-8000-000000000010' and photo_case.id = sent_ids.case_id);
select pg_temp.expect_refusal('the deletion of an Anfrage the office never saw',
  $sql$select pg_temp.delete_sent_case(false)$sql$, 'photo_case_has_request');
select pg_temp.expect_refusal('the deletion by a caller who does not say what it saw',
  $sql$select pg_temp.delete_sent_case(null)$sql$, 'photo_case_has_request');

-- Each tie keeps the case, its Anfrage and its photos. The setup is undone after its check.
reset role;
insert into public.clients (id, organization_id, name) values
('12760000-0000-4000-8000-000000000301', '12760000-0000-4000-8000-000000000010', 'Rita Sommer');
insert into public.jobs (id, organization_id, client_id, title, created_by) values
('12760000-0000-4000-8000-000000000302', '12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000301',
 'Heizung prüfen', '12760000-0000-4000-8000-000000000001');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category, mime_type,
  size_bytes, uploaded_by) values
('12760000-0000-4000-8000-000000000303', '12760000-0000-4000-8000-000000000010',
 '12760000-0000-4000-8000-000000000010/angebot.pdf', 'Grundriss.pdf', 'Grundriss.pdf', 'other', 'application/pdf', 1000,
 '12760000-0000-4000-8000-000000000002');
update public.client_requests set client_id = '12760000-0000-4000-8000-000000000301'
where organization_id = '12760000-0000-4000-8000-000000000010' and id = (select request_id from sent_ids);
create function pg_temp.expect_kept(p_tie text, p_setup text, p_blocker text) returns void language plpgsql as $$
begin
  execute p_setup;
  if public.photo_case_deletion_blocker('12760000-0000-4000-8000-000000000010', (select case_id from sent_ids))
      is distinct from p_blocker then
    raise exception 'the page does not learn that % keeps the case', p_tie;
  end if;
  perform pg_temp.expect_refusal('the deletion of a case with ' || p_tie, 'select pg_temp.delete_sent_case()', p_blocker);
  if (select count(*) from public.document_links link where link.organization_id = '12760000-0000-4000-8000-000000000010'
      and link.request_id = (select request_id from sent_ids)) < 2 then
    raise exception 'the refused deletion took a photo away: %', p_tie;
  end if;
  raise exception using errcode = 'WFT01';
exception when sqlstate 'WFT01' then return;
end;
$$;
select pg_temp.expect_kept('an Auftrag', $sql$select public.convert_client_request_to_job(
  '12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000001', (select request_id from sent_ids),
  '{"title": "Heizung", "job_number": "FOTO-1", "client_id": "12760000-0000-4000-8000-000000000301"}',
  '{}', current_date, '{}', '[]', '{}', 'fingerprint', null, null, false, null, false)$sql$, 'photo_case_has_work');
select pg_temp.expect_kept('work it was added to', $sql$select public.attach_client_request_to_work(
  '12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000001', (select request_id from sent_ids),
  '12760000-0000-4000-8000-000000000302', null, null, gen_random_uuid())$sql$, 'photo_case_has_work');
select pg_temp.expect_kept('an Angebot on the open Anfrage', $sql$select public.create_offer(
  '12760000-0000-4000-8000-000000000001', '12760000-0000-4000-8000-000000000010', gen_random_uuid(), 'Neue Heizung',
  '12760000-0000-4000-8000-000000000301', null, null, 'request', (select request_id from sent_ids))$sql$,
  'photo_case_has_work');
select pg_temp.expect_kept('a Wiedervorlage', $sql$insert into public.client_follow_ups (
  organization_id, client_id, source_type, source_id, title, owner_user_id, due_at, created_by, updated_by) values (
  '12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000301', 'request',
  (select request_id from sent_ids), 'Noch einmal anrufen', '12760000-0000-4000-8000-000000000002', now(),
  '12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000002')$sql$, 'photo_case_in_use');
select pg_temp.expect_kept('a document of the office', $sql$insert into public.document_links (
  organization_id, document_id, request_id, created_by) values ('12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000303', (select request_id from sent_ids),
  '12760000-0000-4000-8000-000000000002')$sql$, 'photo_case_in_use');
select pg_temp.expect_kept('a photo that also belongs to a customer', $sql$insert into public.document_links (
  organization_id, document_id, client_id, created_by) values ('12760000-0000-4000-8000-000000000010',
  pg_temp.sent_photo(), '12760000-0000-4000-8000-000000000301',
  '12760000-0000-4000-8000-000000000002')$sql$, 'photo_case_in_use');
select pg_temp.expect_kept('a filed photo', $sql$update public.documents set filed_at = now(),
  filed_by = '12760000-0000-4000-8000-000000000002' where id = pg_temp.sent_photo()$sql$, 'photo_case_in_use');
select pg_temp.expect_kept('a photo the office replaced', $sql$update public.documents set category = 'report',
  current_version_number = 2 where id = pg_temp.sent_photo()$sql$, 'photo_case_in_use');
select pg_temp.expect_kept('a photo the business has to keep', $sql$update public.documents
  set retention_class = 'ten_years' where id = pg_temp.sent_photo()$sql$, 'photo_case_in_use');

-- Another organization's Admin learns nothing of the ties and deletes nothing, also with its own release.
do $$
begin
  if public.photo_case_deletion_blocker('12760000-0000-4000-8000-000000000011', (select case_id from sent_ids)) is not null then
    raise exception 'another organization learns about the case';
  end if;
end;
$$;
select pg_temp.expect_refusal('the deletion of a sent case by another organization', format(
  'select public.delete_photo_case(%L, %L, %L, true)', '12760000-0000-4000-8000-000000000004',
  '12760000-0000-4000-8000-000000000011', (select case_id from sent_ids)), 'photo_case_not_found');
select pg_temp.expect_refusal('the deletion of a sent case by a field worker', format(
  'select public.delete_photo_case(%L, %L, %L, true)', '12760000-0000-4000-8000-000000000003',
  '12760000-0000-4000-8000-000000000010', (select case_id from sent_ids)), 'not_authorized');

-- One photo already lies in the trash; both leave with the closed Anfrage, and their files wait for the purge.
update public.documents set deleted_at = now(), deleted_by = '12760000-0000-4000-8000-000000000002',
  delete_reason = 'user_deleted' where id = pg_temp.sent_photo();
set local role service_role;
select public.close_client_request('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  (select request_id from sent_ids), 'kein_bedarf', null);
do $$
begin
  if public.photo_case_deletion_blocker('12760000-0000-4000-8000-000000000010', (select case_id from sent_ids)) is not null then
    raise exception 'a closed Anfrage keeps its case';
  end if;
end;
$$;
select pg_temp.delete_sent_case();
reset role;
do $$
begin
  if exists (select 1 from public.photo_cases where id = (select case_id from sent_ids))
    or exists (select 1 from public.photo_case_files where case_id = (select case_id from sent_ids))
    or exists (select 1 from public.photo_case_tokens where case_id = (select case_id from sent_ids))
    or exists (select 1 from public.client_requests where id = (select request_id from sent_ids))
    or exists (select 1 from public.client_request_events where request_id = (select request_id from sent_ids))
    or exists (select 1 from public.documents
      where organization_id = '12760000-0000-4000-8000-000000000010'
        and storage_path like (select '%/fotos/' || case_id || '/%' from sent_ids)) then
    raise exception 'the deleted case left something behind';
  end if;
  if not pg_temp.is_queued(pg_temp.sent_photo_path('12770000-0000-4000-8000-000000000011'))
    or not pg_temp.is_queued(pg_temp.sent_photo_path('12770000-0000-4000-8000-000000000012')) then
    raise exception 'a photo of the deleted case does not wait for the purge';
  end if;
  if (select count(*) from public.document_audit_events event
      where event.organization_id = '12760000-0000-4000-8000-000000000010' and event.event_type = 'permanently_deleted'
        and event.actor_id = '12760000-0000-4000-8000-000000000002'
        and event.event_payload ->> 'displayName' like 'Typenschild zu ANF-%') is distinct from 2 then
    raise exception 'the history does not say who deleted the photos';
  end if;
  if not exists (select 1 from public.clients where id = '12760000-0000-4000-8000-000000000301')
    or not exists (select 1 from public.documents where id = '12760000-0000-4000-8000-000000000303') then
    raise exception 'the deletion took more than the case';
  end if;
end;
$$;
set local role service_role;

-- Deleting an organization removes its release, cases and links.
select pg_temp.create_case('12760000-0000-4000-8000-000000000001', '12760000-0000-4000-8000-000000000010',
  gen_random_uuid(), 'Max Anders', 'cascade');
reset role;
delete from public.organizations where id = '12760000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.photo_cases where organization_id = '12760000-0000-4000-8000-000000000010')
    or exists (select 1 from public.photo_case_tokens where organization_id = '12760000-0000-4000-8000-000000000010')
    or exists (select 1 from public.automation_releases where organization_id = '12760000-0000-4000-8000-000000000010') then
    raise exception 'the deleted organization left photo cases';
  end if;
end;
$$;

rollback;
