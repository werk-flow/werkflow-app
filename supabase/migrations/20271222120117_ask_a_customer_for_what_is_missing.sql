-- The office asks the customer of a sent case for what is missing, and the answer lands in the same case and the same
-- Anfrage (werk-flow/werkflow-planning#1279).
--
-- 1. photo_case_rounds: one row per further request, with the office's text, its own times and the customer's answer.
--    One is open per case. The case keeps the times of its first sending: received_at always means „was sent“.
-- 2. photo_case_tokens.round_id says which request a link was given for; null is the first round. What a link opens
--    follows from it, so no link of one round shows or changes the other's.
-- 3. photo_case_files.round_id says which answer a sent photo belongs to. A slot holds one photo until it is sent.
-- 4. photo_case_progress: where each case stands now. While a request is open, its times count and not the case's.
-- 5. ask_photo_case_customer for the office, open_photo_case_round and send_photo_case_round for the customer.
--    Every function locks the case, then its Anfrage, then the documents, as the deletion does.
--
-- Expand-only: a new table, a view, nullable columns and new functions. The replaced functions do the same as before
-- for a case without a further request.
--
-- Prevention: Tier 1 (the checks, the partial unique index and the grants), Tier 2 supabase/tests/photo_case_rounds.sql
-- and supabase/tests/photo_case_round_concurrency.sql.

create table public.photo_case_rounds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  case_id uuid not null,
  -- The key of the dialog that asked: a repeat answers with a further link for the same request.
  attempt_key uuid not null,
  -- What is missing, in the office's words. The customer's page shows it as plain text.
  wanted text not null check (length(btrim(wanted)) between 1 and 500),
  asked_by uuid references auth.users (id) on delete set null,
  asked_at timestamptz not null default clock_timestamp(),
  -- The latest link; the reminder counts from here.
  link_issued_at timestamptz not null default now(),
  opened_at timestamptz,
  photos_at timestamptz,
  -- A newer request took its place, or the office took it back. No function takes one back yet.
  ended_at timestamptz,
  answered_at timestamptz,
  answer text check (length(btrim(answer)) between 1 and 2000),
  constraint photo_case_rounds_case_key unique (id, case_id, organization_id),
  constraint photo_case_rounds_attempt_key unique (organization_id, attempt_key),
  constraint photo_case_rounds_answer_needs_time check (answer is null or answered_at is not null),
  foreign key (case_id, organization_id) references public.photo_cases (id, organization_id) on delete cascade
);
create index photo_case_rounds_case_idx on public.photo_case_rounds (case_id, organization_id, asked_at desc);
create index photo_case_rounds_asked_by_idx on public.photo_case_rounds (asked_by);
create unique index photo_case_rounds_one_open_idx on public.photo_case_rounds (case_id)
  where ended_at is null and answered_at is null;

alter table public.photo_case_rounds enable row level security;
revoke all on public.photo_case_rounds from public, anon, authenticated, service_role;
grant select, insert, update on public.photo_case_rounds to service_role;

alter table public.photo_case_tokens add column round_id uuid;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_tokens, and the one that writes a link leaves the new column null
alter table public.photo_case_tokens add constraint photo_case_tokens_round_fk
  foreign key (round_id, case_id, organization_id)
  references public.photo_case_rounds (id, case_id, organization_id) on delete cascade not valid;
create index photo_case_tokens_round_idx on public.photo_case_tokens (round_id, case_id, organization_id)
  where round_id is not null;

alter table public.photo_case_files add column round_id uuid;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_files, and the one that stores a photo leaves the new column null
alter table public.photo_case_files add constraint photo_case_files_round_fk
  foreign key (round_id, case_id, organization_id)
  references public.photo_case_rounds (id, case_id, organization_id) on delete cascade not valid;
create index photo_case_files_round_idx on public.photo_case_files (round_id, case_id, organization_id)
  where round_id is not null;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_files; the replacement below accepts every topic the first round stores
alter table public.photo_case_files drop constraint photo_case_files_topic_check;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_files, and the check only adds one topic to the four it had
alter table public.photo_case_files add constraint photo_case_files_topic_check
  check (topic in ('heizung', 'wasser', 'bad', 'anderes', 'nachgereicht')) not valid;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_files; the index below keeps the rule for every photo that is not sent yet
