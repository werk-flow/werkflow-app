-- WerkFlow KI's organization memory (werk-flow/werkflow-planning#539, B6 and B10 of #20,
-- docs/features/ai-automations.md): the writers of the organization layer that
-- 20271021090000 stored, `betrieb.md` and `regeln.md`.
--
-- WerkFlow KI only proposes: a proposal waits in a queue that every Admin and
-- Büro member of the organization reviews, in Aufgaben and on the settings
-- page, and changes the document once one of them takes it over. An employee
-- neither proposes nor reviews. Admin and Büro may also write a document
-- themselves or take back one of its kept versions. Every write is a version
-- through app_private.write_ai_memory.
--
-- Lock order of every writer: the KI switch, the member's membership, the
-- document, then a proposal. Access, the switch (for WerkFlow KI's own
-- changes) and a proposal's expiry are read again after the last lock.

-- What a turn loads of each organization document, and so what a writer keeps it under:
-- below the 4,000 bytes the table allows (lib/ai/memory/note.ts holds the same number).
create function app_private.organization_memory_cap()
returns integer language sql immutable set search_path = '' as $$ select 2000 $$;
revoke all on function app_private.organization_memory_cap() from public, anon, authenticated, service_role;

-- A change WerkFlow KI proposed to an organization document, waiting for its review until it
-- expires. A decision ends it by expiring it now: a taken-over change lives on as the document's
-- version, which names it, and the row keeps its call for a day after, so a repeat of that call
-- queues nothing again.
create table public.ai_memory_proposals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document public.ai_memory_document not null check (document <> 'person'),
  -- One change of the line rule of app_private.changed_person_memory: aktion, alt, neu, each line
  -- at most a document's 2,000 bytes as stored, whatever its JSON escaping takes.
  change jsonb not null check (
    jsonb_typeof(change) = 'object'
    and change - array['aktion', 'alt', 'neu'] = '{}'::jsonb
    and octet_length(coalesce(change ->> 'alt', '')) <= 2000
    and octet_length(coalesce(change ->> 'neu', '')) <= 2000
  ),
  proposed_by uuid not null,
  -- The proposing call, so a repeat of it proposes nothing new. Private to the proposer's thread:
  -- no reader returns them.
  thread_id uuid not null,
  call_key text not null check (char_length(call_key) <= 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  -- A proposal goes with its proposer's membership.
  foreign key (proposed_by, organization_id)
    references public.organization_members (user_id, organization_id) on delete cascade,
  unique (organization_id, thread_id, call_key)
);
create index ai_memory_proposals_member_fk_idx on public.ai_memory_proposals (proposed_by, organization_id);
create index ai_memory_proposals_waiting_idx on public.ai_memory_proposals (organization_id, document, expires_at);

alter table public.ai_memory_proposals enable row level security;
-- Admin and Büro with effective access read the organization layer, its versions and its waiting
-- proposals; an ended one is kept only for its call, never shown.
create policy ai_memory_proposals_select_managers on public.ai_memory_proposals
  for select to authenticated
  using (
    expires_at > now()
    and organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid())))
  );
create policy ai_memories_select_organization_layer on public.ai_memories
  for select to authenticated
  using (
    document <> 'person'
    and organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid())))
  );
create policy ai_memory_versions_select_organization_layer on public.ai_memory_versions
  for select to authenticated
  using (
    exists (
      select 1 from public.ai_memories memory
      where memory.id = ai_memory_versions.memory_id
        and memory.document <> 'person'
        and memory.organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid())))
    )
  );
revoke all on table public.ai_memory_proposals from public, anon, authenticated, service_role;
-- A reviewer reads what the review shows, never the proposer's thread or call.
grant select (id, organization_id, document, change, created_at, expires_at)
  on table public.ai_memory_proposals to authenticated;
grant select on table public.ai_memory_proposals to service_role;

-- An expired or decided proposal goes a day after it ended; no reader shows it before. The day
-- keeps its call far past any turn that could repeat it (AI_TURN_LIMITS), so a repeat queues nothing.
select cron.schedule('werkflow-ai-memory-proposal-expiry', '41 3 * * *',
  'delete from public.ai_memory_proposals where expires_at < now() - interval ''1 day''');

-- The organization document, created empty on first use and locked for the write that follows,
-- after the KI switch and the member's membership. Refuses ai_actor_without_access without
-- effective access and not_authorized for an employee, both read after the document's lock.
create function app_private.lock_organization_memory(
  p_organization_id uuid, p_user_id uuid, p_document public.ai_memory_document
)
returns public.ai_memories language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
  v_memory public.ai_memories;
