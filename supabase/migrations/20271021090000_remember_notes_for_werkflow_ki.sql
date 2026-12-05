-- WerkFlow KI remembers notes (werk-flow/werkflow-planning#538, B10 and B18 of #20,
-- docs/features/ai-automations.md).
--
-- Three documents, each with a hard byte cap: the person layer's `person.md`
-- per membership, and the organization layer's `betrieb.md` and `regeln.md`
-- per organization. This migration stores both layers; only the person layer
-- has writers (werk-flow/werkflow-planning#539 adds the organization layer's).
-- Nothing carries over between a person's organizations: a person's note
-- belongs to their membership and goes with it.
--
-- Every write is a new version through one function that takes the version
-- its writer saw. The last ten versions stay, so the person can go back. A
-- daily job deletes a replaced version 12 months after it was written; the
-- current note stays while its membership does, as the person's own setting.
--
-- Only the author reads their note and its versions, while their membership
-- has access. Clients write nothing: the person's page and an approved card
-- of WerkFlow KI write through the service-role functions below.

create type public.ai_memory_document as enum ('person', 'betrieb', 'regeln');

-- The cap of each document in UTF-8 bytes (lib/ai/memory/note.ts holds the same numbers).
create function app_private.ai_memory_cap(p_document public.ai_memory_document)
returns integer language sql immutable set search_path = '' as $$
  select case p_document when 'person' then 2000 else 4000 end;
$$;
revoke all on function app_private.ai_memory_cap(public.ai_memory_document)
  from public, anon, authenticated, service_role;

create table public.ai_memories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document public.ai_memory_document not null,
  -- The person layer's member; null for the organization layer.
  user_id uuid,
  content text not null default '' check (octet_length(content) <= app_private.ai_memory_cap(document)),
  version integer not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  check ((document = 'person') = (user_id is not null)),
  -- A removed member's note goes with their membership.
  foreign key (user_id, organization_id)
    references public.organization_members (user_id, organization_id) on delete cascade,
  unique nulls not distinct (organization_id, document, user_id)
);
create index ai_memories_member_fk_idx on public.ai_memories (user_id, organization_id);

create table public.ai_memory_versions (
  memory_id uuid not null references public.ai_memories (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  version integer not null check (version > 0),
  content text not null check (octet_length(content) <= 4000),
  -- Who wrote it: the person on the page, a revert, or WerkFlow KI after the person approved it,
  -- which names its thread, tool call and approval ("via WerkFlow KI").
  source text not null check (source in ('person', 'revert', 'ki')),
  via jsonb check (jsonb_typeof(via) = 'object'),
  created_at timestamptz not null default now(),
  check ((source = 'ki') = (via is not null)),
  primary key (memory_id, version)
);
create index ai_memory_versions_organization_fk_idx on public.ai_memory_versions (organization_id);
create index ai_memory_versions_created_at_idx on public.ai_memory_versions (created_at);

alter table public.ai_memories enable row level security;
alter table public.ai_memory_versions enable row level security;
-- The author alone reads their note, while their membership has effective access.
-- The organization layer has no client policy: a turn reads it only through the server.
create policy ai_memories_select_own on public.ai_memories
  for select to authenticated
  using (
    document = 'person'
    and user_id = (select auth.uid())
    and organization_id in (select app_private.get_user_org_ids((select auth.uid())))
  );
create policy ai_memory_versions_select_own on public.ai_memory_versions
  for select to authenticated
  using (
    exists (
      select 1 from public.ai_memories memory
      where memory.id = ai_memory_versions.memory_id
        and memory.document = 'person'
        and memory.user_id = (select auth.uid())
        and memory.organization_id in (select app_private.get_user_org_ids((select auth.uid())))
    )
  );
revoke all on table public.ai_memories, public.ai_memory_versions
  from public, anon, authenticated, service_role;
grant select on table public.ai_memories, public.ai_memory_versions to authenticated, service_role;

-- Realtime (docs/technical/realtime-and-caching.md, "Add Realtime data"): the
-- note is its own owning root, so an open page follows a save in another tab.
-- No deletion notice: a note belongs to one person and leaves only with its
-- membership or organization; lib/realtime/tables.ts lists it as own-user.
create unique index ai_memories_replident_idx on public.ai_memories (id, organization_id);
alter table public.ai_memories replica identity using index ai_memories_replident_idx;
alter publication supabase_realtime add table public.ai_memories;

-- The member's note, created empty on first use and locked for the write
-- that follows; their membership is locked first, the order of its removal.
-- Refuses ai_actor_without_access when the member has no effective access,
-- read after the note's lock: a suspension that committed while this call
-- waited for another write of the note is seen.
create function app_private.lock_person_memory(p_organization_id uuid, p_user_id uuid)
returns public.ai_memories language plpgsql security definer set search_path = '' as $$
declare
  v_memory public.ai_memories;
begin
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_user_id
  for share;
  if not found then raise exception 'ai_actor_without_access'; end if;
  insert into public.ai_memories (organization_id, document, user_id)
  values (p_organization_id, 'person', p_user_id)
  on conflict (organization_id, document, user_id) do nothing;
  select * into v_memory from public.ai_memories memory
  where memory.organization_id = p_organization_id and memory.document = 'person'
    and memory.user_id = p_user_id
  for update;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_user_id) then
    raise exception 'ai_actor_without_access';
  end if;
  return v_memory;
