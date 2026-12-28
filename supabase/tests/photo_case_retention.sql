-- What a customer sent through a photo link goes on time and not before
-- (migration 20271222120060_delete_photo_cases_on_time.sql): each period with a case on both sides of its limit, what
-- has to stay, and that every file waits for the purge. photo_case_retention_concurrency.sql proves two at once.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', person.email, '', now(),
  '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Beispiel'), now(), now()
from (values
  ('12840000-0000-4000-8000-000000000001', 'retention-admin@example.test', 'Erika'),
  ('12840000-0000-4000-8000-000000000002', 'retention-ended@example.test', 'Otto')
) as person (id, email, first_name);
-- 10 has the automations, the release of 11 ended.
insert into public.organizations (id, name, admin_id, unique_code) values
('12840000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '12840000-0000-4000-8000-000000000001', 'RETSQL'),
('12840000-0000-4000-8000-000000000011', 'Haustechnik ohne Freigabe GmbH', '12840000-0000-4000-8000-000000000002', 'RETSQU');
insert into public.automation_releases (organization_id) values ('12840000-0000-4000-8000-000000000010');
insert into public.clients (id, organization_id, name) values
('12840000-0000-4000-8000-000000000020', '12840000-0000-4000-8000-000000000010', 'Rita Sommer');

create function pg_temp.expect(p_label text, p_found anyelement, p_wanted anyelement) returns void
language plpgsql as $$
begin
  if p_found is distinct from p_wanted then
    raise exception '%: found %, wanted %', p_label, p_found, p_wanted;
  end if;
end;
$$;

-- Grants: only the server runs the job's functions.
do $$
declare
  v_role text;
  v_function text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_function in array array[
      'public.list_photo_cases_due_for_retention(integer,uuid)',
      'public.apply_photo_case_retention(uuid,uuid)',
      'app_private.photo_case_retention_step(public.photo_cases)',
      'app_private.erase_photo_case(uuid,uuid,uuid,uuid)'
    ] loop
      if has_function_privilege(v_role, v_function, 'EXECUTE') then
        raise exception '% can execute %', v_role, v_function;
      end if;
    end loop;
  end loop;
end;
$$;

-- A row of kind 1 case, 2 Anfrage, 3 further request, 4 photo or 5 document, by the number of its case and its own.
create function pg_temp.id(p_kind integer, p_case integer, p_part integer default 0) returns uuid language sql as $$
  select ('12840000-0000-4000-8' || lpad(p_kind::text, 3, '0') || '-' || lpad((p_case * 100 + p_part)::text, 12, '0'))::uuid;
$$;
create function pg_temp.organization_of(p_case integer) returns uuid language sql as $$
  select ('12840000-0000-4000-8000-0000000000' || case when p_case < 80 then '10' else '11' end)::uuid;
$$;
create function pg_temp.photo_path(p_case integer, p_photo integer) returns text language sql as $$
  select concat_ws('/', pg_temp.organization_of(p_case), 'fotos', pg_temp.id(1, p_case), pg_temp.id(4, p_case, p_photo) || '.jpg');
$$;
-- A link that ends at p_end from now; p_round is the further request it was given for, 0 the first sending.
create function pg_temp.add_link(p_case integer, p_end interval, p_round integer default 0, p_kind text default 'link')
returns void language sql as $$
  insert into public.photo_case_tokens (organization_id, case_id, round_id, kind, token_hash, expires_at)
  values (pg_temp.organization_of(p_case), pg_temp.id(1, p_case),
    case when p_round > 0 then pg_temp.id(3, p_case, p_round) end, p_kind,
    encode(extensions.digest(concat_ws('-', p_case, p_round, p_kind, p_end), 'sha256'), 'hex'), now() + p_end);
$$;
-- A case whose first link ended or ends at p_end.
create function pg_temp.add_case(p_case integer, p_end interval) returns void language sql as $$
  insert into public.photo_cases (id, organization_id, customer_name, attempt_key, created_at, link_issued_at)
  values (pg_temp.id(1, p_case), pg_temp.organization_of(p_case), 'Rita Sommer', gen_random_uuid(),
    now() + p_end - interval '14 days', now() + p_end - interval '14 days');
  select pg_temp.add_link(p_case, p_end);
$$;
create function pg_temp.add_unsent_photo(p_case integer, p_photo integer, p_topic text default 'heizung') returns void
language sql as $$
  insert into public.photo_case_files (id, organization_id, case_id, topic, slot, title, storage_path, size_bytes)
  values (pg_temp.id(4, p_case, p_photo), pg_temp.organization_of(p_case), pg_temp.id(1, p_case), p_topic, 'geraet', 'Foto',
    pg_temp.photo_path(p_case, p_photo), 1000);
  update public.photo_cases set photos_at = now() - interval '20 days'
  where id = pg_temp.id(1, p_case) and organization_id = pg_temp.organization_of(p_case) and p_topic <> 'nachgereicht';
$$;
-- A photo the customer sent, as a document of the Anfrage; p_round is the answer it came with.
create function pg_temp.add_sent_photo(p_case integer, p_photo integer, p_round integer default 0) returns void
language sql as $$
  insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category, mime_type,
    size_bytes, uploaded_by)
  select pg_temp.id(5, p_case, p_photo), organization.id, pg_temp.photo_path(p_case, p_photo),
    format('Foto %s-%s.jpg', p_case, p_photo), format('Foto %s-%s.jpg', p_case, p_photo), 'photo', 'image/jpeg', 1000,
    organization.admin_id
  from public.organizations organization where organization.id = pg_temp.organization_of(p_case);
  insert into public.document_links (organization_id, document_id, request_id, created_by)
  select document.organization_id, document.id, pg_temp.id(2, p_case), document.uploaded_by
  from public.documents document where document.id = pg_temp.id(5, p_case, p_photo);
  insert into public.photo_case_files (id, organization_id, case_id, round_id, topic, slot, title, document_id, size_bytes)
  values (pg_temp.id(4, p_case, p_photo), pg_temp.organization_of(p_case), pg_temp.id(1, p_case),
    case when p_round > 0 then pg_temp.id(3, p_case, p_round) end,
    case when p_round > 0 then 'nachgereicht' else 'heizung' end, 'geraet', 'Foto', pg_temp.id(5, p_case, p_photo), 1000);
