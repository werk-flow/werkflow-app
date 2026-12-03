-- WerkFlow KI asks before it changes anything (werk-flow/werkflow-planning#536,
-- B7 and B19 of #20, docs/features/ai-automations.md).
--
-- A confirm tool's call becomes a pending approval: a row bound to the thread,
-- the tool call, its author, the organization and a hash of the validated
-- arguments. The call's thread row shows the approval's card, and it lands in
-- the same call as the approval. The approval runs only through its tool's
-- own write function, which locks it, checks author, access, the
-- organization's switch, expiry, tool and arguments hash, writes the change
-- from those very arguments through the domain's existing write function,
-- with the thread and tool-call ids in its history entry ("via WerkFlow
-- KI"), and marks it executed in the same transaction. A denied, expired,
-- failed or executed approval never runs again.
--
-- Clients read and write nothing: the server reads an approval only as its
-- author's. A pending approval expires after 24 hours.

create type public.ai_approval_status as enum ('pending', 'executed', 'denied', 'failed', 'expired');

create table public.ai_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  thread_id uuid not null,
  user_id uuid not null,
  -- The call's row in the thread, and the provider's id of the call.
  item_key text not null check (char_length(item_key) between 1 and 200),
  tool_call_id text not null check (char_length(tool_call_id) between 1 and 200),
  tool_name text not null check (tool_name ~ '^[a-z][a-z_]{0,62}$'),
  -- The arguments as the tool validated them; the change runs only with arguments of this hash.
  arguments jsonb not null check (jsonb_typeof(arguments) = 'object' and octet_length(arguments::text) <= 16384),
  arguments_hash text not null check (arguments_hash ~ '^[0-9a-f]{64}$'),
  status public.ai_approval_status not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  check ((status = 'pending') = (decided_at is null)),
  foreign key (thread_id, organization_id)
    references public.ai_threads (id, organization_id) on delete cascade,
  -- The approval goes with its card row, so the arguments never outlive the row's 12 months.
  -- Deferred: record_ai_approval writes the approval before the row in one transaction.
  foreign key (thread_id, item_key)
    references public.ai_thread_items (thread_id, idempotency_key) on delete cascade deferrable initially deferred,
  unique (thread_id, item_key)
);

create index ai_approvals_thread_fk_idx on public.ai_approvals (thread_id, organization_id);
create index ai_approvals_pending_idx on public.ai_approvals (organization_id, user_id, created_at)
  where status = 'pending';

-- RLS without a policy: client roles see no row even if a grant appeared later.
alter table public.ai_approvals enable row level security;
revoke all on table public.ai_approvals from public, anon, authenticated, service_role;
grant select on table public.ai_approvals to service_role;

-- The hash of validated arguments: jsonb's text is canonical, so equal arguments hash equal.
create function app_private.ai_arguments_hash(p_arguments jsonb)
returns text language sql immutable set search_path = '' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_arguments::text, 'UTF8')), 'hex');
$$;
revoke all on function app_private.ai_arguments_hash(jsonb) from public, anon, authenticated, service_role;

-- Shows an approval's state on its thread row, at the row's next revision.
create function app_private.show_ai_approval(p_approval public.ai_approvals, p_result jsonb)
returns void language sql security definer set search_path = '' as $$
  update public.ai_thread_items item
  set body = pg_catalog.jsonb_set(
      pg_catalog.jsonb_set(item.body, '{approval}', (item.body -> 'approval')
        || pg_catalog.jsonb_build_object('state', p_approval.status)
        || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('result', p_result))),
      '{revision}', pg_catalog.to_jsonb((item.body ->> 'revision')::integer + 1)),
    updated_at = now()
  where item.thread_id = p_approval.thread_id and item.organization_id = p_approval.organization_id
    and item.idempotency_key = p_approval.item_key and item.kind = 'tool_call';
$$;
revoke all on function app_private.show_ai_approval(public.ai_approvals, jsonb)
  from public, anon, authenticated, service_role;

