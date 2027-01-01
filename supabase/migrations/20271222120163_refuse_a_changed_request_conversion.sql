-- A repeated conversion of an Anfrage answers with the first work, and a changed one under the same key is
-- refused with attempt_changed (werk-flow/werkflow-planning#1520). Until now the change was dropped silently.
--
-- Expand-only: every signature stays. The deployed build keeps calling the conversions into a job and a
-- project it knows, which claim nothing; the two new functions beside them claim the key and then call them.
-- The conversion into an offer already receives everything the dialog sent, so it claims the key itself. The
-- deployed build already shows attempt_changed.
--
-- p_sent is the dialog's input as it was sent, never what the server derived from it: an assessment of the
-- people and the calendar can answer differently on the next press.
--
-- Lock order, as the conversion into an offer already has it: the actor's membership, the request, the key's
-- claim, then the locks of the conversion.
--
-- A request converted without a claim answers its first repeat as before, and that repeat claims the key.

-- Converts an open request into a standalone job, once. Without p_job it only answers a repeat: the caller
-- saw the request converted and assessed no job. A call without a key is no repeat of another.
-- Refusals: not_authorized, request_not_found, already_converted (another target or key, a closed request),
-- attempt_changed and those of convert_client_request_to_job_with_visit_assessment.
create function public.convert_client_request_to_job_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_request_id uuid,
  p_attempt_key uuid,
  p_sent jsonb,
  p_job jsonb default null,
  p_selected_user_ids uuid[] default null,
  p_assessed_for_date date default null,
  p_selected_employee_record_ids uuid[] default null,
  p_requirements_snapshot jsonb default null,
  p_coverage_snapshot jsonb default null,
  p_coverage_fingerprint text default null,
  p_override_reason text default null,
  p_team_source_id uuid default null,
  p_record_assessment boolean default null,
  p_template_version_id uuid default null,
  p_template_assessment boolean default null,
  p_visit_assessment jsonb default null
)
returns public.jobs
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_request public.client_requests;
  v_job_id uuid;
  v_job public.jobs;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  p_attempt_key := coalesce(p_attempt_key, gen_random_uuid());
  select * into v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id
  for update;
  if not found then raise exception 'request_not_found'; end if;
  v_job_id := app_private.request_conversion_answer(v_request, p_attempt_key, 'job');
  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'convert_client_request_to_job_once', jsonb_build_array(p_request_id, p_sent));
  if v_job_id is not null then
    select * into strict v_job from public.jobs job
    where job.organization_id = p_organization_id and job.id = v_job_id;
    return v_job;
  end if;
  -- Reopened since the caller read it.
  if p_job is null then raise exception 'already_converted'; end if;

  return public.convert_client_request_to_job_with_visit_assessment(
    p_organization_id, p_actor_id, p_request_id, p_job, p_selected_user_ids, p_assessed_for_date,
    p_selected_employee_record_ids, p_requirements_snapshot, p_coverage_snapshot, p_coverage_fingerprint,
    p_override_reason, p_team_source_id, p_record_assessment, p_template_version_id, p_template_assessment,
    p_visit_assessment, p_attempt_key);
end;
$$;
revoke all on function public.convert_client_request_to_job_once(
  uuid, uuid, uuid, uuid, jsonb, jsonb, uuid[], date, uuid[], jsonb, jsonb, text, text, uuid, boolean, uuid,
  boolean, jsonb
) from public, anon, authenticated;
grant execute on function public.convert_client_request_to_job_once(
  uuid, uuid, uuid, uuid, jsonb, jsonb, uuid[], date, uuid[], jsonb, jsonb, text, text, uuid, boolean, uuid,
  boolean, jsonb
) to service_role;