$$;
-- The case was sent with one photo. Its Anfrage is open, or was closed p_closed_ago.
create function pg_temp.send_case(p_case integer, p_closed_ago interval default null) returns void language sql as $$
  insert into public.client_requests (id, organization_id, request_number, summary, client_id, status, closed_reason,
    closed_by, closed_at)
  select pg_temp.id(2, p_case), organization.id, 'ANF-FRIST-' || p_case, 'Heizung bleibt kalt',
    case when p_case < 80 then '12840000-0000-4000-8000-000000000020'::uuid end,
    case when p_closed_ago is null then 'offen' else 'geschlossen' end::public.request_status,
    case when p_closed_ago is not null then 'kein_bedarf' end::public.request_close_reason,
    case when p_closed_ago is not null then organization.admin_id end, now() - p_closed_ago
  from public.organizations organization where organization.id = pg_temp.organization_of(p_case);
  update public.photo_cases photo_case
  set received_at = photo_case.link_issued_at, photos_at = photo_case.link_issued_at, request_id = pg_temp.id(2, p_case)
  where photo_case.id = pg_temp.id(1, p_case) and photo_case.organization_id = pg_temp.organization_of(p_case);
  select pg_temp.add_sent_photo(p_case, 1);
$$;
-- A further request, the first one of a case oldest. p_state: offen, ersetzt or beantwortet.
create function pg_temp.ask(p_case integer, p_round integer, p_state text, p_end interval) returns void language sql as $$
  insert into public.photo_case_rounds (id, organization_id, case_id, attempt_key, wanted, asked_at, link_issued_at,
    ended_at, answered_at, answer)
  values (pg_temp.id(3, p_case, p_round), pg_temp.organization_of(p_case), pg_temp.id(1, p_case), gen_random_uuid(),
    'Typenschild', now() - interval '300 days' + p_round * interval '1 hour', now() + p_end - interval '14 days',
    case when p_state = 'ersetzt' then now() - interval '20 days' end,
    case when p_state = 'beantwortet' then now() - interval '20 days' end,
    case when p_state = 'beantwortet' then 'Es klebt unten.' end);
  select pg_temp.add_link(p_case, p_end, p_round);
