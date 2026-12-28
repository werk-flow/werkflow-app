-- The office takes back what it asked the customer of a sent case for (werk-flow/werkflow-planning#1279).
--
-- 1. photo_case_rounds.withdrawn_at tells a request the office took back from one that a newer request replaced.
-- 2. photo_link_state and send_photo_case_round: a link that led to a request when it was taken back leads to no later
--    one. The office may have taken it back because the link went to the wrong person.
-- 3. withdraw_photo_case_round for the office. It locks the case first, as every function of a further request does, so
--    an answer that came first stays and one that comes later is refused.
--
-- Expand-only: a nullable column and a new function. The replaced functions do the same as before for a case without a
-- withdrawn request.
--
-- Prevention: Tier 1 (the grants), Tier 2 supabase/tests/photo_case_rounds.sql and
-- supabase/tests/photo_case_round_concurrency.sql.

-- When the links of a request ended because the office took back what they led to: on the request itself, and on every
-- unanswered one it had replaced.
alter table public.photo_case_rounds add column withdrawn_at timestamptz;

-- As in 20271222120054_ask_a_customer_for_what_is_missing.sql. A link of a request that was replaced follows to the
-- newest one, but never past a request that was taken back.
create or replace function app_private.photo_link_state(
  p_case public.photo_cases, p_link_hash text, out state text, out round_id uuid
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_round public.photo_case_rounds;
begin
  select token.round_id into round_id from public.photo_case_tokens token
  where token.organization_id = p_case.organization_id and token.case_id = p_case.id
    and token.token_hash = p_link_hash and token.kind = 'link';
  if round_id is null then
    state := case when p_case.received_at is null then 'ready' else 'received' end;
    return;
  end if;
  select round.* into strict v_round from public.photo_case_rounds round
  where round.organization_id = p_case.organization_id and round.case_id = p_case.id and round.id = round_id;
  if v_round.answered_at is null and v_round.withdrawn_at is null then
    select round.* into strict v_round from public.photo_case_rounds round
    where round.organization_id = p_case.organization_id and round.case_id = p_case.id
    order by round.asked_at desc, round.id desc
    limit 1;
  end if;
  round_id := v_round.id;
  state := case
    when v_round.answered_at is not null then 'received'
    when v_round.withdrawn_at is not null then 'withdrawn'
    else 'asked'
  end;
end;
$$;

-- As in 20271222120054_ask_a_customer_for_what_is_missing.sql. A withdrawn link also answers no later request.
-- Refusals: photo_link_invalid, photo_case_received, photo_case_withdrawn, photo_missing.
create or replace function public.send_photo_case_round(
  p_organization_id uuid, p_link_hash text, p_round_id uuid, p_answer text, p_photo_ids uuid[]
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_photo_case_by_link(p_link_hash);
  v_own public.photo_case_rounds;
  v_round public.photo_case_rounds;
  v_request public.client_requests;
  v_entry public.work_request_entries;
  v_sent integer;
begin
  if v_case.organization_id is distinct from p_organization_id then raise exception 'photo_link_invalid'; end if;
  select round.* into v_own from public.photo_case_rounds round
  join public.photo_case_tokens token on token.round_id = round.id and token.organization_id = round.organization_id
  where round.organization_id = p_organization_id and round.case_id = v_case.id
    and token.token_hash = p_link_hash and token.kind = 'link';
  if not found then raise exception 'photo_case_received'; end if;
  select round.* into v_round from public.photo_case_rounds round
  where round.organization_id = p_organization_id and round.case_id = v_case.id and round.id = p_round_id;
  if not found then raise exception 'photo_link_invalid'; end if;
  if v_round.id is distinct from v_own.id then
    if v_own.answered_at is not null then raise exception 'photo_case_received'; end if;
    if v_round.asked_at < v_own.asked_at then raise exception 'photo_link_invalid'; end if;
  end if;
  if v_round.answered_at is not null then return true; end if;
  if (app_private.photo_link_state(v_case, p_link_hash)).state = 'withdrawn' then
    raise exception 'photo_case_withdrawn';
  end if;

  select request.* into strict v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_case.request_id
  for update;
  if (select count(*) from public.photo_case_files file
      where file.organization_id = p_organization_id and file.case_id = v_case.id and file.document_id is null
        and file.id = any (p_photo_ids)) is distinct from cardinality(p_photo_ids)::bigint
    or (p_answer is null and cardinality(p_photo_ids) = 0)
  then raise exception 'photo_missing'; end if;

  select count(*) into v_sent from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = v_case.id
    and file.topic = 'nachgereicht' and file.document_id is not null;
  update public.photo_case_files file set
    round_id = p_round_id,
    title = 'Nachgereicht ' || (v_sent + unsent.position)::text
  from (
    select waiting.id, row_number() over (order by waiting.created_at, waiting.id) as position
    from public.photo_case_files waiting
    where waiting.organization_id = p_organization_id and waiting.case_id = v_case.id and waiting.document_id is null
      and waiting.id = any (p_photo_ids)
  ) unsent
  where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = unsent.id;
  update public.photo_case_rounds round set answered_at = now(), answer = p_answer
  where round.organization_id = p_organization_id and round.id = p_round_id;
  -- A retry through an older link must not put a discarded photo back in a later request.
  with discarded as (
    delete from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = v_case.id
      and file.document_id is null and file.round_id is null
      and not exists (
        select 1 from public.photo_case_rounds round
        where round.organization_id = p_organization_id and round.case_id = v_case.id
          and round.ended_at is null and round.answered_at is null
      )
    returning file.case_id, file.organization_id, file.id
  )
  insert into app_private.photo_case_removals (case_id, organization_id, file_id)
  select discarded.case_id, discarded.organization_id, discarded.id from discarded;
  perform app_private.file_photo_case_photos(v_case, 'nachgereicht', v_request.id, v_request.request_number);

  select entry.* into v_entry from public.work_request_entries entry
  where entry.organization_id = p_organization_id and entry.request_id = v_request.id;
  with added as (
    insert into public.document_links (
      organization_id, document_id, job_id, project_id, service_case_id, offer_id, created_by
    )
    select p_organization_id, document.id, coalesce(v_request.converted_job_id, v_entry.job_id),
      coalesce(v_request.converted_project_id, v_entry.project_id), v_entry.service_case_id,
      v_request.converted_offer_id, document.uploaded_by
    from public.photo_case_files file
    join public.documents document
      on document.id = file.document_id and document.organization_id = file.organization_id
    where file.organization_id = p_organization_id and file.round_id = p_round_id
      and num_nonnulls(v_request.converted_job_id, v_request.converted_project_id, v_request.converted_offer_id,
        v_entry.id) > 0
    returning document_id, job_id, project_id, service_case_id, offer_id
  )
  insert into public.document_audit_events (organization_id, document_id, event_type, event_payload)
  select p_organization_id, added.document_id, 'linked', jsonb_strip_nulls(jsonb_build_object(
    'jobId', added.job_id, 'projectId', added.project_id, 'serviceCaseId', added.service_case_id,
    'offerId', added.offer_id, 'requestId', v_request.id, 'via', 'photo_case'
  ))
  from added;

  if p_answer is not null then
    update public.client_requests request set details = concat_ws(E'\n\n', nullif(request.details, ''),
      'Nachgereicht am ' || to_char(now() at time zone 'Europe/Berlin', 'DD.MM.YYYY') || E':\n' || p_answer)
    where request.organization_id = p_organization_id and request.id = v_request.id;
  end if;
  insert into public.client_request_events (organization_id, request_id, event_type, event_payload)
  values (p_organization_id, v_request.id, 'sent_by_customer',
    jsonb_build_object('photoCaseId', v_case.id, 'roundId', p_round_id));
  return false;
end;
$$;

-- Takes an open request back. Photos the customer uploaded for it and never sent go; its links say that nothing is
-- missing, also after the office asks for something else. A repeat changes nothing.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_received, photo_case_changed.
create function public.withdraw_photo_case_round(
  p_actor_id uuid, p_organization_id uuid, p_case_id uuid, p_round_id uuid
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_round public.photo_case_rounds;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  perform 1 from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  select round.* into v_round from public.photo_case_rounds round
  where round.organization_id = p_organization_id and round.case_id = p_case_id and round.id = p_round_id;
  if not found then raise exception 'photo_case_changed'; end if;
  if v_round.answered_at is not null then raise exception 'photo_case_received'; end if;
  if v_round.withdrawn_at is not null then return; end if;
  if v_round.ended_at is not null then raise exception 'photo_case_changed'; end if;
  update public.photo_case_rounds round set ended_at = coalesce(round.ended_at, now()), withdrawn_at = now()
  where round.organization_id = p_organization_id and round.case_id = p_case_id
    and round.answered_at is null and round.withdrawn_at is null;
  delete from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = p_case_id and file.document_id is null;
  perform app_private.note_photo_case_files(p_organization_id, p_case_id);
end;
$$;
revoke all on function public.withdraw_photo_case_round(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.withdraw_photo_case_round(uuid, uuid, uuid, uuid) to service_role;