-- A confirm tool's call: its pending approval and its thread row with the
-- card, and with a ledger key the call's ledger row, in one call
-- (public.record_ai_tool_item). A retry under the same key finds the same
-- approval. A new one needs its run still open, so no change joins a card
-- after its turn settled. When another write already claimed the call, no
-- approval stays.
-- Returns the row's sequence and saved body, or null for a claimed call.
create function public.record_ai_approval(
  p_organization_id uuid,
  p_user_id uuid,
  p_run_id uuid,
  p_item_key text,
  p_tool_call_id text,
  p_tool_name text,
  p_arguments jsonb,
  p_body jsonb,
  p_ledger_key text,
  p_model_id text,
  p_prompt_version text,
  p_outcome text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_thread_id uuid;
  v_run_status public.ai_run_status;
  v_approval public.ai_approvals;
  v_new boolean;
  v_sequence bigint;
begin
  if jsonb_typeof(p_body -> 'approval') is distinct from 'object' then raise exception 'ai_approval_invalid'; end if;
  select run.thread_id into v_thread_id from public.ai_runs run
  where run.id = p_run_id and run.organization_id = p_organization_id and run.user_id = p_user_id;
  if v_thread_id is null then raise exception 'ai_run_not_found'; end if;
  perform app_private.assert_ai_thread_author(p_organization_id, p_user_id, v_thread_id);
  -- The thread first, then the run, the order a member's removal takes them in. The run's lock
  -- orders a proposal with the run's settlement: a settled turn's card is final.
  perform 1 from public.ai_threads thread
  where thread.id = v_thread_id and thread.organization_id = p_organization_id
  for update;
  select run.status into v_run_status from public.ai_runs run
  where run.id = p_run_id and run.organization_id = p_organization_id
  for update;
  if v_run_status <> 'reserved' and not exists (
    select 1 from public.ai_approvals approval
    where approval.thread_id = v_thread_id and approval.item_key = p_item_key
  ) then
    raise exception 'ai_run_settled';
  end if;

  insert into public.ai_approvals (
    organization_id, thread_id, user_id, item_key, tool_call_id, tool_name, arguments, arguments_hash, expires_at
  ) values (
    p_organization_id, v_thread_id, p_user_id, p_item_key, p_tool_call_id, p_tool_name, p_arguments,
    app_private.ai_arguments_hash(p_arguments), now() + interval '24 hours'
  )
  on conflict (thread_id, item_key) do nothing
  returning * into v_approval;
  v_new := found;
  if not v_new then
    select * into v_approval from public.ai_approvals approval
    where approval.thread_id = v_thread_id and approval.item_key = p_item_key;
  end if;

  v_sequence := public.record_ai_tool_item(p_organization_id, p_user_id, p_run_id, 'tool_call', 'complete',
    p_item_key,
    pg_catalog.jsonb_set(p_body, '{approval}', (p_body -> 'approval') || pg_catalog.jsonb_build_object(
      'id', v_approval.id, 'state', v_approval.status, 'expiresAt', v_approval.expires_at)),
    null, p_ledger_key, p_model_id, p_prompt_version, p_outcome);
  if v_sequence is null then
    if v_new then delete from public.ai_approvals approval where approval.id = v_approval.id; end if;
    return null;
  end if;
  return pg_catalog.jsonb_build_object('sequence', v_sequence, 'body', (
    select item.body from public.ai_thread_items item
    where item.thread_id = v_thread_id and item.idempotency_key = p_item_key
  ));
end;
$$;
revoke all on function public.record_ai_approval(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text,
  text, text) from public, anon, authenticated;
grant execute on function public.record_ai_approval(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text,
  text, text) to service_role;

-- Locks the thread of an approval, so the decisions on one card run one after
-- the other.
create function app_private.lock_ai_card(p_organization_id uuid, p_approval_id uuid)
returns void language sql security definer set search_path = '' as $$
  select 1 from public.ai_threads thread
  where thread.organization_id = p_organization_id and thread.id = (
    select approval.thread_id from public.ai_approvals approval
    where approval.id = p_approval_id and approval.organization_id = p_organization_id
  )
  for update;
$$;
revoke all on function app_private.lock_ai_card(uuid, uuid) from public, anon, authenticated, service_role;

-- Whether another change of the approval's card, those its turn proposed
-- together, stands at p_status: a card decided one way takes no other.
create function app_private.ai_card_has(p_approval public.ai_approvals, p_status public.ai_approval_status)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.ai_approvals sibling
    where sibling.thread_id = p_approval.thread_id and sibling.organization_id = p_approval.organization_id
      and pg_catalog.split_part(sibling.item_key, ':tool:', 1) = pg_catalog.split_part(p_approval.item_key, ':tool:', 1)
      and sibling.id <> p_approval.id and sibling.status = p_status
  );
