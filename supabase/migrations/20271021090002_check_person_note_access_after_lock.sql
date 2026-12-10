-- Both person note writers use this check after locking the note.
-- A scheduled suspension can take effect while either writer waits.
create or replace function app_private.lock_person_memory(p_organization_id uuid, p_user_id uuid)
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
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_user_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'ai_actor_without_access';
  end if;
  return v_memory;
end;
$$;

-- Check access again after locking the approval for either tool.
create or replace function app_private.lock_ai_approval(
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
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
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