end;
$$;
revoke all on function app_private.lock_person_memory(uuid, uuid) from public, anon, authenticated, service_role;

-- The one write of a note: the next version after the one its writer saw, kept
-- with the last ten. Refuses ai_memory_changed when another write came first,
-- ai_memory_too_large over the document's cap.
create function app_private.write_ai_memory(
  p_organization_id uuid,
  p_memory_id uuid,
  p_expected_version integer,
  p_content text,
  p_source text,
  p_via jsonb
)
returns public.ai_memories language plpgsql security definer set search_path = '' as $$
declare
  v_memory public.ai_memories;
begin
  update public.ai_memories memory
  set content = p_content, version = memory.version + 1, updated_at = now()
  where memory.id = p_memory_id and memory.organization_id = p_organization_id
    and memory.version = p_expected_version
    and octet_length(p_content) <= app_private.ai_memory_cap(memory.document)
  returning * into v_memory;
  if not found then
    if exists (select 1 from public.ai_memories memory
        where memory.id = p_memory_id and memory.organization_id = p_organization_id
          and memory.version = p_expected_version) then
      raise exception 'ai_memory_too_large';
    end if;
    raise exception 'ai_memory_changed';
  end if;
  insert into public.ai_memory_versions (memory_id, organization_id, version, content, source, via)
  values (v_memory.id, v_memory.organization_id, v_memory.version, v_memory.content, p_source, p_via);
  delete from public.ai_memory_versions old
  where old.memory_id = v_memory.id and old.organization_id = p_organization_id
    and old.version <= v_memory.version - 10;
  return v_memory;
end;
$$;
revoke all on function app_private.write_ai_memory(uuid, uuid, integer, text, text, jsonb)
  from public, anon, authenticated, service_role;