$$;
revoke all on function app_private.ai_card_has(public.ai_approvals, public.ai_approval_status)
  from public, anon, authenticated, service_role;

-- The whole card a decision names, read under its thread's lock, which every
-- approval's write takes too: the author's changes of one turn in their
-- thread, oldest first, without their hash. Verdict not_found when the
-- caller is no longer an active member, an id is not among them or the ids
-- span cards; card_changed when the card still has
-- an unexpired waiting change the decision leaves out, or a turn of the
-- thread still runs and may add one; else ok.
create function public.read_ai_card(
  p_organization_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_approval_ids uuid[]
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cards text[];
  v_named integer;
  v_card jsonb;
begin
  -- The lock order of every approval path: the switch, as a turn's start takes it before the
  -- thread; the author's membership, as a member's removal takes it before their threads; then
  -- the thread. decide_ai_card reads the card first, so its writes find all three held.
  perform 1 from public.ai_organization_settings setting
  where setting.organization_id = p_organization_id
  for share;
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_user_id
  for share;
  -- The caller's context was resolved before this call: a member removed or suspended since reads nothing.
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_user_id) then
    return pg_catalog.jsonb_build_object('verdict', 'not_found', 'approvals', '[]'::jsonb);
  end if;
  perform 1 from public.ai_threads thread
  where thread.id = p_thread_id and thread.organization_id = p_organization_id and thread.user_id = p_user_id
  for update;
  select pg_catalog.array_agg(distinct pg_catalog.split_part(approval.item_key, ':tool:', 1)),
    pg_catalog.count(*)
  into v_cards, v_named
  from public.ai_approvals approval
  where approval.organization_id = p_organization_id and approval.user_id = p_user_id
    and approval.thread_id = p_thread_id and approval.id = any(p_approval_ids);
  if v_named <> pg_catalog.cardinality(array(select distinct pg_catalog.unnest(p_approval_ids)))
    or coalesce(pg_catalog.array_length(v_cards, 1), 0) <> 1 then
    return pg_catalog.jsonb_build_object('verdict', 'not_found', 'approvals', '[]'::jsonb);
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', approval.id, 'item_key', approval.item_key, 'tool_name', approval.tool_name,
      'arguments', approval.arguments, 'status', approval.status, 'expires_at', approval.expires_at
    ) order by approval.created_at, approval.id), '[]'::jsonb)
  into v_card
  from public.ai_approvals approval
  where approval.organization_id = p_organization_id and approval.user_id = p_user_id
    and approval.thread_id = p_thread_id
    and pg_catalog.split_part(approval.item_key, ':tool:', 1) = v_cards[1];
  if exists (
      select 1 from public.ai_approvals approval
      where approval.organization_id = p_organization_id and approval.user_id = p_user_id
        and approval.thread_id = p_thread_id
        and pg_catalog.split_part(approval.item_key, ':tool:', 1) = v_cards[1]
        and approval.status = 'pending' and approval.expires_at > pg_catalog.clock_timestamp()
        and not approval.id = any(p_approval_ids)
    )
    or exists (
      select 1 from public.ai_runs run
      where run.organization_id = p_organization_id and run.thread_id = p_thread_id and run.status = 'reserved'
    ) then
    return pg_catalog.jsonb_build_object('verdict', 'card_changed', 'approvals', v_card);
  end if;
  return pg_catalog.jsonb_build_object('verdict', 'ok', 'approvals', v_card);