$$;

-- What each case waits for, and what the job has to do with it.
create temporary table expected (number integer primary key, label text not null, step text) on commit drop;
insert into expected values
(1, 'never sent, the link ended 90 days ago', 'case'),
(2, 'never sent, the link ended a second less than 90 days ago', null),
(3, 'never sent, a further link ended 89 days ago', null),
(4, 'an unsent photo, the link ended a day ago', 'photos'),
(5, 'an unsent photo, the link ended a second less than a day ago', null),
(6, 'an unsent photo, a further link still works', null),
(7, 'an unsent photo, a code still works', null),
(10, 'sent, closed 90 days ago', 'case'),
(11, 'sent, closed a second less than 90 days ago', null),
(12, 'sent, the Anfrage is open since long ago', null),
(13, 'sent, the Anfrage is open and so is a further request nobody answered', null),
(14, 'an unsent photo of a further request, its link ended a day ago', 'photos'),
(15, 'an unsent photo of a further request, its link ended a second less than a day ago', null),
(16, 'an unsent photo of a further request, the link of the request it replaced still works', null),
(17, 'an unsent photo of a further request, only links that no longer lead to it work', 'photos'),
(18, 'closed long ago, a link of a further request still works', null),
(19, 'closed long ago, the last link of a further request nobody answered just ended', 'case'),
(20, 'converted long ago', null),
(21, 'closed long ago, with a Wiedervorlage and an unsent photo', 'photos'),
(22, 'closed long ago, with an Angebot', null),
(23, 'closed long ago and open again', null),
(24, 'closed long ago, opened and closed again today', null),
(80, 'never sent, long ago, of an organization whose release ended', 'case'),
(81, 'sent and open, of an organization whose release ended', null),
(82, 'an unsent photo, the link still works, of an organization whose release ended', null);

