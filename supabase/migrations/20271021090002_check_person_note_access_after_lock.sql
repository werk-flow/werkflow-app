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