end;
$$;
revoke all on function public.read_ai_card(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.read_ai_card(uuid, uuid, uuid, uuid[]) to service_role;

-- Closes the author's pending approval as denied, failed (its change was
-- refused) or expired (only past its expiry), and shows it on its row. A
-- closed approval stays as it is. A card with a change already run is not
-- denied (ai_card_approved). Returns its status.
create function app_private.close_ai_approval(
  p_organization_id uuid,
  p_user_id uuid,
  p_approval_id uuid,
  p_status public.ai_approval_status
)
returns public.ai_approval_status language plpgsql security definer set search_path = '' as $$
declare
  v_approval public.ai_approvals;
begin
  if p_status is null or p_status not in ('denied', 'failed', 'expired') then
    raise exception 'ai_approval_invalid';
  end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_user_id) then
    raise exception 'ai_actor_without_access';
  end if;
  perform app_private.lock_ai_card(p_organization_id, p_approval_id);
  select * into v_approval from public.ai_approvals approval
  where approval.id = p_approval_id and approval.organization_id = p_organization_id
    and approval.user_id = p_user_id
  for update;
  if not found then raise exception 'ai_approval_not_found'; end if;
  if v_approval.status <> 'pending' then return v_approval.status; end if;
  if p_status = 'denied' and app_private.ai_card_has(v_approval, 'executed') then
    raise exception 'ai_card_approved';
  end if;
  -- The wall clock after the locks: a transaction's now() is when it began, before it waited.
  if p_status = 'expired' and v_approval.expires_at > pg_catalog.clock_timestamp() then
    raise exception 'ai_approval_not_expired';
  end if;
  update public.ai_approvals approval
  set status = case when approval.expires_at <= pg_catalog.clock_timestamp() then 'expired' else p_status end,
    decided_at = now()
  where approval.id = v_approval.id
  returning * into v_approval;
  perform app_private.show_ai_approval(v_approval, null);
  return v_approval.status;
end;
$$;
revoke all on function app_private.close_ai_approval(uuid, uuid, uuid, public.ai_approval_status)
  from public, anon, authenticated, service_role;


-- The provenance of a change WerkFlow KI makes for an approving person: set
-- for one transaction by the approval's write function, read by the domain's
-- write function into its history entry. Null for every other change.
create function app_private.ai_provenance()
returns jsonb language sql stable set search_path = '' as $$
  select nullif(pg_catalog.current_setting('werkflow.ai_provenance', true), '')::jsonb;
$$;
revoke all on function app_private.ai_provenance() from public, anon, authenticated, service_role;

-- Locks the author's approval, after its card, for its tool's write function.
-- Returns it when it already ran, so a repeat answers with the first result;
-- otherwise only a pending one the author may still run: with effective
-- access, while the organization's switch is on (held on until commit),
-- before it expires, for the tool and for arguments of its hash, on a card
-- with no denied change. Refusals: ai_approval_not_found,
-- ai_actor_without_access, ai_disabled, ai_approval_closed, ai_card_denied,
-- ai_approval_expired, ai_approval_changed.
create function app_private.lock_ai_approval(
  p_organization_id uuid,
  p_actor_id uuid,
  p_approval_id uuid,
  p_tool_name text,
  p_arguments jsonb
)
returns public.ai_approvals language plpgsql security definer set search_path = '' as $$
declare
  v_approval public.ai_approvals;
  v_enabled boolean;
