-- Nachtrag decisions invalidate reads without changing the completion fallback or sort key
-- of an Übergabe (werk-flow/werkflow-planning#875). Reuse the office-only signal: both billing
-- steps and Nachtrag decisions change the open billing review, and the signal has no business
-- meaning. Field views hear the callers' existing work_artifacts write instead.
-- Rebuilt from 20271020150000; signature, job-first lock and lead invalidation stay unchanged.
-- Prevention: Tier 2, supabase/tests/order_changes.sql checks both work rows and the signal.
create or replace function app_private.touch_order_change_work(p_organization_id uuid, p_extra_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.jobs job
  join public.order_extras extra on extra.organization_id = job.organization_id and extra.job_id = job.id
  where extra.organization_id = p_organization_id and extra.id = p_extra_id
  for no key update of job;

  -- Keep the project's lead view fresh, including offers not yet accepted.
  perform app_private.touch_work_lead_of_projects(p_organization_id, array(
    select work_order.project_id from public.order_extra_offers link
    join public.orders work_order on work_order.organization_id = link.organization_id and work_order.id = link.order_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and work_order.project_id is not null
    union
    select work_order.project_id from public.order_extra_rate_agreements agreement
    join public.orders work_order
      on work_order.organization_id = agreement.organization_id and work_order.id = agreement.order_id
    where agreement.organization_id = p_organization_id and agreement.order_extra_id = p_extra_id
      and work_order.project_id is not null));

end;
$$;
revoke all on function app_private.touch_order_change_work(uuid, uuid)
  from public, anon, authenticated, service_role;

-- Artifact triggers can take a project lead lock even without a linked offer. Every caller
-- signals only after those triggers, so linked and unlinked decisions take locks in one order.
create or replace function app_private.signal_order_change(p_organization_id uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into public.billing_review_signals (organization_id) values (p_organization_id)
  on conflict (organization_id) do update set updated_at = excluded.updated_at;
$$;
revoke all on function app_private.signal_order_change(uuid)
  from public, anon, authenticated, service_role;

-- Rebuilt from 20271020130000. Plan material before taking the shared signal lock:
-- billing takes material locks before that signal too. No released signature changes.
create or replace function public.decide_order_extra(
  p_organization_id uuid,
  p_actor_id uuid,
  p_extra_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_step text,
  p_reason text,
  p_amount_cents bigint
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_artifact_id uuid;
  v_extra public.order_extras%rowtype;
  v_existing public.order_extra_events%rowtype;
  v_step public.order_extra_event_type;
  v_decision public.order_extra_decision;
  v_price_status public.order_extra_price_status;
  v_amount bigint;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if p_step is null or p_step not in ('priced', 'agreed', 'released', 'disputed', 'declined')
    or (p_step in ('priced', 'agreed') and p_amount_cents is null)
    or (p_step in ('disputed', 'declined') and coalesce(length(v_reason), 0) < 3)
  then raise exception 'invalid_input'; end if;
  v_step := p_step::public.order_extra_event_type;

  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id for share;
  if not app_private.is_work_artifact_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  select extra.work_artifact_id into v_artifact_id from public.order_extras extra
  where extra.id = p_extra_id and extra.organization_id = p_organization_id;
  if not found then raise exception 'order_extra_not_found'; end if;
  perform 1 from public.work_artifacts artifact
  where artifact.id = v_artifact_id and artifact.organization_id = p_organization_id for update;
  select * into v_extra from public.order_extras extra
  where extra.id = p_extra_id and extra.organization_id = p_organization_id for update;

  select * into v_existing from public.order_extra_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key;
  if found then
    if v_existing.order_extra_id <> p_extra_id or v_existing.event_type <> v_step
      or v_existing.actor_id is distinct from p_actor_id then
      raise exception 'order_extra_attempt_conflict';
    end if;
    return jsonb_build_object('version', v_existing.resulting_version, 'replay', true);
  end if;
  if v_extra.version is distinct from p_expected_version then raise exception 'order_extra_changed'; end if;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;
  v_decision := case v_step when 'released' then 'released' when 'declined' then 'declined'
    else v_extra.decision end;
  v_price_status := case v_step when 'priced' then 'priced' when 'agreed' then 'agreed'
    when 'disputed' then 'disputed' else v_extra.price_status end;
  v_amount := case when v_step in ('priced', 'agreed') then p_amount_cents else v_extra.amount_cents end;
  if v_decision = v_extra.decision and v_price_status = v_extra.price_status
    and v_amount is not distinct from v_extra.amount_cents then
    raise exception 'order_extra_unchanged';
  end if;
  update public.order_extras extra set
    decision = v_decision,
    price_status = v_price_status,
    amount_cents = v_amount,
    version = extra.version + 1,
    updated_at = now()
  where extra.id = p_extra_id
  returning * into v_extra;
  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, attempt_key, resulting_version
  ) values (
    p_organization_id, p_extra_id, v_step, v_extra.evidence_revision_id,
    case when v_step in ('disputed', 'declined', 'released') then v_reason end,
    v_extra.lead_state, v_extra.decision, v_extra.price_status, v_extra.amount_cents,
    p_actor_id, p_attempt_key, v_extra.version
  );
  if v_step = 'released' then
    perform app_private.plan_order_change_material(p_organization_id, p_actor_id, p_extra_id);
  end if;
  perform app_private.touch_order_change_work(p_organization_id, p_extra_id);
  update public.work_artifacts artifact set updated_at = now()
  where artifact.id = v_artifact_id and artifact.organization_id = p_organization_id;
  perform app_private.signal_order_change(p_organization_id);
  return jsonb_build_object('version', v_extra.version, 'replay', false);
end;
$$;
revoke all on function public.decide_order_extra(uuid, uuid, uuid, integer, uuid, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.decide_order_extra(uuid, uuid, uuid, integer, uuid, text, text, bigint)
  to service_role;

create or replace function app_private.record_order_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_link public.order_extra_offers;
  v_extra public.order_extras;
  v_offer_number text;
begin
  select * into v_link from public.order_extra_offers link
  where link.organization_id = new.organization_id and link.offer_id = new.offer_id;
  if not found then return null; end if;
  select * into strict v_extra from public.order_extras extra
  where extra.organization_id = new.organization_id and extra.id = v_link.order_extra_id;
  -- accept_offer holds the offer; then the Nachweis before its Nachtrag.
  perform 1 from public.work_artifacts artifact
  where artifact.organization_id = new.organization_id and artifact.id = v_extra.work_artifact_id for update;
  select * into v_extra from public.order_extras extra
  where extra.organization_id = new.organization_id and extra.id = v_link.order_extra_id for update;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;
  if v_extra.decision = 'declined' then raise exception 'order_extra_declined'; end if;
  if v_extra.evidence_revision_id <> v_link.evidence_revision_id then raise exception 'order_extra_changed'; end if;
  if new.net_cents not between 0 and 100000000 then raise exception 'order_extra_amount_invalid'; end if;
  insert into public.order_change_lines (
    organization_id, acceptance_id, position, section_number, section_title, number, kind, name, description,
    quantity, unit, unit_label, unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents,
    item_id, option, replaces, price_adjustment, tax_split
  )
  select new.organization_id, new.id,
    row_number() over (order by section.ordinality, line.ordinality),
    section.value ->> 'number', section.value ->> 'title', line.value ->> 'number', line.value ->> 'kind',
    line.value ->> 'name', coalesce(line.value ->> 'description', ''), (line.value ->> 'quantity')::numeric,
    line.value ->> 'unit', line.value ->> 'unitLabel', (line.value ->> 'unitPriceCents')::bigint,
    (line.value ->> 'priceQuantity')::integer, (line.value ->> 'taxRateBasisPoints')::integer,
    (line.value ->> 'amountCents')::bigint, (line.value ->> 'itemId')::uuid, line.value ->> 'option',
    line.value ->> 'replaces', line.value -> 'adjustment', line.value -> 'taxSplit'
  from jsonb_array_elements(new.scope) with ordinality section(value, ordinality)
  cross join lateral jsonb_array_elements(section.value -> 'positions') with ordinality line(value, ordinality);
  update public.order_extras extra set
    price_status = 'agreed',
    amount_cents = new.net_cents,
    version = extra.version + 1,
    updated_at = now()
  where extra.organization_id = new.organization_id and extra.id = v_extra.id
  returning * into v_extra;
  select offer.offer_number into v_offer_number from public.offers offer
  where offer.organization_id = new.organization_id and offer.id = new.offer_id;
  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, resulting_version
  ) values (
    new.organization_id, v_extra.id, 'agreed', v_extra.evidence_revision_id,
    'Nachtragsangebot ' || v_offer_number || ' angenommen', v_extra.lead_state, v_extra.decision,
    v_extra.price_status, v_extra.amount_cents, new.recorded_by, v_extra.version
  );
  if v_extra.decision = 'released' then
    perform app_private.plan_order_change_material(new.organization_id, new.recorded_by, v_extra.id);
  end if;
  perform app_private.touch_order_change_work(new.organization_id, v_extra.id);
  update public.work_artifacts artifact set updated_at = now()
  where artifact.organization_id = new.organization_id and artifact.id = v_extra.work_artifact_id;
  perform app_private.signal_order_change(new.organization_id);
  return null;
end;
$$;
revoke all on function app_private.record_order_change() from public, anon, authenticated;

-- Moving invalidation after planning must retain the old job-before-project lock order.
-- Rebuilt from 20271020130000; only the early job lock is new.
create or replace function app_private.plan_order_change_material(
  p_organization_id uuid,
  p_actor_id uuid,
  p_extra_id uuid
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_extra public.order_extras;
  v_line record;
begin
  select * into strict v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id;
  perform 1 from public.jobs job
  where job.organization_id = p_organization_id and job.id = v_extra.job_id
  for no key update;
  for v_line in
    select line.id, line.item_id, line.quantity
    from public.order_extra_offers link
    join public.offer_acceptances acceptance
      on acceptance.organization_id = p_organization_id and acceptance.offer_id = link.offer_id
    join public.order_change_lines line
      on line.organization_id = p_organization_id and line.acceptance_id = acceptance.id
    join public.inventory_items item on item.organization_id = p_organization_id and item.id = line.item_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and link.evidence_revision_id = v_extra.evidence_revision_id
      and line.unit = item.unit and line.quantity > 0
    order by acceptance.created_at, line.position
  loop
    perform public.plan_job_material(p_organization_id, p_actor_id, v_extra.job_id, v_extra.project_id,
      v_line.item_id, v_line.quantity, null, null, 'order_change_line', v_line.id);
  end loop;
end;
$$;
revoke all on function app_private.plan_order_change_material(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- Rebuilt from 20271020150000; signal after the artifact's lead-refresh triggers here too.
create or replace function public.agree_order_extra_time_and_material(
  p_organization_id uuid,
  p_actor_id uuid,
  p_extra_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_pricing jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_artifact_id uuid;
  v_extra public.order_extras;
  v_existing public.order_extra_events;
  v_order public.orders;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
begin
  if p_organization_id is null or p_actor_id is null or p_extra_id is null or p_expected_version is null
    or p_attempt_key is null
  then
    raise exception 'invalid_input';
  end if;
  -- Hold the membership through the lock waits and the write, as decide_order_extra does.
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id for share;
  if not app_private.is_work_artifact_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  select extra.work_artifact_id into v_artifact_id from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id;
  if not found then raise exception 'order_extra_not_found'; end if;
  -- The Nachweis before its Nachtrag, as every step on it.
  perform 1 from public.work_artifacts artifact
  where artifact.organization_id = p_organization_id and artifact.id = v_artifact_id for update;
  select * into v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id for update;

  select * into v_existing from public.order_extra_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key;
  if found then
    if v_existing.order_extra_id <> p_extra_id or v_existing.event_type <> 'agreed'
      or v_existing.amount_cents is not null or v_existing.actor_id is distinct from p_actor_id then
      raise exception 'order_extra_attempt_conflict';
    end if;
    return jsonb_build_object('version', v_existing.resulting_version, 'replay', true);
  end if;
  if v_extra.version <> p_expected_version then raise exception 'order_extra_changed'; end if;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;
  if v_extra.decision = 'declined' then raise exception 'order_extra_declined'; end if;
  if exists (
    select 1 from public.order_extra_offers link
    join public.offers offer on offer.organization_id = p_organization_id and offer.id = link.offer_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and link.evidence_revision_id = v_extra.evidence_revision_id and offer.status in ('entwurf', 'gesendet')
  ) then
    raise exception 'extra_offer_open';
  end if;
  if exists (
    select 1 from public.order_extra_offers link
    join public.offers offer on offer.organization_id = p_organization_id and offer.id = link.offer_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and link.evidence_revision_id = v_extra.evidence_revision_id and offer.status = 'angenommen'
  ) then
    raise exception 'extra_offer_accepted';
  end if;
  if v_extra.price_status = 'agreed' and v_extra.amount_cents is null then
    raise exception 'order_extra_unchanged';
  end if;

  if not exists (
    select 1 from public.order_extra_rate_agreements agreement
    where agreement.organization_id = p_organization_id and agreement.order_extra_id = p_extra_id
      and agreement.evidence_revision_id = v_extra.evidence_revision_id
  ) then
    v_order := app_private.order_extra_order(p_organization_id, p_extra_id);
    if v_order.id is null then raise exception 'order_not_found'; end if;
    perform app_private.check_charging_pricing(p_pricing, app_private.work_charging_inputs(p_organization_id,
      app_private.order_client(p_organization_id, v_order.id), v_today));
    insert into public.order_extra_rate_agreements (
      organization_id, order_extra_id, evidence_revision_id, order_id, price_day, pricing, created_by
    ) values (
      p_organization_id, p_extra_id, v_extra.evidence_revision_id, v_order.id, v_today, p_pricing, p_actor_id
    );
  end if;

  update public.order_extras extra set
    price_status = 'agreed',
    amount_cents = null,
    version = extra.version + 1,
    updated_at = now()
  where extra.organization_id = p_organization_id and extra.id = p_extra_id
  returning * into v_extra;
  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, attempt_key, resulting_version
  ) values (
    p_organization_id, p_extra_id, 'agreed', v_extra.evidence_revision_id, 'Nach Aufwand vereinbart',
    v_extra.lead_state, v_extra.decision, v_extra.price_status, null, p_actor_id, p_attempt_key, v_extra.version
  );
  perform app_private.touch_order_change_work(p_organization_id, p_extra_id);
  update public.work_artifacts artifact set updated_at = now()
  where artifact.organization_id = p_organization_id and artifact.id = v_artifact_id;
  perform app_private.signal_order_change(p_organization_id);
  return jsonb_build_object('version', v_extra.version, 'replay', false);
end;
$$;
revoke all on function public.agree_order_extra_time_and_material(uuid, uuid, uuid, integer, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.agree_order_extra_time_and_material(uuid, uuid, uuid, integer, uuid, jsonb)
  to service_role;
