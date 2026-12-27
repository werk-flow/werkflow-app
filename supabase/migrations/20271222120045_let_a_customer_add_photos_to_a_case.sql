-- The photos a customer adds to a case of „Fotos vor der Fahrt“ (werk-flow/werkflow-planning#1277).
--
-- 1. photo_case_files: one row per stored photo, for one motif of one topic. Until the case is sent the row owns the
--    object; sending turns the photo into a document of the Anfrage, which owns it from then on.
-- 2. Every deleted row that still owns its object queues it for the purge in the same transaction, whether the
--    customer removed the photo, the office deleted the case or a job cleans up.
-- 3. reserve_photo_case_file, store_photo_case_file and remove_photo_case_file, each under the lock of the case.
--    Organization and case come from the link's row; the organization the server read is only compared with it.
-- 4. send_photo_case keeps its signature and files the photos of the sent topic with the Anfrage.
--
-- Expand-only: new tables and functions. send_photo_case does the same for a case without photos.
--
-- Prevention: Tier 1 (the checks, the trigger and the grants), Tier 2 supabase/tests/photo_cases.sql.

create table public.photo_case_files (
  -- The page names the photo once, so a repeat after a lost answer finds it. Another case never collides with it.
  id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  case_id uuid not null,
  topic text not null check (topic in ('heizung', 'wasser', 'bad', 'anderes')),
  slot text not null check (slot ~ '^[a-z]{1,20}$'),
  -- What the page asked for, as the office reads it.
  title text not null check (length(btrim(title)) between 1 and 60),
  storage_path text,
  size_bytes integer not null check (size_bytes between 1 and 6291456),
  document_id uuid,
  created_at timestamptz not null default now(),
  primary key (case_id, id),
  constraint photo_case_files_slot_key unique (case_id, topic, slot),
  constraint photo_case_files_document_key unique (document_id, organization_id),
  constraint photo_case_files_one_owner check (num_nonnulls(storage_path, document_id) = 1),
  constraint photo_case_files_path_in_case check (
    storage_path = organization_id::text || '/fotos/' || case_id::text || '/' || id::text || '.jpg'
  ),
  foreign key (case_id, organization_id) references public.photo_cases (id, organization_id) on delete cascade,
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete cascade
);
create index photo_case_files_organization_case_idx on public.photo_case_files (organization_id, case_id);

alter table public.photo_case_files enable row level security;
revoke all on public.photo_case_files from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.photo_case_files to service_role;

-- Photos the customer removed or replaced. A removal can arrive before registration.
-- Keep the ids off the case row that the office and the export read.
create table app_private.photo_case_removals (
  case_id uuid not null,
  organization_id uuid not null,
  file_id uuid not null,
  primary key (case_id, organization_id, file_id),
  foreign key (case_id, organization_id) references public.photo_cases (id, organization_id) on delete cascade
);
alter table app_private.photo_case_removals enable row level security;
revoke all on app_private.photo_case_removals from public, anon, authenticated, service_role;
grant select, insert on app_private.photo_case_removals to service_role;

create function app_private.queue_photo_case_file_purge()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform public.queue_storage_purge(old.organization_id, array[old.storage_path]);
  return null;
end;
$$;
revoke all on function app_private.queue_photo_case_file_purge() from public, anon, authenticated;
create trigger queue_photo_case_file_purge after delete on public.photo_case_files
  for each row when (old.storage_path is not null) execute function app_private.queue_photo_case_file_purge();

-- The case a valid link of this organization opens and that was not sent yet, held until commit.
-- Refusals: photo_link_invalid, photo_case_received.
create function app_private.lock_unsent_photo_case(p_organization_id uuid, p_link_hash text)
returns public.photo_cases language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_photo_case_by_link(p_link_hash);
begin
  if v_case.organization_id is distinct from p_organization_id then raise exception 'photo_link_invalid'; end if;
  if v_case.received_at is not null then raise exception 'photo_case_received'; end if;
  return v_case;
end;
$$;
revoke all on function app_private.lock_unsent_photo_case(uuid, text) from public, anon, authenticated;
grant execute on function app_private.lock_unsent_photo_case(uuid, text) to service_role;

-- Notes when the first photo arrived, and forgets it with the last one. It always writes the case, so the office's
-- page hears of every photo. The caller holds the case's row.
create function app_private.note_photo_case_files(p_organization_id uuid, p_case_id uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.photo_cases photo_case set photos_at = case
    when exists (
      select 1 from public.photo_case_files file
      where file.organization_id = p_organization_id and file.case_id = p_case_id
    ) then coalesce(photo_case.photos_at, now())
  end
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
$$;
revoke all on function app_private.note_photo_case_files(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.note_photo_case_files(uuid, uuid) to service_role;

-- Before an upload is signed: queues the keys it may write, so an upload that breaks off leaves nothing behind. The
-- purge spares the key a row holds by then. Answers true for a photo that is already stored, which needs no upload.
-- Refusals: photo_link_invalid, photo_case_received.
create function public.reserve_photo_case_file(
  p_organization_id uuid, p_link_hash text, p_file_id uuid, p_upload_paths text[]
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_unsent_photo_case(p_organization_id, p_link_hash);
begin
  if exists (
    select 1 from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id
  ) then return true; end if;
  perform public.queue_storage_purge(p_organization_id, p_upload_paths);
  return false;
end;
$$;
revoke all on function public.reserve_photo_case_file(uuid, text, uuid, text[]) from public, anon, authenticated;
grant execute on function public.reserve_photo_case_file(uuid, text, uuid, text[]) to service_role;

-- Records a photo the server checked and stored under its key. It takes the place of an earlier one of the same
-- motif, which then counts as removed, so its own late repeat cannot bring it back. A repeat finds its own row and
-- changes nothing.
-- Refusals: photo_link_invalid, photo_case_received, photo_missing.
create function public.store_photo_case_file(
  p_organization_id uuid,
  p_link_hash text,
  p_file_id uuid,
  p_topic text,
  p_slot text,
  p_title text,
  p_storage_path text,
  p_size_bytes integer
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_unsent_photo_case(p_organization_id, p_link_hash);
begin
  if exists (
    select 1 from app_private.photo_case_removals removal
    where removal.organization_id = p_organization_id and removal.case_id = v_case.id and removal.file_id = p_file_id
  ) then raise exception 'photo_missing'; end if;
  if exists (
    select 1 from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id
  ) then return; end if;
  with replaced as (
    delete from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = v_case.id
      and file.topic = p_topic and file.slot = p_slot
    returning file.case_id, file.organization_id, file.id
  )
  insert into app_private.photo_case_removals (case_id, organization_id, file_id)
  select replaced.case_id, replaced.organization_id, replaced.id from replaced;
  insert into public.photo_case_files (
    id, organization_id, case_id, topic, slot, title, storage_path, size_bytes
  ) values (p_file_id, p_organization_id, v_case.id, p_topic, p_slot, p_title, p_storage_path, p_size_bytes);
  perform app_private.note_photo_case_files(p_organization_id, v_case.id);
end;
$$;
revoke all on function public.store_photo_case_file(uuid, text, uuid, text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.store_photo_case_file(uuid, text, uuid, text, text, text, text, integer)
  to service_role;

-- Remember the removal under the same case lock as registration, even when the photo has no row yet.
-- Refusals: photo_link_invalid, photo_case_received.
create function public.remove_photo_case_file(p_organization_id uuid, p_link_hash text, p_file_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_unsent_photo_case(p_organization_id, p_link_hash);
begin
  insert into app_private.photo_case_removals (case_id, organization_id, file_id)
  values (v_case.id, p_organization_id, p_file_id) on conflict do nothing;
  delete from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id;
  if found then perform app_private.note_photo_case_files(p_organization_id, v_case.id); end if;
end;
$$;
revoke all on function public.remove_photo_case_file(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.remove_photo_case_file(uuid, text, uuid) to service_role;

-- Filing runs as the service role, which already reads the library.
grant execute on function app_private.free_document_name(uuid, uuid, text),
  app_private.is_document_name_taken(uuid, uuid, text) to service_role;

-- Turns the photos of the sent topic into documents of the Anfrage; the photos of a topic the customer left again go.
-- A document names a member: here the one who gave the link, else the organization's Admin. metadata.photoCaseId says
-- that the customer sent it, metadata.documentId that this is the photo and no copy, and the history entry has no actor. The caller holds the case's row.
create function app_private.file_photo_case_photos(
  p_case public.photo_cases, p_topic text, p_request_id uuid, p_request_number text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_member_id uuid;
  v_file public.photo_case_files;
  v_name text;
  v_document_id uuid;
  v_constraint text;
begin
  delete from public.photo_case_files file
  where file.organization_id = p_case.organization_id and file.case_id = p_case.id and file.topic <> p_topic;
  select coalesce(p_case.created_by, organization.admin_id) into v_member_id
  from public.organizations organization where organization.id = p_case.organization_id;

  for v_file in
    select file.* from public.photo_case_files file
    where file.organization_id = p_case.organization_id and file.case_id = p_case.id
    order by file.created_at, file.id
  loop
    v_document_id := gen_random_uuid();
    loop
      begin
        v_name := app_private.free_document_name(
          p_case.organization_id, null, v_file.title || ' zu ' || p_request_number || '.jpg'
        );
        insert into public.documents (
          id, organization_id, storage_path, original_file_name, display_name, category, mime_type, size_bytes,
          uploaded_by, metadata
        ) values (
          v_document_id, p_case.organization_id, v_file.storage_path, v_name, v_name, 'photo',
          'image/jpeg', v_file.size_bytes, v_member_id,
          jsonb_build_object('photoCaseId', p_case.id, 'documentId', v_document_id)
        );
        exit;
      exception when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
      end;
    end loop;
    insert into public.document_links (organization_id, document_id, request_id, created_by)
    values (p_case.organization_id, v_document_id, p_request_id, v_member_id);
    insert into public.document_audit_events (organization_id, document_id, event_type, event_payload)
    values (p_case.organization_id, v_document_id, 'uploaded', jsonb_build_object(
      'source', 'photo_case', 'photoCaseId', p_case.id, 'requestId', p_request_id, 'displayName', v_name,
      'sizeBytes', v_file.size_bytes, 'mimeType', 'image/jpeg'
    ));
    update public.photo_case_files file set document_id = v_document_id, storage_path = null
    where file.organization_id = p_case.organization_id and file.case_id = p_case.id and file.id = v_file.id;
  end loop;
  perform app_private.note_photo_case_files(p_case.organization_id, p_case.id);
end;
$$;
revoke all on function app_private.file_photo_case_photos(public.photo_cases, text, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.file_photo_case_photos(public.photo_cases, text, uuid, text) to service_role;

-- As in 20271222120041_let_a_customer_send_a_case_through_the_link.sql, and the photos of the sent topic become
-- documents of the Anfrage.
create or replace function public.send_photo_case(
  p_link_hash text,
  p_topic text,
  p_answers jsonb,
  p_summary text,
  p_details text,
  p_phone text,
  p_address text
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases;
  v_request_id uuid;
  v_request_number text;
  v_constraint text;
begin
  v_case := app_private.lock_photo_case_by_link(p_link_hash);
  if v_case.received_at is not null then return true; end if;

  -- The office may take the same number at this moment; the next one is free then.
  for v_attempt in 1..5 loop
    begin
      insert into public.client_requests (
        organization_id, request_number, caller_name, caller_phone, caller_address, summary, details, source
      ) values (
        v_case.organization_id, public.generate_request_number(v_case.organization_id), v_case.customer_name,
        coalesce(p_phone, v_case.customer_phone), p_address, p_summary, p_details, 'sonstiges'
      )
      returning id, request_number into v_request_id, v_request_number;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'client_requests_org_number_unique' or v_attempt = 5 then raise; end if;
    end;
  end loop;
  insert into public.client_request_events (organization_id, request_id, event_type, event_payload)
  values (v_case.organization_id, v_request_id, 'sent_by_customer', jsonb_build_object('photoCaseId', v_case.id));
  perform app_private.file_photo_case_photos(v_case, p_topic, v_request_id, v_request_number);

  update public.photo_cases photo_case set
    link_opened_at = coalesce(photo_case.link_opened_at, now()),
    received_at = now(),
    request_id = v_request_id,
    topic = p_topic,
    answers = p_answers
  where photo_case.organization_id = v_case.organization_id and photo_case.id = v_case.id;
  return false;
end;
$$;
revoke all on function public.send_photo_case(text, text, jsonb, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.send_photo_case(text, text, jsonb, text, text, text, text) to service_role;