select pg_temp.add_case(1, '-90 days');
select pg_temp.add_unsent_photo(1, 1);
select pg_temp.add_case(2, '-90 days 1 second');
select pg_temp.add_case(3, '-200 days');
select pg_temp.add_link(3, '-89 days');
select pg_temp.add_case(4, '-1 day');
select pg_temp.add_unsent_photo(4, 1);
select pg_temp.add_case(5, '-1 day 1 second');
select pg_temp.add_unsent_photo(5, 1);
select pg_temp.add_case(6, '-10 days');
select pg_temp.add_unsent_photo(6, 1);
select pg_temp.add_link(6, '1 second');
select pg_temp.add_case(7, '-10 days');
select pg_temp.add_unsent_photo(7, 1);
select pg_temp.add_link(7, '1 second', 0, 'code');
-- The first sending and an answer, each with a photo.
select pg_temp.add_case(10, '-200 days');
select pg_temp.send_case(10, '90 days');
select pg_temp.ask(10, 1, 'beantwortet', '-150 days');
select pg_temp.add_sent_photo(10, 2, 1);
select pg_temp.add_case(11, '-200 days');
select pg_temp.send_case(11, '90 days -1 second');
select pg_temp.add_case(12, '-200 days');
select pg_temp.send_case(12);
select pg_temp.add_case(13, '-200 days');
select pg_temp.send_case(13);
select pg_temp.ask(13, 1, 'offen', '-150 days');
select pg_temp.add_case(14, '-200 days');
select pg_temp.send_case(14);
select pg_temp.ask(14, 1, 'offen', '-1 day');
select pg_temp.add_unsent_photo(14, 2, 'nachgereicht');
select pg_temp.add_case(15, '-200 days');
select pg_temp.send_case(15);
select pg_temp.ask(15, 1, 'offen', '-1 day 1 second');
select pg_temp.add_unsent_photo(15, 2, 'nachgereicht');
select pg_temp.add_case(16, '-200 days');
select pg_temp.send_case(16);
select pg_temp.ask(16, 1, 'ersetzt', '1 second');
select pg_temp.ask(16, 2, 'offen', '-10 days');
select pg_temp.add_unsent_photo(16, 2, 'nachgereicht');
select pg_temp.add_case(17, '10 days');
select pg_temp.send_case(17);
select pg_temp.ask(17, 1, 'beantwortet', '10 days');
select pg_temp.ask(17, 2, 'offen', '-10 days');
select pg_temp.add_unsent_photo(17, 2, 'nachgereicht');
select pg_temp.add_case(18, '-200 days');
select pg_temp.send_case(18, '180 days');
select pg_temp.ask(18, 1, 'offen', '1 second');
select pg_temp.add_unsent_photo(18, 2, 'nachgereicht');
select pg_temp.add_case(19, '-200 days');
select pg_temp.send_case(19, '180 days');
select pg_temp.ask(19, 1, 'offen', '-1 second');
select pg_temp.add_unsent_photo(19, 2, 'nachgereicht');
select pg_temp.add_case(20, '-200 days');
select pg_temp.send_case(20);
select public.convert_client_request_to_job('12840000-0000-4000-8000-000000000010', '12840000-0000-4000-8000-000000000001',
  pg_temp.id(2, 20), '{"title": "Heizung", "job_number": "FRIST-20", "client_id": "12840000-0000-4000-8000-000000000020"}',
  '{}', current_date, '{}', '[]', '{}', 'fingerprint', null, null, false, null, false);
update public.client_requests set converted_at = now() - interval '180 days'
where id = pg_temp.id(2, 20) and organization_id = '12840000-0000-4000-8000-000000000010';
select pg_temp.add_case(21, '-200 days');
select pg_temp.send_case(21, '180 days');
select pg_temp.ask(21, 1, 'offen', '-10 days');
select pg_temp.add_unsent_photo(21, 2, 'nachgereicht');
insert into public.client_follow_ups (organization_id, client_id, source_type, source_id, title, owner_user_id, due_at,
  created_by, updated_by)
values ('12840000-0000-4000-8000-000000000010', '12840000-0000-4000-8000-000000000020', 'request', pg_temp.id(2, 21),
  'Noch einmal anrufen', '12840000-0000-4000-8000-000000000001', now(), '12840000-0000-4000-8000-000000000001',
  '12840000-0000-4000-8000-000000000001');
select pg_temp.add_case(22, '-200 days');
select pg_temp.send_case(22);
select public.create_offer('12840000-0000-4000-8000-000000000001', '12840000-0000-4000-8000-000000000010', gen_random_uuid(),
  'Neue Heizung', '12840000-0000-4000-8000-000000000020', null, null, 'request', pg_temp.id(2, 22));
update public.client_requests set status = 'geschlossen', closed_reason = 'kein_bedarf',
  closed_by = '12840000-0000-4000-8000-000000000001', closed_at = now() - interval '180 days'
