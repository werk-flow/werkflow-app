-- A reasoned contact exception sent again after a lost answer adds no second history entry
-- (werk-flow/werkflow-planning#1258).
--
-- The function claims p_attempt_key with app_private.claim_write_attempt (20271021090001) after its actor
-- check: the same exception from the same person answers without a write, and another one under the key
-- raises attempt_changed. A call without a key records every time, as before: its claim takes a fresh key.
--
-- The request is what the person entered: customer, Ansprechpartner, channel, purpose and reason. The
-- warnings stay out of it, because the server reads them from the current Kontaktvorgaben, which may change
-- between two sends. For the same reason the function, and no longer its caller, refuses a call without
-- warnings (exception_not_required): it does so after the claim, so a repeat is answered first.
--
-- Expand-only: the parameters of the replaced function keep their names and order, and the new one defaults
-- to null. The result becomes void: the deployed build reads only the error, and it never sends a call
-- without warnings.

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release calls this function by name with its 8 parameters, unchanged in the replacement below, and reads no result; the added p_attempt_key defaults to null
drop function public.record_client_communication_exception(uuid, uuid, uuid, text, text, jsonb, text, uuid);

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release passes the first 8 parameters by name, which keep their names and order; p_attempt_key defaults to null
create function public.record_client_communication_exception(
  p_organization_id uuid, p_client_id uuid, p_contact_id uuid, p_channel text, p_purpose text,
  p_warnings jsonb, p_reason text, p_actor_id uuid, p_attempt_key uuid default null
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.assert_p1_10_manager(p_organization_id, p_actor_id);
  p_attempt_key := coalesce(p_attempt_key, gen_random_uuid());
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'record_client_communication_exception', jsonb_build_object('clientId', p_client_id,
      'contactId', p_contact_id, 'channel', p_channel, 'purpose', p_purpose, 'reason', btrim(p_reason)));
  if not v_first then return; end if;
  if coalesce(p_warnings, '[]'::jsonb) = '[]'::jsonb then raise exception 'exception_not_required'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 1000 then
    raise exception 'communication exception reason is required and limited to 1000 characters';
  end if;
  if p_channel not in ('phone', 'email', 'sms', 'letter', 'in_person') then raise exception 'invalid channel'; end if;
  if p_purpose not in ('appointment_service', 'marketing', 'commercial_required') then
    raise exception 'invalid purpose';
  end if;
  if not exists (select 1 from public.clients where id = p_client_id and organization_id = p_organization_id) then
    raise exception 'communication exception customer mismatch';
  end if;
  if p_contact_id is not null and not exists (
    select 1 from public.client_contacts
    where id = p_contact_id and client_id = p_client_id and organization_id = p_organization_id
  ) then raise exception 'communication exception contact mismatch'; end if;
  insert into public.client_communication_preference_events (
    organization_id, client_id, event_type, event_payload, actor_id
  ) values (
    p_organization_id, p_client_id, 'exception_acknowledged',
    jsonb_build_object('contactId', p_contact_id, 'channel', p_channel, 'purpose', p_purpose,
      'warnings', p_warnings, 'reason', btrim(p_reason), 'outcome', 'contact_app_opened_not_delivered'),
    p_actor_id
  );
end;
$$;
revoke all on function public.record_client_communication_exception(uuid, uuid, uuid, text, text, jsonb, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.record_client_communication_exception(uuid, uuid, uuid, text, text, jsonb, text, uuid, uuid)
  to service_role;