begin
  if p_document is null or p_document = 'person' then raise exception 'invalid_input'; end if;
  -- Held to the end, so a caller's later read of the switch stays what it reads.
  perform 1 from public.ai_organization_settings setting
  where setting.organization_id = p_organization_id
  for share;
  select member.role into v_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_user_id
  for share;
  if not found then raise exception 'ai_actor_without_access'; end if;
  insert into public.ai_memories (organization_id, document)
  values (p_organization_id, p_document)
  on conflict (organization_id, document, user_id) do nothing;
  select * into v_memory from public.ai_memories memory
  where memory.organization_id = p_organization_id and memory.document = p_document
    and memory.user_id is null
  for update;
  -- At the time after the locks, not the transaction's start: a suspension due while they waited counts.
  if not app_private.p1_24_has_effective_access(p_organization_id, p_user_id, p_at => pg_catalog.clock_timestamp()) then
    raise exception 'ai_actor_without_access';
  end if;
  if v_role not in ('admin', 'buero') then raise exception 'not_authorized'; end if;
  return v_memory;
end;
$$;
revoke all on function app_private.lock_organization_memory(uuid, uuid, public.ai_memory_document)
  from public, anon, authenticated, service_role;

-- Whether WerkFlow KI is on for the organization; read after lock_organization_memory held the switch.
create function app_private.ai_organization_memory_enabled(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ai_organization_settings setting
    where setting.organization_id = p_organization_id and setting.enabled
  );
$$;
revoke all on function app_private.ai_organization_memory_enabled(uuid) from public, anon, authenticated, service_role;