where id = pg_temp.id(2, 22) and organization_id = '12840000-0000-4000-8000-000000000010';
select pg_temp.add_case(23, '-200 days');
select pg_temp.send_case(23, '180 days');
select pg_temp.add_case(24, '-200 days');
select pg_temp.send_case(24, '180 days');
select pg_temp.expect('a case closed long ago is due before it opens again', app_private.photo_case_retention_step(photo_case), 'case')
from public.photo_cases photo_case where photo_case.id in (pg_temp.id(1, 23), pg_temp.id(1, 24));
select public.reopen_client_request('12840000-0000-4000-8000-000000000001', '12840000-0000-4000-8000-000000000010',
  pg_temp.id(2, number)) from unnest(array[23, 24]) as number;
select public.close_client_request('12840000-0000-4000-8000-000000000001', '12840000-0000-4000-8000-000000000010',
  pg_temp.id(2, 24), 'kein_bedarf', null);
select pg_temp.add_case(80, '-200 days');
select pg_temp.add_unsent_photo(80, 1);
select pg_temp.add_case(81, '-200 days');
select pg_temp.send_case(81);
select pg_temp.add_case(82, '1 day');
select pg_temp.add_unsent_photo(82, 1);

-- Cases 1 and 10 are due in full. Case 4 loses only its unsent photo.
insert into app_private.photo_case_removals (case_id, organization_id, file_id)
select pg_temp.id(1, number), pg_temp.organization_of(number), pg_temp.id(4, number, 3)
from unnest(array[1, 4, 10]) as number;

grant select on expected to service_role;
grant execute on function pg_temp.expect(text, anyelement, anyelement), pg_temp.id(integer, integer, integer),
  pg_temp.organization_of(integer) to service_role;
set local role service_role;
create function pg_temp.due_cases() returns integer[] language plpgsql as $$
declare
  v_after uuid;
  v_page uuid[];
  v_due uuid[] := '{}';
begin
  loop
    v_page := array(select due.id from public.list_photo_cases_due_for_retention(2, v_after) due);
    exit when cardinality(v_page) = 0;
    v_due := v_due || v_page;
    v_after := v_page[cardinality(v_page)];
  end loop;
  return array(select expected.number from expected where pg_temp.id(1, expected.number) = any (v_due) order by expected.number);
end;
$$;
do $$
declare
  v_case record;
begin
  for v_case in
    select expected.*, app_private.photo_case_retention_step(photo_case) as found
    from expected join public.photo_cases photo_case on photo_case.id = pg_temp.id(1, expected.number)
  loop
    perform pg_temp.expect(v_case.label, v_case.found, v_case.step);
  end loop;
end;
$$;
select pg_temp.expect('the job lists every due case page by page', pg_temp.due_cases(),
  array(select number from expected where step is not null order by number));

-- A case under another organization's id is nothing to delete, and one that is not due stays whole.
select pg_temp.expect('a case named under another organization',
  public.apply_photo_case_retention('12840000-0000-4000-8000-000000000011', pg_temp.id(1, 1)), 'not_due');
do $$
declare
  v_case record;
begin
  for v_case in select * from expected order by number desc loop
    perform pg_temp.expect('the job on: ' || v_case.label,
      public.apply_photo_case_retention(pg_temp.organization_of(v_case.number), pg_temp.id(1, v_case.number)),
      case v_case.step when 'case' then 'case_deleted' when 'photos' then 'photos_deleted' else 'not_due' end);
  end loop;
  for v_case in select * from expected where step is not null loop
    perform pg_temp.expect('a repeat on: ' || v_case.label,
      public.apply_photo_case_retention(pg_temp.organization_of(v_case.number), pg_temp.id(1, v_case.number)), 'not_due');
  end loop;
end;
$$;
select pg_temp.expect('nothing is due after the job', pg_temp.due_cases(), '{}'::integer[]);
reset role;

-- A due case left nothing behind; every other one kept its case, its Anfrage and each photo that was sent.
do $$
declare
  v_case record;
