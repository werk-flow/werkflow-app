-- The request picker lists office members. The request write also accepts
-- an active field worker, as it did before.
create or replace function app_private.assert_request_assignee(p_organization_id uuid, p_assigned_to uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if p_assigned_to is not null and app_private.effective_member_role(p_organization_id, p_assigned_to) is null then
    raise exception 'assignee_not_found';
  end if;
end;
$$;

-- Compare the assignee on the locked row, including when an older form sends it unchanged.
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
  if v_changed.assigned_to is distinct from v_previous.assigned_to then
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

-- The service role checks the new owner through the same wrapper as the actor.
create or replace function public.update_offer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_title text,
  p_site_id uuid,
  p_contact_id uuid,
  p_recipient_client_id uuid,
  p_valid_until date,
  p_opening_text text,
  p_closing_text text,
  p_owner_user_id uuid,
  p_skonto_tiers jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_old public.offers;
  v_new public.offers;
  v_replayed integer;
  v_archived boolean;
  v_changes jsonb;
begin
  if p_actor_id is null or p_organization_id is null or p_offer_id is null or p_attempt_key is null
    or p_expected_version is null or p_valid_until is null or p_owner_user_id is null
    or p_opening_text is null or p_closing_text is null
    or btrim(coalesce(p_title, '')) = '' or char_length(btrim(p_title)) > 200
    or char_length(p_opening_text) > 4000 or char_length(p_closing_text) > 4000
    or (p_skonto_tiers is not null and not app_private.skonto_tiers_are_valid(p_skonto_tiers))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_old from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  for update;
  if not found then raise exception 'offer_not_found'; end if;
  -- Under the row lock an earlier call under the same key has committed its event.
  select event.version into v_replayed from public.offer_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
    and event.offer_id = p_offer_id and event.actor_id = p_actor_id and event.event_type = 'changed';
  if found then
    return jsonb_build_object('version', v_replayed, 'updatedAt', v_old.updated_at);
  end if;
  if v_old.status <> 'entwurf' then raise exception 'offer_not_editable'; end if;
  -- An older build shows no tiers, so it saves no header of an offer that holds some.
  if p_skonto_tiers is null and v_old.skonto_tiers <> '[]'::jsonb then
    raise exception 'offer_not_editable';
  end if;
  if v_old.version <> p_expected_version then raise exception 'offer_changed'; end if;

  if p_site_id is not null and not exists (
    select 1 from public.client_sites site
    where site.id = p_site_id and site.organization_id = p_organization_id and site.client_id = v_old.client_id
  ) then
    raise exception 'site_not_found';
  end if;
  if p_contact_id is not null and not exists (
    select 1 from public.client_contacts contact
    where contact.id = p_contact_id and contact.organization_id = p_organization_id
      and contact.client_id = v_old.client_id
  ) then
    raise exception 'contact_not_found';
  end if;
  if p_recipient_client_id is not null then
    select client.archived_at is not null into v_archived from public.clients client
    where client.id = p_recipient_client_id and client.organization_id = p_organization_id
    for share;
    if not found then raise exception 'recipient_not_found'; end if;
    if v_archived and p_recipient_client_id is distinct from v_old.recipient_client_id then
      raise exception 'recipient_archived';
    end if;
  end if;
  if p_owner_user_id is distinct from v_old.owner_user_id then
    begin
      perform app_private.lock_office_actor(p_organization_id, p_owner_user_id);
    exception when raise_exception then
      if sqlerrm = 'not_authorized' then raise exception 'owner_not_found'; end if;
      raise;
    end;
  end if;

  v_new := v_old;
  v_new.title := btrim(p_title);
  v_new.site_id := p_site_id;
  v_new.contact_id := p_contact_id;
  v_new.recipient_is_default := p_recipient_client_id is null;
  -- A default recorded before 20271001180000 may name the Objekt's
  -- Rechnungsempfänger; a save with the same Einsatzort keeps it.
  v_new.recipient_client_id := coalesce(p_recipient_client_id,
    case when v_old.recipient_is_default and p_site_id is not distinct from v_old.site_id
      then v_old.recipient_client_id end,
    (app_private.default_billing_recipient(p_organization_id, v_old.client_id, p_site_id)).recipient_client_id);
  v_new.valid_until := p_valid_until;
  v_new.opening_text := p_opening_text;
  v_new.closing_text := p_closing_text;
  v_new.owner_user_id := p_owner_user_id;
  v_new.skonto_tiers := coalesce(p_skonto_tiers, v_old.skonto_tiers);

  select coalesce(jsonb_object_agg(field, jsonb_build_object('old', old_row -> field, 'new', new_row -> field)), '{}')
  into v_changes
  from (select to_jsonb(v_old) as old_row, to_jsonb(v_new) as new_row) rows,
    unnest(array['title', 'site_id', 'contact_id', 'recipient_client_id', 'recipient_is_default',
      'valid_until', 'opening_text', 'closing_text', 'owner_user_id', 'skonto_tiers']) field
  where (old_row -> field) is distinct from (new_row -> field);
  if v_changes = '{}' then
    return jsonb_build_object('version', v_old.version, 'updatedAt', v_old.updated_at);
  end if;

  update public.offers offer set
    title = v_new.title, site_id = v_new.site_id, contact_id = v_new.contact_id,
    recipient_client_id = v_new.recipient_client_id, recipient_is_default = v_new.recipient_is_default,
    valid_until = v_new.valid_until, opening_text = v_new.opening_text,
    closing_text = v_new.closing_text, owner_user_id = v_new.owner_user_id,
    skonto_tiers = v_new.skonto_tiers,
    version = offer.version + 1, updated_by = p_actor_id
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
    and offer.version = p_expected_version
  returning offer.updated_at into v_new.updated_at;
  insert into public.offer_events (
    organization_id, offer_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, p_offer_id, 'changed', v_old.status, v_old.version + 1, v_changes,
    p_actor_id, p_attempt_key
  );
  return jsonb_build_object('version', v_old.version + 1, 'updatedAt', v_new.updated_at);
end;
$$;
