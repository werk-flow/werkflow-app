-- WerkFlow KI drafts into a record a person finishes (werk-flow/werkflow-planning#541,
-- B19 and B20 of #20, docs/features/ai-automations.md).
--
-- 1. ai_drafts: one row per draft WerkFlow KI wrote, keyed by the object's
--    type and id and the version the draft made of it, with its author, its
--    thread and the tool call's row. The object's page shows „KI-Entwurf“
--    while the object is still at that version. Rows are append-only and
--    outlive their thread: a deleted thread leaves the draft's row without it.
-- 2. save_ai_offer_draft: an offer's Titel and Positionen as WerkFlow KI drafted
--    them, through the editor's write function save_offer_content, unchanged,
--    and the draft's row in the same transaction. A repeat of the call answers
--    its first save and saves nothing more. An attempt key that another save
--    of the actor used is refused, so no save of a person gains the label.
--
-- Clients read and write nothing: the server reads a draft's row after it
-- established the caller's role, and writes one only through the save. Should
-- a grant to a client role appear, the policy still shows a person only their
-- own drafts.

create table public.ai_drafts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  object_type text not null check (object_type in ('offer')),
  object_id uuid not null,
  -- The object's version the draft wrote, such as an offer's content version.
  object_version integer not null check (object_version > 0),
  user_id uuid not null,
  thread_id uuid references public.ai_threads (id) on delete set null,
  -- The tool call's row in the thread: one draft per call.
  item_key text not null check (char_length(item_key) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (organization_id, object_type, object_id, object_version),
  unique (organization_id, thread_id, item_key)
);

create index ai_drafts_thread_idx on public.ai_drafts (thread_id);

alter table public.ai_drafts enable row level security;
revoke all on table public.ai_drafts from public, anon, authenticated, service_role;
grant select on table public.ai_drafts to service_role;

create policy ai_drafts_author_reads_own on public.ai_drafts
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Append-only; a deleted thread's set null and a deleted organization's cascade stay.
create trigger guard_event_ledger_history before update or delete on public.ai_drafts
  for each row execute function app_private.guard_event_ledger_history();

-- The version an earlier save of this call wrote into the offer, or null.
-- Refusals: ai_thread_not_found unless the thread is the actor's own in the
-- organization; ai_attempt_key_taken when the call drafted into another object.
create function app_private.ai_draft_of_call(
  p_organization_id uuid,
  p_actor_id uuid,
  p_thread_id uuid,
  p_item_key text,
  p_offer_id uuid
)
returns integer
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_draft public.ai_drafts;
begin
  if not exists (
    select 1 from public.ai_threads thread
    where thread.id = p_thread_id and thread.organization_id = p_organization_id
      and thread.user_id = p_actor_id
  ) then
    raise exception 'ai_thread_not_found';
  end if;
  select * into v_draft from public.ai_drafts draft
  where draft.organization_id = p_organization_id and draft.thread_id = p_thread_id
    and draft.item_key = p_item_key;
  if found and (v_draft.object_type <> 'offer' or v_draft.object_id <> p_offer_id) then
    raise exception 'ai_attempt_key_taken';
  end if;
  return v_draft.object_version;
end;
$$;
revoke all on function app_private.ai_draft_of_call(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function app_private.ai_draft_of_call(uuid, uuid, uuid, text, uuid) to service_role;

-- Records the offer version a call's save wrote, beside it in its transaction.
-- It checks what it records itself, whoever calls it: the actor is an Admin
-- or Büro member with effective access, the offer is the organization's at
-- that content version, and the thread is the actor's own there. Refusals:
-- not_authorized, offer_not_found, offer_changed, ai_thread_not_found.
create function app_private.record_ai_offer_draft(
  p_organization_id uuid,
  p_actor_id uuid,
  p_offer_id uuid,
  p_content_version integer,
  p_thread_id uuid,
  p_item_key text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_content_version integer;
begin
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role = any (array['admin'::public.org_role, 'buero'::public.org_role])
      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)
  ) then
    raise exception 'not_authorized';
  end if;
  select offer.content_version into v_content_version from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id;
  if not found then raise exception 'offer_not_found'; end if;
  if v_content_version is distinct from p_content_version then raise exception 'offer_changed'; end if;
  if not exists (
    select 1 from public.ai_threads thread
    where thread.id = p_thread_id and thread.organization_id = p_organization_id
      and thread.user_id = p_actor_id
  ) then
    raise exception 'ai_thread_not_found';
  end if;
  insert into public.ai_drafts (
    organization_id, object_type, object_id, object_version, user_id, thread_id, item_key
  ) values (
    p_organization_id, 'offer', p_offer_id, p_content_version, p_actor_id, p_thread_id, p_item_key
  );
end;
$$;
revoke all on function app_private.record_ai_offer_draft(uuid, uuid, uuid, integer, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.record_ai_offer_draft(uuid, uuid, uuid, integer, uuid, text)
  to service_role;

-- Writes an offer's content for the author of a WerkFlow KI thread and records
-- the draft. It takes save_offer_content's locks in its order first, so the
-- checks and the save see one state. A call that drafted before answers its
-- saved version and saves nothing more; an attempt key that another save of
-- the actor used is refused. save_offer_content then checks the actor's
-- office role, the offer, its state and the expected version. Refusals:
-- ai_thread_not_found, ai_attempt_key_taken and every refusal of save_offer_content.
create function public.save_ai_offer_draft(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_content_version integer,
  p_attempt_key uuid,
  p_sections jsonb,
  p_totals jsonb,
  p_thread_id uuid,
  p_item_key text
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_offer public.offers;
  v_drafted integer;
  v_saved jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_offer from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  for update;
  v_drafted := app_private.ai_draft_of_call(p_organization_id, p_actor_id, p_thread_id, p_item_key, p_offer_id);
  if v_drafted is not null then
    return jsonb_build_object('contentVersion', v_drafted, 'updatedAt', v_offer.updated_at);
  end if;
  if exists (
    select 1 from public.offer_events event
    where event.organization_id = p_organization_id and event.offer_id = p_offer_id
      and event.actor_id = p_actor_id and event.attempt_key = p_attempt_key
      and event.event_type = 'content_changed'
  ) then
    raise exception 'ai_attempt_key_taken';
  end if;
  v_saved := public.save_offer_content(p_actor_id, p_organization_id, p_offer_id,
    p_expected_content_version, p_attempt_key, p_sections, p_totals);
  perform app_private.record_ai_offer_draft(p_organization_id, p_actor_id, p_offer_id,
    (v_saved ->> 'contentVersion')::integer, p_thread_id, p_item_key);
  return v_saved;
end;
$$;
revoke all on function public.save_ai_offer_draft(uuid, uuid, uuid, integer, uuid, jsonb, jsonb, uuid, text)
  from public, anon, authenticated;
grant execute on function public.save_ai_offer_draft(uuid, uuid, uuid, integer, uuid, jsonb, jsonb, uuid, text)
  to service_role;
