-- A retry after a lost reply returns the saved step. The previous release
-- still calls create_job_instruction_item during rollout.
create function public.create_instruction_item_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_job_id uuid,
  p_project_id uuid,
  p_content text,
  p_after_item_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_ids uuid[];
  v_position integer;
begin
  if p_attempt_key is null or num_nonnulls(p_job_id, p_project_id) <> 1 then
    raise exception 'invalid_input';
  end if;

  -- Lock access and the claim before taking the same owner and item locks
  -- as create_job_instruction_item, reorder_instruction_items and delete_instruction_item.
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_attempt_key, 'create_instruction_item_once',
    jsonb_build_object('job_id', p_job_id, 'project_id', p_project_id,
      'content', p_content, 'after_item_id', p_after_item_id)
  ) then
    if not exists (
      select 1 from public.job_instruction_items item
      where item.organization_id = p_organization_id and item.id = p_attempt_key
        and (item.job_id = p_job_id or item.project_id = p_project_id)
    ) then
      raise exception 'item_not_found';
    end if;
  else
    v_current_ids := app_private.lock_instruction_list(p_organization_id, p_job_id, p_project_id);
    if coalesce(btrim(p_content), '') = '' then raise exception 'content_required'; end if;
    v_position := cardinality(v_current_ids);
    if p_after_item_id is not null then
      v_position := array_position(v_current_ids, p_after_item_id);
      if v_position is null then raise exception 'item_not_found'; end if;
    end if;

    insert into public.job_instruction_items (id, organization_id, job_id, project_id, content, sort_order, created_by)
    values (p_attempt_key, p_organization_id, p_job_id, p_project_id, p_content, v_position, p_actor_id);
    perform app_private.write_instruction_order(
      p_organization_id,
      v_current_ids[1:v_position] || p_attempt_key || v_current_ids[v_position + 1:]
    );
  end if;

  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return p_attempt_key;
end;
$$;

revoke all on function public.create_instruction_item_once(uuid, uuid, uuid, uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.create_instruction_item_once(uuid, uuid, uuid, uuid, uuid, text, uuid)
  to service_role;
