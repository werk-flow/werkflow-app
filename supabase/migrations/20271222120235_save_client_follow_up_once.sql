-- Keep create_client_follow_up available to the deployed build.
create function public.create_client_follow_up_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_values jsonb
)
returns public.client_follow_ups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_follow_up public.client_follow_ups;
begin
  if p_organization_id is null or p_actor_id is null or p_client_id is null
    or p_attempt_key is null or jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'invalid_input';
  end if;
  -- As on an edit, lock the manager before the trigger checks the owner and source.
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);

  if not app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_attempt_key, 'create_client_follow_up_once',
    jsonb_build_object('client_id', p_client_id, 'values', p_values)
  ) then
    select * into v_follow_up from public.client_follow_ups
    where organization_id = p_organization_id and client_id = p_client_id and id = p_attempt_key
    for share;
    if not found then raise exception 'follow_up_not_found'; end if;
  else
    insert into public.client_follow_ups (
      id, organization_id, client_id, source_type, source_id, title, note, owner_user_id, due_at, created_by, updated_by
    ) values (
      p_attempt_key, p_organization_id, p_client_id, p_values->>'source_type', (p_values->>'source_id')::uuid,
      btrim(p_values->>'title'), nullif(btrim(p_values->>'note'), ''),
      (p_values->>'owner_user_id')::uuid, (p_values->>'due_at')::timestamptz, p_actor_id, p_actor_id
    ) returning * into v_follow_up;
    insert into public.client_follow_up_events (
      organization_id, client_id, follow_up_id, event_type, event_payload, actor_id
    ) values (
      p_organization_id, p_client_id, v_follow_up.id, 'created',
      jsonb_build_object('ownerUserId', v_follow_up.owner_user_id, 'dueAt', v_follow_up.due_at,
        'sourceType', v_follow_up.source_type, 'sourceId', v_follow_up.source_id), p_actor_id
    );
  end if;

  -- A scheduled suspension can fall due while either path waits.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_follow_up;
end;
$$;

revoke all on function public.create_client_follow_up_once(uuid, uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_client_follow_up_once(uuid, uuid, uuid, uuid, jsonb)
  to service_role;

create or replace function public.update_client_follow_up(
  p_follow_up_id uuid,p_organization_id uuid,p_title text,p_note text,p_owner_user_id uuid,p_due_at timestamptz,
  p_source_type text,p_source_id uuid,p_actor_id uuid,p_reason text default null
) returns public.client_follow_ups language plpgsql security invoker set search_path=public as $$
declare v_before public.client_follow_ups; v_after public.client_follow_ups; v_event_type text;
begin
  perform app_private.assert_p1_10_manager(p_organization_id,p_actor_id);
  select * into v_before from public.client_follow_ups
  where id=p_follow_up_id and organization_id=p_organization_id for update;
  if not found then raise exception 'follow-up not found'; end if;
  if v_before.status = 'open' and nullif(btrim(p_reason), '') is null
    and v_before.title is not distinct from btrim(p_title)
    and v_before.note is not distinct from nullif(btrim(p_note), '')
    and v_before.owner_user_id is not distinct from p_owner_user_id
    and v_before.due_at is not distinct from p_due_at
    and v_before.source_type is not distinct from p_source_type
    and v_before.source_id is not distinct from p_source_id then
    return v_before;
  end if;
  if v_before.status <> 'open' then raise exception 'only open follow-ups can be edited'; end if;
  update public.client_follow_ups set title=btrim(p_title),note=nullif(btrim(coalesce(p_note,'')),''),
    owner_user_id=p_owner_user_id,due_at=p_due_at,source_type=p_source_type,source_id=p_source_id,updated_by=p_actor_id
  where id=p_follow_up_id returning * into v_after;
  v_event_type := case when v_before.owner_user_id is distinct from v_after.owner_user_id then 'reassigned' else 'updated' end;
  insert into public.client_follow_up_events (organization_id,client_id,follow_up_id,event_type,event_payload,actor_id)
  values (p_organization_id,v_after.client_id,v_after.id,v_event_type,
    jsonb_build_object(
      'before',jsonb_build_object('title',v_before.title,'ownerUserId',v_before.owner_user_id,'dueAt',v_before.due_at,'sourceType',v_before.source_type,'sourceId',v_before.source_id),
      'after',jsonb_build_object('title',v_after.title,'ownerUserId',v_after.owner_user_id,'dueAt',v_after.due_at,'sourceType',v_after.source_type,'sourceId',v_after.source_id),
      'reason',nullif(btrim(coalesce(p_reason,'')),'')
    ),p_actor_id);
  return v_after;
end;
$$;

create or replace function public.transition_client_follow_up(
  p_follow_up_id uuid,p_organization_id uuid,p_target_status text,p_resolution_note text,p_actor_id uuid,p_reason text default null
) returns public.client_follow_ups language plpgsql security invoker set search_path=public as $$
declare v_before public.client_follow_ups; v_after public.client_follow_ups; v_event_type text;
begin
  perform app_private.assert_p1_10_manager(p_organization_id,p_actor_id);
  select * into v_before from public.client_follow_ups
  where id=p_follow_up_id and organization_id=p_organization_id for update;
  if not found then raise exception 'follow-up not found'; end if;
  if v_before.status = p_target_status and nullif(btrim(p_reason), '') is null
    and v_before.resolution_note is not distinct from nullif(btrim(p_resolution_note), '')
    and ((p_target_status = 'completed' and v_before.completed_by = p_actor_id)
      or (p_target_status = 'cancelled' and v_before.cancelled_by = p_actor_id)) then
    return v_before;
  end if;
  if p_target_status in ('completed','cancelled') and v_before.status <> 'open'
    then raise exception 'only open follow-ups can be completed or cancelled'; end if;
  if p_target_status='open' and v_before.status not in ('completed','cancelled')
    then raise exception 'only terminal follow-ups can be reopened'; end if;
  if p_target_status='open' and char_length(btrim(coalesce(p_reason,'')))=0
    then raise exception 'reopening requires a reason'; end if;
  if p_target_status not in ('open','completed','cancelled') then raise exception 'invalid follow-up target status'; end if;
  update public.client_follow_ups set
    status=p_target_status,
    resolution_note=case when p_target_status='open' then null else nullif(btrim(coalesce(p_resolution_note,'')),'') end,
    completed_by=case when p_target_status='completed' then p_actor_id else null end,
    completed_at=case when p_target_status='completed' then now() else null end,
    cancelled_by=case when p_target_status='cancelled' then p_actor_id else null end,
    cancelled_at=case when p_target_status='cancelled' then now() else null end,
    updated_by=p_actor_id
  where id=p_follow_up_id returning * into v_after;
  v_event_type := case p_target_status when 'completed' then 'completed' when 'cancelled' then 'cancelled' else 'reopened' end;
  insert into public.client_follow_up_events (organization_id,client_id,follow_up_id,event_type,event_payload,actor_id)
  values (p_organization_id,v_after.client_id,v_after.id,v_event_type,
    jsonb_build_object('previousStatus',v_before.status,'status',v_after.status,'resolutionNote',v_after.resolution_note,'reason',nullif(btrim(coalesce(p_reason,'')),'')),p_actor_id);
  return v_after;
end;
$$;
