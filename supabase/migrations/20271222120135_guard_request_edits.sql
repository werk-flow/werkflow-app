create or replace function public.update_client_request(
  p_actor_id uuid,
  p_organization_id uuid,
  p_request_id uuid,
  p_changes jsonb
)
returns public.client_requests
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_editable_columns constant text[] := array[
    'summary', 'details', 'request_number', 'client_id', 'site_id', 'contact_id', 'equipment_id',
    'caller_name', 'caller_phone', 'caller_email', 'caller_address', 'category', 'urgency', 'source',
    'assigned_to', 'received_at', 'callback_due_at', 'status'
  ];
  v_expected jsonb := p_changes -> '_expected';
  v_changes jsonb;
  v_assignments text;
  v_previous public.client_requests;
  v_changed public.client_requests;
  v_request public.client_requests;
  v_constraint text;
  v_event_type text;
begin
  -- Older callers and status and customer commands carry no opening values.
  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then raise exception 'invalid_input'; end if;
    p_changes := p_changes - '_expected';
  end if;
  v_changes := p_changes;
  v_assignments := app_private.work_edit_assignments(p_changes, v_editable_columns);
  if p_actor_id is null or p_organization_id is null or p_request_id is null or v_assignments is null then
    raise exception 'invalid_input';
  end if;
  -- An edit only moves between the open states; conversion and closing have
  -- their own functions.
  if p_changes ? 'status' and coalesce(p_changes ->> 'status', '') not in ('offen', 'in_klaerung') then
    raise exception 'invalid_input';
  end if;

  select * into v_previous from public.client_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id
  for no key update;
  if not found then raise exception 'request_not_found'; end if;
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);
  if v_previous.status not in ('offen', 'in_klaerung') then raise exception 'request_not_editable'; end if;

  -- Overlay only the original values on the locked row. Database types compare
  -- timestamps by instant and distinguish a cleared field from an omitted one.
  if v_expected is not null then
    if not (v_expected ?& array(select jsonb_object_keys(p_changes)))
       or not (p_changes ?& array(select jsonb_object_keys(v_expected))) then
      raise exception 'invalid_input';
    end if;
    if jsonb_populate_record(v_previous, v_expected) is distinct from v_previous then
      raise exception 'stale_request';
    end if;
  end if;

  v_changed := jsonb_populate_record(v_previous, p_changes);
  if p_changes ? 'summary' and coalesce(btrim(v_changed.summary), '') = '' then
    raise exception 'summary_required';
  end if;
  if p_changes ?| array['client_id', 'site_id', 'contact_id'] then
    perform app_private.assert_work_customer_references(
      p_organization_id, v_changed.client_id, v_changed.site_id, v_changed.contact_id
    );
  end if;
  -- The Anlage hangs off the site: another customer or site without a named
  -- Anlage drops it.
  if not p_changes ? 'equipment_id'
     and v_previous.equipment_id is not null
     and (v_changed.client_id is distinct from v_previous.client_id
          or v_changed.site_id is distinct from v_previous.site_id) then
    v_changes := v_changes || jsonb_build_object('equipment_id', null);
    v_changed.equipment_id := null;
    v_assignments := app_private.work_edit_assignments(v_changes, v_editable_columns);
  end if;
  if v_changes ?| array['client_id', 'site_id', 'equipment_id'] then
    perform app_private.assert_request_equipment(
      p_organization_id, v_changed.client_id, v_changed.site_id, v_changed.equipment_id,
      v_changed.equipment_id is distinct from v_previous.equipment_id
    );
  end if;
  if p_changes ? 'assigned_to' then
    perform app_private.assert_request_assignee(p_organization_id, v_changed.assigned_to);
  end if;

  begin
    execute format(
      'update public.client_requests request set %s
       from jsonb_populate_record(null::public.client_requests, $1) changes
       where request.organization_id = $2 and request.id = $3
       returning request.*',
      v_assignments
    ) into v_request using v_changes, p_organization_id, p_request_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'client_requests_org_number_unique' then raise exception 'request_number_taken'; end if;
    raise;
  end;

  v_event_type := case
    when p_changes ? 'client_id' and v_request.client_id is not null and v_previous.client_id is null
      then 'matched'
    when p_changes ? 'status' and v_request.status <> v_previous.status then 'status_changed'
    else 'updated'
  end;

  insert into public.client_request_events (
    organization_id, request_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, p_request_id, v_event_type,
    jsonb_build_object(
      'changedFields',
      (select jsonb_agg(change_key order by change_key) from jsonb_object_keys(v_changes) change_key)
    ),
    p_actor_id
  );

  return v_request;
end;
$$;