alter table public.photo_case_files drop constraint photo_case_files_slot_key;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_files, and the dropped constraint held the same rule for more rows
create unique index photo_case_files_unsent_slot_idx on public.photo_case_files (case_id, topic, slot)
  where document_id is null;

-- Where each case stands on its way: an open request counts instead of the first round. `received_at` is when the case
-- was last complete, so it is empty while something is missing; `sent_at` says whether it was sent.
create view public.photo_case_progress with (security_invoker = true) as
select
  photo_case.id,
  photo_case.organization_id,
  photo_case.customer_name,
  photo_case.customer_phone,
  photo_case.topic,
  photo_case.request_id,
  -- When the customer first sent everything.
  photo_case.received_at as sent_at,
  -- Null without an Anfrage. A decided one waits for nobody, so no reminder is due.
  request.status in ('offen', 'in_klaerung') as request_open,
  round.id as open_round_id,
  coalesce(round.asked_at, photo_case.created_at) as started_at,
  coalesce(round.link_issued_at, photo_case.link_issued_at) as link_issued_at,
  case when round.id is null then photo_case.link_opened_at else round.opened_at end as link_opened_at,
  case when round.id is null then photo_case.photos_at else round.photos_at end as photos_at,
  case when round.id is null then photo_case.checked_at end as checked_at,
  case when round.id is null then coalesce(
    (select max(answered.answered_at) from public.photo_case_rounds answered
      where answered.case_id = photo_case.id and answered.organization_id = photo_case.organization_id),
    photo_case.received_at
  ) end as received_at
from public.photo_cases photo_case
left join public.photo_case_rounds round
  on round.case_id = photo_case.id and round.organization_id = photo_case.organization_id
  and round.ended_at is null and round.answered_at is null
left join public.client_requests request
  on request.id = photo_case.request_id and request.organization_id = photo_case.organization_id;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: the view is created above, so no build reads it yet
revoke all on public.photo_case_progress from public, anon, authenticated, service_role;
grant select on public.photo_case_progress to service_role;