-- An open page follows its proposals through their document, the owning root that is published.
create function app_private.touch_ai_memory(p_organization_id uuid, p_memory_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.ai_memories memory set updated_at = now()
  where memory.organization_id = p_organization_id and memory.id = p_memory_id;
$$;
revoke all on function app_private.touch_ai_memory(uuid, uuid) from public, anon, authenticated, service_role;

-- `betrieb_merken`'s write: one proposed change, waiting for review, from an Admin's or Büro
-- member's turn while WerkFlow KI is on. A repeat of the call returns its first proposal.
-- Returns the proposal's id. Refusals: ai_disabled, ai_actor_without_access, not_authorized,
-- ai_memory_proposals_full (ten wait for the document already).
create function public.propose_organization_memory(
  p_organization_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_call_key text,
  p_document public.ai_memory_document,
  p_change jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_memory public.ai_memories;
  v_id uuid;
begin
  if jsonb_typeof(p_change) is distinct from 'object' or p_thread_id is null or p_call_key is null then
    raise exception 'invalid_input';
  end if;
  v_memory := app_private.lock_organization_memory(p_organization_id, p_user_id, p_document);
  if not app_private.ai_organization_memory_enabled(p_organization_id) then
    raise exception 'ai_disabled';
  end if;
  select proposal.id into v_id from public.ai_memory_proposals proposal
  where proposal.organization_id = p_organization_id and proposal.thread_id = p_thread_id
    and proposal.call_key = p_call_key;
  if found then return v_id; end if;
  if (
    select count(*) from public.ai_memory_proposals proposal
    where proposal.organization_id = p_organization_id and proposal.document = p_document
      and proposal.expires_at > pg_catalog.clock_timestamp()
  ) >= 10 then
    raise exception 'ai_memory_proposals_full';
  end if;
  insert into public.ai_memory_proposals (organization_id, document, change, proposed_by, thread_id, call_key)
  values (p_organization_id, p_document, p_change, p_user_id, p_thread_id, p_call_key)
  returning id into v_id;
  perform app_private.touch_ai_memory(p_organization_id, v_memory.id);
  return v_id;
end;
$$;
revoke all on function public.propose_organization_memory(uuid, uuid, uuid, text, public.ai_memory_document, jsonb)
  from public, anon, authenticated;
grant execute on function public.propose_organization_memory(uuid, uuid, uuid, text, public.ai_memory_document, jsonb)
  to service_role;

-- An Admin's or Büro member's review: take the proposal over, which applies its change to the
-- document as it is now, or reject it. Either way the proposal ends. Returns the document's
-- version. Refusals: ai_actor_without_access, not_authorized, ai_memory_proposal_not_found
-- (decided, expired or another organization's), and for a take-over ai_disabled (WerkFlow KI is
-- off), ai_memory_changed (its line is gone) and ai_memory_too_large, which leave it waiting.
create function public.decide_organization_memory_proposal(
  p_organization_id uuid,
  p_user_id uuid,
  p_proposal_id uuid,
  p_approve boolean
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_document public.ai_memory_document;
  v_proposal public.ai_memory_proposals;
  v_memory public.ai_memories;
  v_content text;
begin
  if p_approve is null then raise exception 'invalid_input'; end if;
  select proposal.document into v_document from public.ai_memory_proposals proposal
  where proposal.id = p_proposal_id and proposal.organization_id = p_organization_id;
  if not found then raise exception 'ai_memory_proposal_not_found'; end if;
  v_memory := app_private.lock_organization_memory(p_organization_id, p_user_id, v_document);
  -- The locks may have waited: another review may have decided it, or it may have expired since.
  select * into v_proposal from public.ai_memory_proposals proposal
  where proposal.id = p_proposal_id and proposal.organization_id = p_organization_id
    and proposal.expires_at > pg_catalog.clock_timestamp()
  for update;
  if not found then raise exception 'ai_memory_proposal_not_found'; end if;
  if p_approve then
    if not app_private.ai_organization_memory_enabled(p_organization_id) then
      raise exception 'ai_disabled';
    end if;
    v_content := app_private.changed_person_memory(v_memory.content, v_proposal.change);
    if octet_length(v_content) > app_private.organization_memory_cap() then
      raise exception 'ai_memory_too_large';
    end if;
    v_memory := app_private.write_ai_memory(p_organization_id, v_memory.id, v_memory.version, v_content, 'ki',
      pg_catalog.jsonb_build_object('agent', 'werkflow_ki', 'proposalId', v_proposal.id,
        'proposedBy', v_proposal.proposed_by, 'approvedBy', p_user_id));
  else
    perform app_private.touch_ai_memory(p_organization_id, v_memory.id);
  end if;
  update public.ai_memory_proposals proposal set expires_at = now() where proposal.id = v_proposal.id;
  return v_memory.version;
end;
$$;
revoke all on function public.decide_organization_memory_proposal(uuid, uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.decide_organization_memory_proposal(uuid, uuid, uuid, boolean) to service_role;

-- An Admin's or Büro member's own write of an organization document from the settings page: new
-- text, or the text of a kept version (p_restore_version), over the version they saw. Returns the
-- new version. Refusals: those of lock_organization_memory, ai_memory_changed,
-- ai_memory_too_large, ai_memory_version_not_found.
create function public.save_organization_memory(
  p_organization_id uuid,
  p_user_id uuid,
  p_document public.ai_memory_document,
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
  v_memory := app_private.lock_organization_memory(p_organization_id, p_user_id, p_document);
  if p_restore_version is not null then
    select kept.content into v_content from public.ai_memory_versions kept
    where kept.memory_id = v_memory.id and kept.organization_id = p_organization_id
      and kept.version = p_restore_version;
    if not found then raise exception 'ai_memory_version_not_found'; end if;
  end if;
  -- Composed as the model reads it (NFC), so every line can be named exactly in a proposal.
  v_content := pg_catalog.normalize(v_content, 'NFC');
  if octet_length(v_content) > app_private.organization_memory_cap() then
    raise exception 'ai_memory_too_large';
  end if;
  v_memory := app_private.write_ai_memory(p_organization_id, v_memory.id, p_expected_version, v_content,
    case when p_restore_version is null then 'person' else 'revert' end, null);
  return v_memory.version;
end;
$$;
revoke all on function public.save_organization_memory(uuid, uuid, public.ai_memory_document, integer, text, integer)
  from public, anon, authenticated;
grant execute on function public.save_organization_memory(uuid, uuid, public.ai_memory_document, integer, text, integer)
  to service_role;

-- read_office_attention_sets of 20271002090000, with the organization's waiting memory proposals,
-- soonest expiry first, for Admin and Büro (the only callers): each one of them reviews them. One
-- waiting while WerkFlow KI is off stays a task: it can be rejected, and taken over once it is on.
create or replace function public.read_office_attention_sets(p_organization_id uuid, p_user_id uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select public.read_manager_attention_sets(p_organization_id, p_limit) || pg_catalog.jsonb_build_object(
    'ai_approvals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(pending) order by pending.expires_at, pending.id)
      from (
        select approval.id, approval.thread_id, approval.expires_at,
          item.body -> 'approval' ->> 'title' as title
        from public.ai_approvals approval
        join public.ai_thread_items item
          on item.thread_id = approval.thread_id and item.organization_id = p_organization_id
          and item.idempotency_key = approval.item_key
        where approval.organization_id = p_organization_id
          and approval.user_id = p_user_id
          and approval.status = 'pending'
          and approval.expires_at > now()
          and exists (
            select from public.ai_organization_settings setting
            where setting.organization_id = p_organization_id and setting.enabled
          )
        order by approval.expires_at, approval.id
        limit p_limit + 1
      ) pending
    ), '[]'::jsonb),
    'ai_memory_proposals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.expires_at, waiting.id)
      from (
        select proposal.id, proposal.document, proposal.change, proposal.expires_at
        from public.ai_memory_proposals proposal
        where proposal.organization_id = p_organization_id and proposal.expires_at > now()
        order by proposal.expires_at, proposal.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb)
  );
$$;