begin
  for v_case in select * from expected loop
    perform pg_temp.expect('what stays of: ' || v_case.label, concat_ws(' ',
      (select count(*) from public.photo_cases where id = pg_temp.id(1, v_case.number)),
      (select count(*) from public.photo_case_tokens where case_id = pg_temp.id(1, v_case.number)) > 0,
      (select count(*) from public.client_requests where id = pg_temp.id(2, v_case.number)),
      (select count(*) from public.documents where organization_id = pg_temp.organization_of(v_case.number)
        and storage_path like '%/fotos/' || pg_temp.id(1, v_case.number) || '/%'),
      (select count(*) from public.photo_case_files where case_id = pg_temp.id(1, v_case.number) and document_id is null)
    ), case
      when v_case.step = 'case' then '0 f 0 0 0'
      when v_case.number in (5, 6, 7, 82) then '1 t 0 0 1'
      when v_case.number in (15, 16, 18) then '1 t 1 1 1'
      when v_case.number in (2, 3, 4) then '1 t 0 0 0'
      else '1 t 1 1 0'
    end);
  end loop;
end;
$$;
select pg_temp.expect('removed photo ids stay until the job deletes their case', array(
  select case_id from app_private.photo_case_removals
  where organization_id = pg_temp.organization_of(4)
), array[pg_temp.id(1, 4)]);
select pg_temp.expect('no further request outlives its case', (select count(*) from public.photo_case_rounds
  where case_id in (pg_temp.id(1, 10), pg_temp.id(1, 19))), 0::bigint);
select pg_temp.expect('each deleted file waits eight days for the purge', array(
  select queued.storage_path from public.storage_purge_queue queued
  where queued.organization_id in ('12840000-0000-4000-8000-000000000010', '12840000-0000-4000-8000-000000000011')
    and queued.purge_after = now() + interval '8 days'
  order by queued.storage_path
), array(
  select pg_temp.photo_path(deleted.number, deleted.photo)
  from (values (1, 1), (4, 1), (10, 1), (10, 2), (14, 2), (17, 2), (19, 1), (19, 2), (21, 2), (80, 1)) as deleted (number, photo)
  order by 1
));
-- A case whose photos went stands where it stood before them.
select pg_temp.expect('the stage of a case without its photos', (select photos_at from public.photo_cases
  where id = pg_temp.id(1, 4)), null);
-- The history of the sent photos names nobody, and no word of the customer.
select pg_temp.expect('the history of the deleted photos', (
  select array_agg(event.event_payload ->> 'displayName' order by event.event_payload ->> 'displayName')
  from public.document_audit_events event
  where event.organization_id = '12840000-0000-4000-8000-000000000010' and event.event_type = 'permanently_deleted'
    and event.actor_id is null
), array['Foto 10-1.jpg', 'Foto 10-2.jpg', 'Foto 19-1.jpg']);
-- The job holds the lock a registration of the same id waits for: taking it again adds none.
do $$
declare
  v_held bigint := (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid());
begin
  perform app_private.lock_document_id(document_id)
  from unnest(array[pg_temp.id(5, 10, 1), pg_temp.id(5, 10, 2), pg_temp.id(5, 19, 1)]) as document_id;
  perform pg_temp.expect('the lock on the id of each deleted photo',
    (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()), v_held);
end;
$$;
select pg_temp.expect('the customer record stays', (select count(*) from public.clients
  where id = '12840000-0000-4000-8000-000000000020'), 1::bigint);

-- The 90 days of a case that was opened again count from its last closing.
update public.client_requests set closed_at = now() - interval '90 days'
where id = pg_temp.id(2, 24) and organization_id = '12840000-0000-4000-8000-000000000010';
select pg_temp.expect('90 days after the last closing',
  public.apply_photo_case_retention('12840000-0000-4000-8000-000000000010', pg_temp.id(1, 24)), 'case_deleted');

-- The original a phone uploaded goes after one day, every other key after eight, and a repeat never shortens it.
select public.queue_storage_purge('12840000-0000-4000-8000-000000000010', array[
  '12840000-0000-4000-8000-000000000010/staging/fotos/a.jpg', '12840000-0000-4000-8000-000000000010/staging/a.jpg',
  '12840000-0000-4000-8000-000000000010/a/staging/fotos/a.jpg']);
