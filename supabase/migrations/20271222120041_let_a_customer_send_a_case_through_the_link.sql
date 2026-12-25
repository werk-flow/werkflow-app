-- The customer's side of „Fotos vor der Fahrt“: the page behind the link opens the case, redeems a code that was
-- read out and sends what the customer entered, which becomes an Anfrage (werk-flow/werkflow-planning#1277).
--
-- 1. photo_cases gets topic and answers: what the customer chose. Their own words live on the Anfrage only.
-- 2. open_photo_case, redeem_photo_case_code and send_photo_case, each in one transaction. The caller has no
--    account: the hash of the link or the code is the only authority, and organization and case come from its row.
--    A link that is unknown, expired or of an organization without the release has one refusal: photo_link_invalid.
--
-- Expand-only: two nullable columns with NOT VALID checks, one privilege and new functions; add_photo_case_tokens
-- keeps its signature and does the same for every call the previous build makes.
--
-- Prevention: Tier 1 (the checks and the grants), Tier 2 supabase/tests/photo_cases.sql.

alter table public.photo_cases
  add column topic text,
  add column answers jsonb;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_cases, and the one that creates a case writes neither column
alter table public.photo_cases
  add constraint photo_cases_topic_known check (topic in ('heizung', 'wasser', 'bad', 'anderes')) not valid,
  add constraint photo_cases_answers_bounded
    check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 2000) not valid;

-- A code works once: redeeming it deletes its row.
grant delete on public.photo_case_tokens to service_role;

-- As before, and without a code when the caller names none: a redeemed code yields a link alone.
create or replace function app_private.add_photo_case_tokens(
  p_organization_id uuid, p_case_id uuid, p_link_hash text, p_code_hash text
)
returns void language sql security invoker set search_path = '' as $$
  insert into public.photo_case_tokens (organization_id, case_id, kind, token_hash, expires_at)
  select p_organization_id, p_case_id, token.kind, token.token_hash, now() + token.holds_for
  from (values
    ('link', p_link_hash, interval '14 days'),
    ('code', p_code_hash, interval '24 hours')
  ) as token (kind, token_hash, holds_for)
  where token.kind = 'link' or token.token_hash is not null;
$$;

-- The case a valid link opens, held until commit. Refusal: photo_link_invalid.
create function app_private.lock_photo_case_by_link(p_link_hash text)
returns public.photo_cases language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases;
begin
  select photo_case.* into v_case
  from public.photo_case_tokens token
  join public.automation_releases release on release.organization_id = token.organization_id
  join public.photo_cases photo_case
    on photo_case.id = token.case_id and photo_case.organization_id = token.organization_id
  where token.token_hash = p_link_hash and token.kind = 'link' and token.expires_at > now()
  for update of photo_case;
  if not found then raise exception 'photo_link_invalid'; end if;
  return v_case;
end;
$$;
revoke all on function app_private.lock_photo_case_by_link(text) from public, anon, authenticated;
grant execute on function app_private.lock_photo_case_by_link(text) to service_role;

-- Notes when the customer first opened the page, and tells whether the case was already sent.
-- Refusal: photo_link_invalid.
create function public.open_photo_case(p_link_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases;
begin
  v_case := app_private.lock_photo_case_by_link(p_link_hash);
  if v_case.link_opened_at is null and v_case.received_at is null then
    update public.photo_cases photo_case set link_opened_at = now()
    where photo_case.organization_id = v_case.organization_id and photo_case.id = v_case.id;
  end if;
  return v_case.received_at is not null;
end;
$$;
revoke all on function public.open_photo_case(text) from public, anon, authenticated;
grant execute on function public.open_photo_case(text) to service_role;

-- Uses a code up and stores the link it yields. The server derives that link from the code and the attempt, so a
-- repeat after a lost answer names the same link and finds it here; another attempt with the used code does not.
-- Refusal: photo_link_invalid, after which the code still holds.
create function public.redeem_photo_case_code(p_code_hash text, p_link_hash text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_code public.photo_case_tokens;
begin
  select token.* into v_code from public.photo_case_tokens token
  where token.token_hash = p_code_hash and token.kind = 'code' and token.expires_at > now();
  if found then
    -- The case first, as every other function locks it: a deletion or a second press waits here.
    perform 1 from public.photo_cases photo_case
    where photo_case.organization_id = v_code.organization_id and photo_case.id = v_code.case_id
    for update;
    delete from public.photo_case_tokens token
    where token.organization_id = v_code.organization_id and token.id = v_code.id;
    if found then
      perform app_private.add_photo_case_tokens(v_code.organization_id, v_code.case_id, p_link_hash, null);
    end if;
  end if;
  perform app_private.lock_photo_case_by_link(p_link_hash);
end;
$$;
revoke all on function public.redeem_photo_case_code(text, text) from public, anon, authenticated;
grant execute on function public.redeem_photo_case_code(text, text) to service_role;

-- Closes the case and makes it an open Anfrage with its history entry. The Anfrage has no actor: the customer has
-- no account. Without a number of their own it takes the one the office entered. A case that was already sent stays
-- as it is, so a second press makes no second Anfrage; the answer true tells the customer that nothing was changed.
-- Refusal: photo_link_invalid.
create function public.send_photo_case(
  p_link_hash text,
  p_topic text,
  p_answers jsonb,
  p_summary text,
  p_details text,
  p_phone text,
  p_address text
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases;
  v_request_id uuid;
  v_constraint text;
begin
  v_case := app_private.lock_photo_case_by_link(p_link_hash);
  if v_case.received_at is not null then return true; end if;

  -- The office may take the same number at this moment; the next one is free then.
  for v_attempt in 1..5 loop
    begin
      insert into public.client_requests (
        organization_id, request_number, caller_name, caller_phone, caller_address, summary, details, source
      ) values (
        v_case.organization_id, public.generate_request_number(v_case.organization_id), v_case.customer_name,
        coalesce(p_phone, v_case.customer_phone), p_address, p_summary, p_details, 'sonstiges'
      )
      returning id into v_request_id;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'client_requests_org_number_unique' or v_attempt = 5 then raise; end if;
    end;
  end loop;
  insert into public.client_request_events (organization_id, request_id, event_type, event_payload)
  values (v_case.organization_id, v_request_id, 'sent_by_customer', jsonb_build_object('photoCaseId', v_case.id));

  update public.photo_cases photo_case set
    link_opened_at = coalesce(photo_case.link_opened_at, now()),
    received_at = now(),
    request_id = v_request_id,
    topic = p_topic,
    answers = p_answers
  where photo_case.organization_id = v_case.organization_id and photo_case.id = v_case.id;
  return false;
end;
$$;
revoke all on function public.send_photo_case(text, text, jsonb, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.send_photo_case(text, text, jsonb, text, text, text, text) to service_role;