begin
  -- The order of read_ai_card, which decide_ai_card runs first: the switch, whose shared lock
  -- holds a switch-off back until this write commits, the actor's membership, then the thread.
  perform 1 from public.ai_organization_settings setting
  where setting.organization_id = p_organization_id and setting.enabled
  for share;
  v_enabled := found;
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
  for share;
  perform app_private.lock_ai_card(p_organization_id, p_approval_id);
  select * into v_approval from public.ai_approvals approval
  where approval.id = p_approval_id and approval.organization_id = p_organization_id
    and approval.user_id = p_actor_id and approval.tool_name = p_tool_name
  for update;
  if not found then raise exception 'ai_approval_not_found'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'ai_actor_without_access';
  end if;
  if v_approval.status = 'executed' then return v_approval; end if;
  if not v_enabled then raise exception 'ai_disabled'; end if;
  if v_approval.status <> 'pending' then raise exception 'ai_approval_closed'; end if;
  if app_private.ai_card_has(v_approval, 'denied') then raise exception 'ai_card_denied'; end if;
  if v_approval.expires_at <= pg_catalog.clock_timestamp() then raise exception 'ai_approval_expired'; end if;
  if v_approval.arguments_hash is distinct from app_private.ai_arguments_hash(p_arguments) then
    raise exception 'ai_approval_changed';
  end if;
  return v_approval;
end;
$$;
revoke all on function app_private.lock_ai_approval(uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated, service_role;

-- The capture keeps its signature and return shape; its history entry gains the optional via key.
create or replace function public.create_client_request(
  p_actor_id uuid,
  p_organization_id uuid,
  p_summary text,
  p_details text,
  p_request_number text,
  p_client_id uuid,
  p_site_id uuid,
  p_contact_id uuid,
  p_caller_name text,
  p_caller_phone text,
  p_caller_email text,
  p_caller_address text,
  p_category public.request_category,
  p_urgency public.request_urgency,
  p_source public.request_source,
  p_assigned_to uuid,
  p_received_at timestamptz,
  p_callback_due_at timestamptz default null,
  p_equipment_id uuid default null,
  p_attempt_key uuid default null
)
returns public.client_requests
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_request public.client_requests;
  v_constraint text;
begin
  if p_actor_id is null or p_organization_id is null then raise exception 'invalid_input'; end if;
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);
  -- Captures under one key run in turn, so a concurrent retry finds the
  -- first request here instead of colliding with its number.
  if p_attempt_key is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      p_organization_id::text || ':client_request_capture:' || p_attempt_key::text, 0
    ));
    select * into v_request from public.client_requests request
    where request.organization_id = p_organization_id and request.attempt_key = p_attempt_key;
    if found then return v_request; end if;
  end if;

  if coalesce(btrim(p_summary), '') = '' then raise exception 'summary_required'; end if;
  perform app_private.assert_work_customer_references(p_organization_id, p_client_id, p_site_id, p_contact_id);
  perform app_private.assert_request_equipment(p_organization_id, p_client_id, p_site_id, p_equipment_id, true);
  perform app_private.assert_request_assignee(p_organization_id, p_assigned_to);

  begin
    insert into public.client_requests (
      organization_id, request_number, client_id, contact_id, site_id, equipment_id,
      caller_name, caller_phone, caller_email, caller_address, summary, details,
      category, urgency, source, assigned_to, received_at, callback_due_at, attempt_key, created_by
    ) values (
      p_organization_id, p_request_number, p_client_id, p_contact_id, p_site_id, p_equipment_id,
      p_caller_name, p_caller_phone, p_caller_email, p_caller_address, p_summary, p_details,
      coalesce(p_category, 'sonstiges'), coalesce(p_urgency, 'normal'), coalesce(p_source, 'telefon'),
      p_assigned_to, coalesce(p_received_at, now()), p_callback_due_at, p_attempt_key, p_actor_id
    )
    returning * into v_request;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'client_requests_org_number_unique' then raise exception 'request_number_taken'; end if;
    raise;
  end;

  insert into public.client_request_events (
    organization_id, request_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, v_request.id, 'created',
    jsonb_build_object(
      'summary', v_request.summary, 'category', v_request.category, 'urgency', v_request.urgency,
      'source', v_request.source, 'clientId', v_request.client_id
    ) || jsonb_strip_nulls(jsonb_build_object(
      'callbackDueAt', v_request.callback_due_at, 'equipmentId', v_request.equipment_id,
      'via', app_private.ai_provenance()
    )),
    p_actor_id
  );

  return v_request;