update public.storage_purge_queue set purge_after = now() + interval '2 days'
where storage_path = '12840000-0000-4000-8000-000000000010/staging/fotos/a.jpg';
select public.queue_storage_purge('12840000-0000-4000-8000-000000000010', array[
  '12840000-0000-4000-8000-000000000010/staging/fotos/a.jpg', '12840000-0000-4000-8000-000000000010/staging/fotos/b.jpg']);
select pg_temp.expect('how long an uploaded original waits', (
  select string_agg(right(queued.storage_path, -37) || ' ' || extract(day from queued.purge_after - now()), ', '
    order by queued.storage_path)
  from public.storage_purge_queue queued
  where queued.storage_path like '12840000-0000-4000-8000-000000000010/%staging/%'
), 'a/staging/fotos/a.jpg 8, staging/a.jpg 8, staging/fotos/a.jpg 2, staging/fotos/b.jpg 1');

-- A phone repeats its upload after the purge claimed the original and before the purge completes it: the entry stays,
-- because the phone may store the original again. Once it is due again, the purge takes it and completes it.
do $$
declare
  v_original constant text := '12840000-0000-4000-8000-000000000010/staging/fotos/b.jpg';
  v_other constant text := '12840000-0000-4000-8000-000000000011/staging/fotos/other.jpg';
  v_claimed uuid[];
begin
  -- storage_purge.sql tests the global claim. Set up its result for this original alone so a parallel
  -- test's due uploads remain available to that test.
  perform public.queue_storage_purge('12840000-0000-4000-8000-000000000011', array[v_other]);
  update public.storage_purge_queue set purge_after = now() where storage_path = v_other;
  update public.storage_purge_queue set purge_after = now(), last_attempt_at = now(), attempts = attempts + 1
  where storage_path = v_original returning array[id] into strict v_claimed;
  perform public.queue_storage_purge('12840000-0000-4000-8000-000000000010', array[v_original]);
  perform public.complete_storage_purge(v_claimed);
  perform pg_temp.expect('an original queued again after the claim', (
    select queued.purge_after from public.storage_purge_queue queued where queued.storage_path = v_original
  ), now() + interval '1 day');

  update public.storage_purge_queue set purge_after = now(), last_attempt_at = now(), attempts = attempts + 1
  where storage_path = v_original returning array[id] into strict v_claimed;
  perform public.complete_storage_purge(v_claimed);
  perform pg_temp.expect('the other organization still has its due original unclaimed', (
    select attempts from public.storage_purge_queue where storage_path = v_other
  ), 0);
  perform pg_temp.expect('the completed original left the queue', (
    select count(*) from public.storage_purge_queue
    where organization_id = '12840000-0000-4000-8000-000000000010' and storage_path = v_original
  ), 0::bigint);
end;
$$;

-- Deleting an organization takes its cases along, and each of their files waits for the purge.
select public.delete_organization_with_files('12840000-0000-4000-8000-000000000011', '12840000-0000-4000-8000-000000000002',
  'Haustechnik ohne Freigabe GmbH', '{}');
select pg_temp.expect('what the deleted organization left', (
  select count(*) from public.photo_cases where organization_id = '12840000-0000-4000-8000-000000000011'
) + (select count(*) from public.photo_case_files where organization_id = '12840000-0000-4000-8000-000000000011')
  + (select count(*) from public.photo_case_tokens where organization_id = '12840000-0000-4000-8000-000000000011'), 0::bigint);
select pg_temp.expect('the files of the deleted organization wait for the purge', (
  select count(*) from public.storage_purge_queue
  where organization_id = '12840000-0000-4000-8000-000000000011'
    and storage_path in (pg_temp.photo_path(81, 1), pg_temp.photo_path(82, 1))
), 2::bigint);

rollback;