-- Converts an open request into a project, once. Without p_project it only answers a repeat.
-- Refusals: as above, with those of convert_client_request_to_project.
create function public.convert_client_request_to_project_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_request_id uuid,
  p_attempt_key uuid,
  p_sent jsonb,
  p_project jsonb default null,
  p_template_version_id uuid default null
)
returns public.projects
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_request public.client_requests;
  v_project_id uuid;
  v_project public.projects;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  p_attempt_key := coalesce(p_attempt_key, gen_random_uuid());
  select * into v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id
  for update;
  if not found then raise exception 'request_not_found'; end if;
  v_project_id := app_private.request_conversion_answer(v_request, p_attempt_key, 'project');
  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'convert_client_request_to_project_once', jsonb_build_array(p_request_id, p_sent));
  if v_project_id is not null then
    select * into strict v_project from public.projects project
    where project.organization_id = p_organization_id and project.id = v_project_id;
    return v_project;
  end if;
  -- Reopened since the caller read it.
  if p_project is null then raise exception 'already_converted'; end if;

  return public.convert_client_request_to_project(
    p_organization_id, p_actor_id, p_request_id, p_project, p_template_version_id, p_attempt_key);
end;
$$;
revoke all on function public.convert_client_request_to_project_once(uuid, uuid, uuid, uuid, jsonb, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.convert_client_request_to_project_once(
  uuid, uuid, uuid, uuid, jsonb, jsonb, uuid) to service_role;

-- As in 20261230100000, except that the attempt claims its key with everything the dialog sent, so a changed
-- repeat is refused with attempt_changed.
create or replace function public.convert_client_request_to_offer(
  p_organization_id uuid,
  p_actor_id uuid,
  p_request_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_title text,
  p_site_id uuid,
  p_contact_id uuid
)
returns public.offers
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_request public.client_requests;
  v_offer public.offers;
  v_offer_id uuid;
  v_parties public.work_billing_parties;
begin
  if p_organization_id is null or p_actor_id is null or p_request_id is null or p_attempt_key is null then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id
  for update;
  if not found then raise exception 'request_not_found'; end if;
  v_offer_id := app_private.request_conversion_answer(v_request, p_attempt_key, 'offer');
  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'convert_client_request_to_offer',
    jsonb_build_array(p_request_id, p_client_id, p_title, p_site_id, p_contact_id));
  if v_offer_id is not null then
    select * into strict v_offer from public.offers offer
    where offer.organization_id = p_organization_id and offer.id = v_offer_id;
    return v_offer;
  end if;

  if v_request.client_id is null then raise exception 'client_required'; end if;
  if v_request.client_id is distinct from p_client_id then raise exception 'request_changed'; end if;
  if btrim(coalesce(p_title, '')) = '' then raise exception 'title_required'; end if;

  -- create_offer answers a key it already created an offer under with that
  -- offer, so a conversion takes only a key no offer was created under; one
  -- created meanwhile under the same key for other work fails the check after.
  if exists (
    select 1 from public.offer_events event
    where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
  ) then
    raise exception 'invalid_input';
  end if;
  v_offer_id := public.create_offer(p_actor_id, p_organization_id, p_attempt_key, p_title,
    v_request.client_id, p_site_id, p_contact_id, 'request', p_request_id);
  select * into v_offer from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = v_offer_id
    and offer.request_id = p_request_id;
  if not found then raise exception 'invalid_input'; end if;

  -- A recipient the office chose on the request carries over, as a
  -- conversion into work carries it.
  v_parties := app_private.current_work_billing_parties(p_organization_id, p_request_id);
  if v_parties.id is not null and v_parties.source not in ('objekt', 'auftraggeber') then
    update public.offers offer
    set recipient_client_id = v_parties.recipient_client_id, recipient_is_default = false
    where offer.organization_id = p_organization_id and offer.id = v_offer_id
    returning * into v_offer;
  end if;

  update public.client_requests request
  set status = 'umgewandelt', converted_offer_id = v_offer_id, converted_by = p_actor_id,
    converted_at = now()
  where request.organization_id = p_organization_id and request.id = p_request_id;

  perform app_private.link_request_documents_to_offer(p_organization_id, p_actor_id, p_request_id, v_offer_id);

  insert into public.client_request_events (
    organization_id, request_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, p_request_id, 'converted',
    jsonb_build_object('target', 'offer', 'offerId', v_offer.id, 'offerNumber', v_offer.offer_number,
      'attemptKey', p_attempt_key),
    p_actor_id
  );
  return v_offer;
end;
$$;
revoke all on function public.convert_client_request_to_offer(uuid, uuid, uuid, uuid, uuid, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.convert_client_request_to_offer(uuid, uuid, uuid, uuid, uuid, text, uuid, uuid)
  to service_role;