end;
$$;

-- `anfrage_anlegen`'s write: captures the Anfrage its author approved,
-- written from the approved arguments themselves through create_client_request
-- under the approval's id as the key, with "via WerkFlow KI" in its history,
-- and marks the approval executed in the same transaction. A repeat returns
-- the first request and writes nothing; `created` says which call wrote it. Refusals: those of
-- app_private.lock_ai_approval and create_client_request, and
-- ai_approval_key_taken when another capture already holds the key.
create function app_private.create_client_request_from_ai_approval(
  p_organization_id uuid,
  p_actor_id uuid,
  p_approval_id uuid,
  p_arguments jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_approval public.ai_approvals;
  v_request public.client_requests;
begin
  v_approval := app_private.lock_ai_approval(p_organization_id, p_actor_id, p_approval_id,
    'anfrage_anlegen', p_arguments);
  -- create_client_request's lock on this key: a capture under it that is still running finishes first.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':client_request_capture:' || v_approval.id::text, 0
  ));
  select * into v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.attempt_key = v_approval.id;
  if v_approval.status = 'executed' then
    if v_request.id is null then raise exception 'ai_approval_closed'; end if;
    return pg_catalog.jsonb_build_object('requestId', v_request.id, 'created', false);
  end if;
  if v_request.id is not null then raise exception 'ai_approval_key_taken'; end if;
  -- The key lock may have waited: the approval must still be valid on the wall clock now.
  if v_approval.expires_at <= pg_catalog.clock_timestamp() then raise exception 'ai_approval_expired'; end if;

  perform pg_catalog.set_config('werkflow.ai_provenance', pg_catalog.jsonb_build_object(
    'agent', 'werkflow_ki', 'threadId', v_approval.thread_id, 'toolCallId', v_approval.tool_call_id,
    'approvalId', v_approval.id
  )::text, true);
  v_request := public.create_client_request(
    p_actor_id, p_organization_id,
    p_arguments ->> 'kurzbeschreibung', p_arguments ->> 'beschreibung', null,
    (p_arguments ->> 'kundeId')::uuid, null, null,
    p_arguments ->> 'anrufer', p_arguments ->> 'telefon', p_arguments ->> 'email', p_arguments ->> 'adresse',
    coalesce((p_arguments ->> 'kategorie')::public.request_category, 'sonstiges'),
    coalesce((p_arguments ->> 'dringlichkeit')::public.request_urgency, 'normal'),
    'telefon', null, null, null, null, v_approval.id
  );
  perform pg_catalog.set_config('werkflow.ai_provenance', '', true);

  update public.ai_approvals approval set status = 'executed', decided_at = now()
  where approval.id = v_approval.id
  returning * into v_approval;
  perform app_private.show_ai_approval(v_approval, pg_catalog.jsonb_build_object(
    'label', coalesce(v_request.request_number, 'Anfrage'), 'href', '/anfragen/' || v_request.id
  ));
  return pg_catalog.jsonb_build_object('requestId', v_request.id, 'created', true);
end;
$$;
revoke all on function app_private.create_client_request_from_ai_approval(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- The person's decision on one WerkFlow KI card, in one transaction. It reads
-- the whole card under its thread's lock (public.read_ai_card) and, while the
-- card is unchanged, denies every waiting change or runs each through its
-- tool's write with the arguments the tool parsed again (p_arguments, by
-- approval id; null when they no longer parse). Each change runs in its own
-- savepoint: one its domain refuses, one past its expiry and one on a card
-- denied meanwhile close as failed, expired or denied, and the others still
-- run. A switched-off organization, a lost access or manager role, a denial
-- after a change ran (ai_card_approved) and every other failure change nothing. Returns the
-- verdict, the card, and the tool of each change it wrote.
create function public.decide_ai_card(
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
revoke all on function public.decide_ai_card(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.decide_ai_card(uuid, uuid, uuid, text, jsonb) to service_role;