-- What a link stands for now. The caller holds the case's row.
--   ready      the first round, not sent yet
--   received   everything this link was given for has arrived
--   asked      a further request is open: round_id
--   withdrawn  the office took its request back
-- A link of a request that was replaced follows to the newest one. round_id is null for every link of the first round.
create function app_private.photo_link_state(
  p_case public.photo_cases, p_link_hash text, out state text, out round_id uuid
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_round public.photo_case_rounds;
begin
  select token.round_id into round_id from public.photo_case_tokens token
  where token.organization_id = p_case.organization_id and token.case_id = p_case.id
    and token.token_hash = p_link_hash and token.kind = 'link';
  if round_id is null then
    state := case when p_case.received_at is null then 'ready' else 'received' end;
    return;
  end if;
  select round.* into strict v_round from public.photo_case_rounds round
  where round.organization_id = p_case.organization_id and round.case_id = p_case.id and round.id = round_id;
  if v_round.answered_at is null then
    select round.* into strict v_round from public.photo_case_rounds round
    where round.organization_id = p_case.organization_id and round.case_id = p_case.id
    order by round.asked_at desc, round.id desc
    limit 1;
  end if;
  round_id := v_round.id;
  state := case
    when v_round.answered_at is not null then 'received'
    when v_round.ended_at is not null then 'withdrawn'
    else 'asked'
  end;
end;
$$;
revoke all on function app_private.photo_link_state(public.photo_cases, text) from public, anon, authenticated;
grant execute on function app_private.photo_link_state(public.photo_cases, text) to service_role;

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_cases, and the replacement keeps every parameter name and adds a trailing default, so each earlier call resolves to it
drop function app_private.add_photo_case_tokens(uuid, uuid, text, text);
-- As in 20271222120041_let_a_customer_send_a_case_through_the_link.sql, for the request the link is given for.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_cases, and the new parameter has a default, so an earlier call resolves to this function
create function app_private.add_photo_case_tokens(
  p_organization_id uuid, p_case_id uuid, p_link_hash text, p_code_hash text, p_round_id uuid default null
)
returns void language sql security invoker set search_path = '' as $$
  insert into public.photo_case_tokens (organization_id, case_id, round_id, kind, token_hash, expires_at)
  select p_organization_id, p_case_id, p_round_id, token.kind, token.token_hash, now() + token.holds_for
  from (values
    ('link', p_link_hash, interval '14 days'),
    ('code', p_code_hash, interval '24 hours')
  ) as token (kind, token_hash, holds_for)
  where token.kind = 'link' or token.token_hash is not null;
$$;
revoke all on function app_private.add_photo_case_tokens(uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function app_private.add_photo_case_tokens(uuid, uuid, text, text, uuid) to service_role;

-- As in 20271222120041_let_a_customer_send_a_case_through_the_link.sql; the link opens what the code was given for.
create or replace function public.redeem_photo_case_code(p_code_hash text, p_link_hash text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_code public.photo_case_tokens;
begin
  select token.* into v_code from public.photo_case_tokens token
  where token.token_hash = p_code_hash and token.kind = 'code' and token.expires_at > now();
  if found then
    -- The case first, as every other function locks it: a deletion or a second press waits here.
    perform 1 from public.photo_cases photo_case
    where photo_case.organization_id = v_code.organization_id and photo_case.id = v_code.case_id
    for update;
    delete from public.photo_case_tokens token
    where token.organization_id = v_code.organization_id and token.id = v_code.id;
    if found then
      perform app_private.add_photo_case_tokens(
        v_code.organization_id, v_code.case_id, p_link_hash, null, v_code.round_id
      );
    end if;
  end if;
  perform app_private.lock_photo_case_by_link(p_link_hash);
end;
$$;

-- As in 20271222120051_check_a_customers_photos_on_the_spot.sql for the first round; the open request notes its own
-- photos. It always writes the case, so the office's page hears of every change. The caller holds the case's row.
create or replace function app_private.note_photo_case_files(p_organization_id uuid, p_case_id uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.photo_case_rounds round set photos_at = case
    when exists (
      select 1 from public.photo_case_files file
      where file.organization_id = p_organization_id and file.case_id = p_case_id
        and file.topic = 'nachgereicht' and file.document_id is null
    ) then coalesce(round.photos_at, now())
  end
  where round.organization_id = p_organization_id and round.case_id = p_case_id
    and round.ended_at is null and round.answered_at is null;
  update public.photo_cases photo_case set
    photos_at = case when files.stored > 0 then coalesce(photo_case.photos_at, now()) end,
    checked_at = case when files.checked > 0 then coalesce(photo_case.checked_at, now()) end
  from (
    select count(*) as stored, count(file.readability) as checked from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = p_case_id and file.topic <> 'nachgereicht'
  ) files
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
$$;

-- What the page behind a link of a further request shows, by app_private.photo_link_state, with the office's text while
-- it asks. Notes the first opening. open_photo_case stays as it is for the links of the first round, so a page of the
-- build before this one reads the same answer. Refusal: photo_link_invalid, also for a link of the first round.
create function public.open_photo_case_round(p_organization_id uuid, p_link_hash text)
returns table (state text, round_id uuid, wanted text, photos jsonb)
language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_photo_case_by_link(p_link_hash);
  v_link record;
begin
  v_link := app_private.photo_link_state(v_case, p_link_hash);
  if v_case.organization_id is distinct from p_organization_id or v_link.round_id is null then
    raise exception 'photo_link_invalid';
  end if;
  if v_link.state = 'asked' then
    update public.photo_case_rounds round set opened_at = now()
    where round.organization_id = p_organization_id and round.id = v_link.round_id and round.opened_at is null;
    if found then perform app_private.note_photo_case_files(p_organization_id, v_case.id); end if;
  end if;
  -- A replacement or an answer between two reads must never pair one request with another's uploads.
  return query select v_link.state, v_link.round_id, (
    select round.wanted from public.photo_case_rounds round
    where v_link.state = 'asked' and round.organization_id = p_organization_id and round.id = v_link.round_id
  ), (
    select coalesce(jsonb_agg(jsonb_build_object('id', file.id, 'topic', file.topic, 'slot', file.slot)
      order by file.slot), '[]'::jsonb)
    from public.photo_case_files file
    where v_link.state = 'asked' and file.organization_id = p_organization_id and file.case_id = v_case.id
      and file.document_id is null and file.topic = 'nachgereicht'
  );
end;
$$;
revoke all on function public.open_photo_case_round(uuid, text) from public, anon, authenticated;
grant execute on function public.open_photo_case_round(uuid, text) to service_role;

-- As in 20271222120045_let_a_customer_add_photos_to_a_case.sql, for the case or the further request that waits for the
-- customer. Refusals: photo_link_invalid, photo_case_received, photo_case_withdrawn.
create or replace function app_private.lock_unsent_photo_case(p_organization_id uuid, p_link_hash text)
returns public.photo_cases language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_photo_case_by_link(p_link_hash);
  v_state text;
begin
  if v_case.organization_id is distinct from p_organization_id then raise exception 'photo_link_invalid'; end if;
  select link.state into v_state from app_private.photo_link_state(v_case, p_link_hash) link;
  if v_state = 'received' then raise exception 'photo_case_received'; end if;
  if v_state = 'withdrawn' then raise exception 'photo_case_withdrawn'; end if;
  return v_case;
end;
$$;

-- As in 20271222120045_let_a_customer_add_photos_to_a_case.sql. A sent photo keeps its place, and a photo for a further
-- request belongs to no topic of the first round.
-- Refusals: photo_link_invalid, photo_case_received, photo_case_withdrawn, photo_missing.
create or replace function public.store_photo_case_file(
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
  -- Only a further request still waits for a case that was sent.
  if (p_topic = 'nachgereicht') is distinct from (v_case.received_at is not null) then
    raise exception 'photo_link_invalid';
  end if;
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
      and file.topic = p_topic and file.slot = p_slot and file.document_id is null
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

-- As in 20271222120045_let_a_customer_add_photos_to_a_case.sql. A photo that was sent stays.
-- Refusals: photo_link_invalid, photo_case_received, photo_case_withdrawn.
create or replace function public.remove_photo_case_file(p_organization_id uuid, p_link_hash text, p_file_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_unsent_photo_case(p_organization_id, p_link_hash);
begin
  -- A removal can arrive before registration. A sent photo is no longer removable.
  insert into app_private.photo_case_removals (case_id, organization_id, file_id)
  select v_case.id, p_organization_id, p_file_id
  where not exists (
    select 1 from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id
      and file.document_id is not null
  ) on conflict do nothing;
  delete from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id
    and file.document_id is null;
  if found then perform app_private.note_photo_case_files(p_organization_id, v_case.id); end if;
end;
$$;

-- As in 20271222120045_let_a_customer_add_photos_to_a_case.sql, for the photos that are not sent yet. Of a further
-- request it files the photos its answer named; others may wait for a newer request.
create or replace function app_private.file_photo_case_photos(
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
  where file.organization_id = p_case.organization_id and file.case_id = p_case.id
    and file.topic <> p_topic and file.document_id is null;
  select coalesce(p_case.created_by, organization.admin_id) into v_member_id
  from public.organizations organization where organization.id = p_case.organization_id;

  for v_file in
    select file.* from public.photo_case_files file
    where file.organization_id = p_case.organization_id and file.case_id = p_case.id and file.document_id is null
      and (p_topic <> 'nachgereicht' or file.round_id is not null)
    order by file.created_at, file.id
  loop
    v_document_id := gen_random_uuid();
    loop
      begin
        -- The office may have cleared the Anfrage's number meanwhile.
        v_name := app_private.free_document_name(
          p_case.organization_id, null, concat(v_file.title, ' zu ' || p_request_number, '.jpg')
        );
        insert into public.documents (
          id, organization_id, storage_path, original_file_name, display_name, category, mime_type, size_bytes,
          uploaded_by, metadata
        ) values (
          v_document_id, p_case.organization_id, v_file.storage_path, v_name, v_name, 'photo',
          'image/jpeg', v_file.size_bytes, v_member_id,
          -- The organization export includes documents and rounds, but no unsent photo rows.
          jsonb_strip_nulls(jsonb_build_object('photoCaseId', p_case.id, 'documentId', v_document_id,
            'roundId', v_file.round_id))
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

-- As in 20271222120040_collect_photos_of_a_customer_before_the_visit.sql. A repeat after the customer sent is refused, also
-- while a further request is open: its caller would hand that link on as the first one.
-- Refusals: invalid_input, attempt_changed, photo_case_received, and those of issue_photo_case_link.
create or replace function public.create_photo_case(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_customer_name text,
  p_customer_phone text,
  p_link_hash text,
  p_code_hash text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_case_id uuid;
  v_received_at timestamptz;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'create_photo_case',
    jsonb_build_object('customerName', p_customer_name, 'customerPhone', p_customer_phone));
  if not v_first then
    select photo_case.id, photo_case.received_at into v_case_id, v_received_at from public.photo_cases photo_case
    where photo_case.organization_id = p_organization_id and photo_case.attempt_key = p_attempt_key
    for update;
    if v_received_at is not null then raise exception 'photo_case_received'; end if;
    perform public.issue_photo_case_link(p_actor_id, p_organization_id, v_case_id, p_link_hash, p_code_hash);
    return;
  end if;
  insert into public.photo_cases (organization_id, customer_name, customer_phone, attempt_key, created_by)
  values (p_organization_id, btrim(p_customer_name), nullif(btrim(p_customer_phone), ''), p_attempt_key, p_actor_id)
  returning id into v_case_id;
  perform app_private.add_photo_case_tokens(p_organization_id, v_case_id, p_link_hash, p_code_hash);
end;
$$;

-- As in 20271222120040_collect_photos_of_a_customer_before_the_visit.sql, and for the open request of a sent case.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_received.
create or replace function public.issue_photo_case_link(
  p_actor_id uuid,
  p_organization_id uuid,
  p_case_id uuid,
  p_link_hash text,
  p_code_hash text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_received_at timestamptz;
  v_round_id uuid;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  select photo_case.received_at into v_received_at from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if v_received_at is null then
    update public.photo_cases photo_case set link_issued_at = now()
    where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
  else
    update public.photo_case_rounds round set link_issued_at = now()
    where round.organization_id = p_organization_id and round.case_id = p_case_id
      and round.ended_at is null and round.answered_at is null
    returning round.id into v_round_id;
    if v_round_id is null then raise exception 'photo_case_received'; end if;
    perform app_private.note_photo_case_files(p_organization_id, p_case_id);
  end if;
  perform app_private.add_photo_case_tokens(p_organization_id, p_case_id, p_link_hash, p_code_hash, v_round_id);
end;
$$;

-- Asks the customer of a sent case for what is missing, while its Anfrage is open. p_replaces names the open request
-- the caller saw, so an answer or another person's request that came meanwhile is never replaced unread. A repeat under
-- the same key is a further link for the request the first call made, whatever p_replaces says: by then the caller may
-- see that request.
-- Refusals: invalid_input, attempt_changed, not_authorized, automation_not_released, photo_case_not_found,
-- photo_case_not_open, photo_case_changed, photo_case_received.
create function public.ask_photo_case_customer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_case_id uuid,
  p_attempt_key uuid,
  p_wanted text,
  p_replaces uuid,
  p_link_hash text,
  p_code_hash text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_request_id uuid;
  v_open_id uuid;
  v_round public.photo_case_rounds;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'ask_photo_case_customer',
    jsonb_build_object('caseId', p_case_id, 'wanted', p_wanted));
  select photo_case.request_id into v_request_id from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if not v_first then
    select round.* into strict v_round from public.photo_case_rounds round
    where round.organization_id = p_organization_id and round.attempt_key = p_attempt_key;
    -- The link would be one for whatever is open now, which another person may have asked for.
    if v_round.answered_at is not null then raise exception 'photo_case_received'; end if;
    if v_round.ended_at is not null then raise exception 'photo_case_changed'; end if;
    perform public.issue_photo_case_link(p_actor_id, p_organization_id, p_case_id, p_link_hash, p_code_hash);
    return;
  end if;

  -- Whoever makes work of the Anfrage or closes it waits here or came first.
  perform 1 from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_request_id
    and request.status in ('offen', 'in_klaerung')
  for share;
  if not found then raise exception 'photo_case_not_open'; end if;
  update public.photo_case_rounds round set ended_at = now()
  where round.organization_id = p_organization_id and round.case_id = p_case_id
    and round.ended_at is null and round.answered_at is null
  returning round.id into v_open_id;
  if v_open_id is distinct from p_replaces then raise exception 'photo_case_changed'; end if;

  insert into public.photo_case_rounds (organization_id, case_id, attempt_key, wanted, asked_by)
  values (p_organization_id, p_case_id, p_attempt_key, btrim(p_wanted), p_actor_id)
  returning * into v_round;
  perform app_private.note_photo_case_files(p_organization_id, p_case_id);
  perform app_private.add_photo_case_tokens(p_organization_id, p_case_id, p_link_hash, p_code_hash, v_round.id);
end;
$$;
revoke all on function public.ask_photo_case_customer(uuid, uuid, uuid, uuid, text, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.ask_photo_case_customer(uuid, uuid, uuid, uuid, text, uuid, text, text)
  to service_role;

-- The customer's answer to p_round_id, the request their page showed. It goes to the case's Anfrage whatever became of
-- that one: the text behind its description, the photos as documents, which also belong to the job, project or offer
-- the Anfrage became and to the work it was added to. A conversion to a Servicefall links no document of an Anfrage, so
-- neither does this. An answer to a request that was replaced meanwhile is kept under that request, and the newer one
-- stays open. A link answers the request it was given for and, until that one is answered, those that took its place.
-- p_photo_ids are the photos the page shows as arrived: one that is gone refuses, so none is lost unseen. Any other
-- photo waits for the open request, and goes when none is open. True tells the customer that this request was answered
-- before and nothing changed.
-- Refusals: photo_link_invalid, photo_case_received, photo_case_withdrawn, photo_missing.
create function public.send_photo_case_round(
  p_organization_id uuid, p_link_hash text, p_round_id uuid, p_answer text, p_photo_ids uuid[]
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_photo_case_by_link(p_link_hash);
  v_own public.photo_case_rounds;
  v_round public.photo_case_rounds;
  v_request public.client_requests;
  v_entry public.work_request_entries;
  v_sent integer;
begin
  if v_case.organization_id is distinct from p_organization_id then raise exception 'photo_link_invalid'; end if;
  select round.* into v_own from public.photo_case_rounds round
  join public.photo_case_tokens token on token.round_id = round.id and token.organization_id = round.organization_id
  where round.organization_id = p_organization_id and round.case_id = v_case.id
    and token.token_hash = p_link_hash and token.kind = 'link';
  if not found then raise exception 'photo_case_received'; end if;
  select round.* into v_round from public.photo_case_rounds round
  where round.organization_id = p_organization_id and round.case_id = v_case.id and round.id = p_round_id;
  if not found then raise exception 'photo_link_invalid'; end if;
  if v_round.id is distinct from v_own.id then
    if v_own.answered_at is not null then raise exception 'photo_case_received'; end if;
    if v_round.asked_at < v_own.asked_at then raise exception 'photo_link_invalid'; end if;
  end if;
  if v_round.answered_at is not null then return true; end if;
  if v_round.ended_at is not null and (app_private.photo_link_state(v_case, p_link_hash)).state = 'withdrawn' then
    raise exception 'photo_case_withdrawn';
  end if;

  select request.* into strict v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_case.request_id
  for update;
  if (select count(*) from public.photo_case_files file
      where file.organization_id = p_organization_id and file.case_id = v_case.id and file.document_id is null
        and file.id = any (p_photo_ids)) is distinct from cardinality(p_photo_ids)::bigint
    or (p_answer is null and cardinality(p_photo_ids) = 0)
  then raise exception 'photo_missing'; end if;

  select count(*) into v_sent from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = v_case.id
    and file.topic = 'nachgereicht' and file.document_id is not null;
  update public.photo_case_files file set
    round_id = p_round_id,
    title = 'Nachgereicht ' || (v_sent + unsent.position)::text
  from (
    select waiting.id, row_number() over (order by waiting.created_at, waiting.id) as position
    from public.photo_case_files waiting
    where waiting.organization_id = p_organization_id and waiting.case_id = v_case.id and waiting.document_id is null
      and waiting.id = any (p_photo_ids)
  ) unsent
  where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = unsent.id;
  update public.photo_case_rounds round set answered_at = now(), answer = p_answer
  where round.organization_id = p_organization_id and round.id = p_round_id;
  -- A retry through an older link must not put a discarded photo back in a later request.
  with discarded as (
    delete from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = v_case.id
      and file.document_id is null and file.round_id is null
      and not exists (
        select 1 from public.photo_case_rounds round
        where round.organization_id = p_organization_id and round.case_id = v_case.id
          and round.ended_at is null and round.answered_at is null
      )
    returning file.case_id, file.organization_id, file.id
  )
  insert into app_private.photo_case_removals (case_id, organization_id, file_id)
  select discarded.case_id, discarded.organization_id, discarded.id from discarded;
  perform app_private.file_photo_case_photos(v_case, 'nachgereicht', v_request.id, v_request.request_number);

  select entry.* into v_entry from public.work_request_entries entry
  where entry.organization_id = p_organization_id and entry.request_id = v_request.id;
  with added as (
    insert into public.document_links (
      organization_id, document_id, job_id, project_id, service_case_id, offer_id, created_by
    )
    select p_organization_id, document.id, coalesce(v_request.converted_job_id, v_entry.job_id),
      coalesce(v_request.converted_project_id, v_entry.project_id), v_entry.service_case_id,
      v_request.converted_offer_id, document.uploaded_by
    from public.photo_case_files file
    join public.documents document
      on document.id = file.document_id and document.organization_id = file.organization_id
    where file.organization_id = p_organization_id and file.round_id = p_round_id
      and num_nonnulls(v_request.converted_job_id, v_request.converted_project_id, v_request.converted_offer_id,
        v_entry.id) > 0
    returning document_id, job_id, project_id, service_case_id, offer_id
  )
  insert into public.document_audit_events (organization_id, document_id, event_type, event_payload)
  select p_organization_id, added.document_id, 'linked', jsonb_strip_nulls(jsonb_build_object(
    'jobId', added.job_id, 'projectId', added.project_id, 'serviceCaseId', added.service_case_id,
    'offerId', added.offer_id, 'requestId', v_request.id, 'via', 'photo_case'
  ))
  from added;

  if p_answer is not null then
    update public.client_requests request set details = concat_ws(E'\n\n', nullif(request.details, ''),
      'Nachgereicht am ' || to_char(now() at time zone 'Europe/Berlin', 'DD.MM.YYYY') || E':\n' || p_answer)
    where request.organization_id = p_organization_id and request.id = v_request.id;
  end if;
  insert into public.client_request_events (organization_id, request_id, event_type, event_payload)
  values (p_organization_id, v_request.id, 'sent_by_customer',
    jsonb_build_object('photoCaseId', v_case.id, 'roundId', p_round_id));
  return false;
end;
$$;
revoke all on function public.send_photo_case_round(uuid, text, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.send_photo_case_round(uuid, text, uuid, text, uuid[]) to service_role;

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_cases, and the replacement keeps every parameter name and adds a trailing default, so each earlier call resolves to it and refuses a case with a further answer
drop function public.delete_photo_case(uuid, uuid, uuid, boolean);
-- As in 20271222120116_delete_a_sent_case_with_its_photos_and_anfrage.sql. p_answers is how many further answers the
-- caller saw, so one that came while the office confirmed is not deleted unread.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_has_request,
-- photo_case_has_work, photo_case_in_use.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_cases, and the new parameter has a default, so an earlier call resolves to this function
create function public.delete_photo_case(
  p_actor_id uuid,
  p_organization_id uuid,
  p_case_id uuid,
  p_with_request boolean default false,
  p_answers integer default 0
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_request_id uuid;
  v_document_ids uuid[];
  v_document_id uuid;
  v_blocker text;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  select photo_case.request_id into v_request_id from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if v_request_id is not null and p_with_request is not true
    or (select count(*) from public.photo_case_rounds round
      where round.organization_id = p_organization_id and round.case_id = p_case_id
        and round.answered_at is not null) is distinct from p_answers::bigint
  then raise exception 'photo_case_has_request'; end if;

  -- The Anfrage, then its photos: whoever makes work of them or links them elsewhere waits here or came first.
  perform 1 from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_request_id
  for update;
  -- An id first, then its row, as in permanently_delete_document. This is the lock of app_private.lock_document_id,
  -- which no role may execute, because definer functions reach it (security_boundaries.sql).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('document_id:' || photo.document_id::text, 0))
  from (
    select file.document_id from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = p_case_id and file.document_id is not null
    order by file.document_id
  ) photo;
  v_document_ids := array(
    select document.id from public.documents document
    join public.photo_case_files file
      on file.document_id = document.id and file.organization_id = document.organization_id
    where document.organization_id = p_organization_id and file.case_id = p_case_id
    order by document.id
    for update of document
  );
  v_blocker := public.photo_case_deletion_blocker(p_organization_id, p_case_id);
  if v_blocker is not null then raise exception '%', v_blocker; end if;

  update public.documents document set deleted_at = now(), deleted_by = p_actor_id, delete_reason = 'user_deleted'
  where document.organization_id = p_organization_id and document.id = any (v_document_ids)
    and document.deleted_at is null;
  foreach v_document_id in array v_document_ids loop
    perform public.permanently_delete_document(p_actor_id, p_organization_id, v_document_id);
  end loop;
  delete from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
  delete from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_request_id;
end;
$$;
revoke all on function public.delete_photo_case(uuid, uuid, uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.delete_photo_case(uuid, uuid, uuid, boolean, integer) to service_role;