-- The person's own write from their page: new text, or the text of one of
-- their kept versions (p_restore_version), over the version they saw.
-- Returns the note's new version. Refusals: ai_actor_without_access,
-- ai_memory_changed, ai_memory_too_large, ai_memory_version_not_found.
create function public.save_person_memory(
  p_organization_id uuid,
  p_user_id uuid,
  p_expected_version integer,
  p_content text,
  p_restore_version integer
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_memory public.ai_memories;
  v_content text := p_content;
begin
  if (p_content is null) = (p_restore_version is null) or p_expected_version is null then
    raise exception 'invalid_input';
  end if;
  v_memory := app_private.lock_person_memory(p_organization_id, p_user_id);
  if p_restore_version is not null then
    select kept.content into v_content from public.ai_memory_versions kept
    where kept.memory_id = v_memory.id and kept.organization_id = p_organization_id
      and kept.version = p_restore_version;
    if not found then raise exception 'ai_memory_version_not_found'; end if;
  end if;
  v_memory := app_private.write_ai_memory(p_organization_id, v_memory.id, p_expected_version, v_content,
    case when p_restore_version is null then 'person' else 'revert' end, null);
  return v_memory.version;
end;
$$;
revoke all on function public.save_person_memory(uuid, uuid, integer, text, integer) from public, anon, authenticated;
grant execute on function public.save_person_memory(uuid, uuid, integer, text, integer) to service_role;

-- A note with one change of `merken` applied (lib/ai/memory/note.ts previews
-- the same rule): a line added at the end, or the one line equal to `alt`
-- replaced or removed. Refuses ai_memory_changed when `alt` is not exactly one
-- line of the note.
create function app_private.changed_person_memory(p_content text, p_change jsonb)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_lines text[] := case when p_content = '' then '{}'::text[] else pg_catalog.string_to_array(p_content, E'\n') end;
  v_at integer;
begin
  if p_change ->> 'aktion' = 'hinzufuegen' and p_change ->> 'neu' is not null then
    return pg_catalog.array_to_string(v_lines || (p_change ->> 'neu'), E'\n');
  end if;
  if coalesce(pg_catalog.cardinality(pg_catalog.array_positions(v_lines, p_change ->> 'alt')), 0) <> 1 then
    raise exception 'ai_memory_changed';
  end if;
  v_at := pg_catalog.array_position(v_lines, p_change ->> 'alt');
  if p_change ->> 'aktion' = 'ersetzen' and p_change ->> 'neu' is not null then
    v_lines[v_at] := p_change ->> 'neu';
  elsif p_change ->> 'aktion' = 'entfernen' then
    v_lines := v_lines[:v_at - 1] || v_lines[v_at + 1:];
  else
    raise exception 'ai_approval_invalid';
  end if;
  return pg_catalog.array_to_string(v_lines, E'\n');
end;
$$;
revoke all on function app_private.changed_person_memory(text, jsonb) from public, anon, authenticated, service_role;

-- `merken`'s write: applies the change its author approved to their note,
-- from the approved arguments, as a version of source `ki` that names its
-- thread, tool call and approval, and marks the
-- approval executed in the same transaction. A repeat writes nothing.
-- Refusals: those of app_private.lock_ai_approval, ai_memory_changed and
-- ai_memory_too_large, which close the change as failed.
create function app_private.change_person_memory_from_ai_approval(
  p_organization_id uuid,
  p_actor_id uuid,
  p_approval_id uuid,
  p_arguments jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_approval public.ai_approvals;
  v_memory public.ai_memories;
begin
  v_approval := app_private.lock_ai_approval(p_organization_id, p_actor_id, p_approval_id, 'merken', p_arguments);
  if v_approval.status = 'executed' then return false; end if;
  v_memory := app_private.lock_person_memory(p_organization_id, p_actor_id);
  -- The note's lock may have waited: the approval must still be valid on the wall clock now.
  if v_approval.expires_at <= pg_catalog.clock_timestamp() then raise exception 'ai_approval_expired'; end if;
  perform app_private.write_ai_memory(p_organization_id, v_memory.id, v_memory.version,
    app_private.changed_person_memory(v_memory.content, p_arguments), 'ki', pg_catalog.jsonb_build_object(
      'agent', 'werkflow_ki', 'threadId', v_approval.thread_id, 'toolCallId', v_approval.tool_call_id,
      'approvalId', v_approval.id));
  update public.ai_approvals approval set status = 'executed', decided_at = now()
  where approval.id = v_approval.id
  returning * into v_approval;
  perform app_private.show_ai_approval(v_approval, pg_catalog.jsonb_build_object(
    'label', 'Was WerkFlow KI sich merkt', 'href', '/ki/gedaechtnis'
  ));
  return true;
end;
$$;
revoke all on function app_private.change_person_memory_from_ai_approval(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- decide_ai_card of 20270703090000, with `merken` dispatched to its write.
create or replace function public.decide_ai_card(
  p_organization_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_decision text,
  p_arguments jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_card jsonb;
  v_approval jsonb;
  v_id uuid;
  v_closing public.ai_approval_status;
  v_written jsonb := '[]'::jsonb;
begin
  if p_decision is null or p_decision not in ('approve', 'deny')
    or jsonb_typeof(p_arguments) is distinct from 'object' then
    raise exception 'ai_approval_invalid';
  end if;
  v_card := public.read_ai_card(p_organization_id, p_user_id, p_thread_id,
    array(select key::uuid from pg_catalog.jsonb_object_keys(p_arguments) key));
  if v_card ->> 'verdict' is distinct from 'ok' then return v_card; end if;
  -- A card with a change that ran is not denied, even when that was its only change.
  if p_decision = 'deny' and exists (
    select 1 from pg_catalog.jsonb_array_elements(v_card -> 'approvals') approval
    where approval.value ->> 'status' = 'executed'
  ) then
    raise exception 'ai_card_approved';
  end if;
  for v_approval in
    select approval.value from pg_catalog.jsonb_array_elements(v_card -> 'approvals') approval
    where approval.value ->> 'status' = 'pending'
  loop
    v_id := (v_approval ->> 'id')::uuid;
    if p_decision = 'deny' then
      perform app_private.close_ai_approval(p_organization_id, p_user_id, v_id, 'denied');
      continue;
    end if;
    v_closing := null;
    begin
      if v_approval ->> 'tool_name' = 'anfrage_anlegen' then
        if (app_private.create_client_request_from_ai_approval(p_organization_id, p_user_id, v_id,
            p_arguments -> v_id::text) ->> 'created')::boolean then
          v_written := v_written || pg_catalog.jsonb_build_array(v_approval ->> 'tool_name');
        end if;
      elsif v_approval ->> 'tool_name' = 'merken' then
        if app_private.change_person_memory_from_ai_approval(p_organization_id, p_user_id, v_id,
            p_arguments -> v_id::text) then
          v_written := v_written || pg_catalog.jsonb_build_array(v_approval ->> 'tool_name');
        end if;
      else
        v_closing := 'failed';
      end if;
    -- A customer deleted after its check fails only its own change, as a refused one does.
    exception when raise_exception or foreign_key_violation then
      -- These refuse the whole decision and leave the card waiting: the person may decide again
      -- once the switch, their access or their role is back.
      if sqlerrm in ('ai_disabled', 'ai_actor_without_access', 'not_authorized') then raise; end if;
      v_closing := case sqlerrm
        when 'ai_approval_closed' then null
        when 'ai_approval_expired' then 'expired'
        when 'ai_card_denied' then 'denied'
        else 'failed'
      end;
    end;
    if v_closing is not null then
      perform app_private.close_ai_approval(p_organization_id, p_user_id, v_id, v_closing);
    end if;
  end loop;
  return v_card || pg_catalog.jsonb_build_object('written', v_written);
end;
$$;

-- A replaced version goes 12 months after it was written; the current note stays.
create function app_private.delete_expired_ai_memory_versions()
returns void language sql security definer set search_path = '' as $$
  delete from public.ai_memory_versions kept
  using public.ai_memories memory
  where memory.id = kept.memory_id and kept.version < memory.version
    and kept.created_at < now() - interval '12 months';
$$;
revoke all on function app_private.delete_expired_ai_memory_versions()
  from public, anon, authenticated, service_role;

select cron.schedule('werkflow-ai-memory-retention', '29 3 * * *',
  'select app_private.delete_expired_ai_memory_versions()');
