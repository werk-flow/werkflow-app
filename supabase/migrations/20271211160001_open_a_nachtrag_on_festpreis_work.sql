-- On work whose charging basis is a Festpreis Abrechnungsgrundlage, a
-- submitted Regie- oder Änderungsnachweis opens a Nachtrag, as on work with
-- an order; on work „nach Aufwand“ an extra stays more recorded time and
-- material (werk-flow/werkflow-planning#750, E2a).
--
-- The Festpreis version stands in for the order baseline: a Nachtragsangebot
-- names it as the baseline it changes, and the Festpreis itself never
-- changes. An accepted, released and agreed change is billed beside the
-- Festpreis parts, at its own lines' prices, by the work that recorded the
-- basis, also after a later version of it.
--
-- 1. order_extra_offers: order_id may be null; charging_basis_id names the
--    Festpreis version instead, exactly one of both.
-- 2. work_extra_basis: the Festpreis version that stands in for an order
--    baseline of a job or project: its own newest version, when that is a
--    Festpreis and no order of the work or of a job's project applies.
-- 3. record_order_extra_from_review, rebuilt from 20271003120000: a Nachtrag
--    opens on work with an order or with such a Festpreis.
-- 4. create_extra_offer, rebuilt from 20271020150000: without an order it
--    names the work's Festpreis version, both read in one statement; neither
--    refuses with order_not_found as before. Work without a customer refuses with client_required.
-- 5. billing_order_changes, rebuilt from 20271105100001: also each billable
--    change whose Nachtragsangebot names a version of the work's own basis;
--    a job's moves to its project's review once the project holds an order,
--    which supersedes the job's basis.
--    get_billing_review and save_billing_step read changes only through it,
--    so the review lists such a change and a step bills its lines, with the
--    locks and checks of 20271204130000 unchanged.
-- 6. get_work_scope, rebuilt from 20271020150000: also each released change
--    of such a Nachtragsangebot, scope only, for the work that recorded the
--    basis. A change whose Nachweis was withdrawn leaves the field's scope,
--    on an order too, as it leaves billing. get_offer_extra, rebuilt from 20271020130000: a new key
--    baseline says 'order' or 'festpreis'; on a Festpreis orderOfferNumber
--    is an empty string, so the released reader still parses the answer.
-- 7. touch_order_change_work, rebuilt from 20271204150000: a project's
--    Festpreis Nachtragsangebot refreshes its lead view as an order's does.
--    It still touches no job's or project's updated_at.
--
-- An agreement „nach Aufwand“ stays bound to an order: on Festpreis work
-- agree_order_extra_time_and_material refuses with order_not_found as before.
--
-- Expand-only: a nullable column with its key and a check that every
-- existing row and the released build's writes pass, a dropped NOT NULL,
-- one new function, six rebuilt functions with their signatures, whose answers
-- keep their keys and types and only gain one. After a rollback, the released
-- build shows a Festpreis Nachtragsangebot's page with an empty order number
-- and no Nachträge section on a project without an order; nothing is stored
-- or billed wrong.
--
-- Prevention: Tier 1 (the check and key, no client grant), Tier 2
-- supabase/tests/order_extras_festpreis.sql.

-- 1. The Festpreis version a Nachtragsangebot changes.
alter table public.order_extra_offers alter column order_id drop not null;
alter table public.order_extra_offers add column charging_basis_id uuid;
comment on column public.order_extra_offers.charging_basis_id is
  'The Festpreis version of the work''s Abrechnungsgrundlage the change adds to, on work without an order.';
-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: that release never writes the new column, which every existing row leaves null
alter table public.order_extra_offers add constraint order_extra_offers_charging_basis_fk
  foreign key (charging_basis_id, organization_id)
  references public.work_charging_bases (id, organization_id) on delete cascade not valid;
-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: that release names an order on every link it writes, which the check admits
alter table public.order_extra_offers add constraint order_extra_offers_one_baseline
  check (num_nonnulls(order_id, charging_basis_id) = 1) not valid;
create index order_extra_offers_charging_basis_idx on public.order_extra_offers (charging_basis_id, organization_id)
  where charging_basis_id is not null;

-- create_extra_offer runs as the service role and asks work_extra_basis, which asks this.
grant execute on function app_private.work_has_order(uuid, uuid, uuid) to service_role;

-- 2. The id of the Festpreis version that stands in for an order baseline of
-- the job p_job_id or the project p_project_id: its own newest version of the
-- Abrechnungsgrundlage, when that is a Festpreis and no order of the work, or
-- of a job's project, applies. Null otherwise. A job bills by its own basis,
-- never its project's.
create function app_private.work_extra_basis(p_organization_id uuid, p_job_id uuid, p_project_id uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select newest.id from (
    select basis.id, basis.kind from public.work_charging_bases basis
    where basis.organization_id = p_organization_id and basis.work_id = coalesce(p_job_id, p_project_id)
    order by basis.version desc
    limit 1
  ) newest
  where newest.kind = 'festpreis' and not app_private.work_has_order(p_organization_id, p_job_id, p_project_id);
$$;
revoke all on function app_private.work_extra_basis(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.work_extra_basis(uuid, uuid, uuid) to service_role;

-- 3. As in 20271003120000; a Nachtrag opens on work with an order or with a Festpreis.
create or replace function app_private.record_order_extra_from_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_artifact public.work_artifacts%rowtype;
  v_extra public.order_extras%rowtype;
  v_event public.order_extra_event_type;
begin
  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = new.artifact_id and artifact.organization_id = new.organization_id;
  if v_artifact.kind is distinct from 'change_work' then return null; end if;
  -- The caller holds the Nachweis's row lock; the Nachtrag is locked after it, as decide_order_extra does.
  select * into v_extra from public.order_extras extra
  where extra.work_artifact_id = new.artifact_id and extra.organization_id = new.organization_id
  for update;

  if new.action_type = 'review_requested' then
    -- The order or the Festpreis decides whether a Nachtrag opens; one that exists follows its
    -- Nachweis wherever the work moved.
    if v_extra.id is null
      and not app_private.work_has_order(new.organization_id, v_artifact.job_id, v_artifact.project_id)
      and app_private.work_extra_basis(new.organization_id, v_artifact.job_id, v_artifact.project_id) is null
    then
      return null;
    end if;
    insert into public.order_extras as extra (
      organization_id, work_artifact_id, job_id, project_id, evidence_revision_id
    ) values (
      new.organization_id, new.artifact_id, v_artifact.job_id, v_artifact.project_id, new.revision_id
    )
    -- A new revision is a new scope: its decision and price open again.
    on conflict (work_artifact_id, organization_id) do update set
      evidence_revision_id = excluded.evidence_revision_id,
      lead_state = 'reported',
      decision = case when extra.evidence_revision_id = excluded.evidence_revision_id
        then extra.decision else 'open' end,
      price_status = case when extra.evidence_revision_id = excluded.evidence_revision_id
        then extra.price_status else 'unpriced' end,
      amount_cents = case when extra.evidence_revision_id = excluded.evidence_revision_id
        then extra.amount_cents end,
      version = extra.version + 1,
      updated_at = now()
    returning * into v_extra;
    v_event := 'reported';
  else
    if v_extra.id is null then return null; end if;
    v_event := case new.action_type when 'internal_approved' then 'confirmed'
      when 'review_withdrawn' then 'withdrawn' when 'voided' then 'withdrawn' else 'returned' end;
    -- A review step decides the revision the Nachtrag reports; withdrawing or voiding ends it whatever it reports.
    update public.order_extras extra set
      lead_state = v_event::text::public.order_extra_lead_state,
      version = extra.version + 1,
      updated_at = now()
    where extra.work_artifact_id = new.artifact_id and extra.organization_id = new.organization_id
      and (v_event = 'withdrawn' or extra.evidence_revision_id = new.revision_id)
    returning * into v_extra;
    if not found then return null; end if;
  end if;

  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, resulting_version
  ) values (
    new.organization_id, v_extra.id, v_event, new.revision_id, new.reason, v_extra.lead_state,
    v_extra.decision, v_extra.price_status, v_extra.amount_cents, new.created_by, v_extra.version
  );
  return null;
end;
$$;
revoke all on function app_private.record_order_extra_from_review() from public, anon, authenticated;

-- 4. As in 20271020150000; without an order the Nachtragsangebot names the work's Festpreis version.
create or replace function public.create_extra_offer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_extra_id uuid,
  p_expected_version integer,
  p_attempt_key uuid
)
returns uuid
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_extra public.order_extras;
  v_offer_id uuid;
  v_order_id uuid;
  v_basis_id uuid;
  v_title text;
  v_client_id uuid;
  v_site_id uuid;
  v_contact_id uuid;
begin
  if p_actor_id is null or p_organization_id is null or p_extra_id is null or p_expected_version is null
    or p_attempt_key is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id;
  if not found then raise exception 'order_extra_not_found'; end if;
  -- The Nachweis before its Nachtrag, as every step on it.
  perform 1 from public.work_artifacts artifact
  where artifact.organization_id = p_organization_id and artifact.id = v_extra.work_artifact_id for update;
  select * into v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id for update;

  -- The offer-number lock create_offer takes, taken first: a create_offer under the same key
  -- has committed or waits, so the key's owner is known before create_offer could replay it.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':offer-number', 0));
  -- Under the locks an earlier call under this key has committed its offer.
  select link.offer_id into v_offer_id from public.offer_events event
  join public.order_extra_offers link
    on link.organization_id = p_organization_id and link.offer_id = event.offer_id
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
    and event.event_type = 'created' and event.actor_id = p_actor_id and link.order_extra_id = p_extra_id;
  if found then return v_offer_id; end if;
  -- Any other offer's key is not this Nachtragsangebot's: create_offer would answer that offer.
  if exists (
    select 1 from public.offer_events event
    where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
  ) then
    raise exception 'invalid_input';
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

  -- The order, else the Festpreis, from one snapshot: a move between two lookups refuses nothing.
  select resolved.order_id, case when resolved.order_id is null
      then app_private.work_extra_basis(p_organization_id, v_extra.job_id, v_extra.project_id) end
  into v_order_id, v_basis_id
  from (select (app_private.order_extra_order(p_organization_id, p_extra_id)).id as order_id) resolved;
  if v_order_id is null and v_basis_id is null then raise exception 'order_not_found'; end if;

  if v_extra.job_id is not null then
    select job.client_id, job.site_id, job.contact_id into v_client_id, v_site_id, v_contact_id
    from public.jobs job where job.organization_id = p_organization_id and job.id = v_extra.job_id;
  else
    select project.client_id, project.site_id, project.contact_id into v_client_id, v_site_id, v_contact_id
    from public.projects project where project.organization_id = p_organization_id and project.id = v_extra.project_id;
  end if;
  -- Work on a Festpreis may have no customer yet; an offer needs one.
  if v_client_id is null then raise exception 'client_required'; end if;
  select 'Nachtrag: ' || left(btrim(revision.title), 190) into v_title from public.work_artifact_revisions revision
  where revision.organization_id = p_organization_id and revision.id = v_extra.evidence_revision_id;

  v_offer_id := public.create_offer(p_actor_id, p_organization_id, p_attempt_key, v_title, v_client_id,
    v_site_id, v_contact_id, case when v_extra.job_id is not null then 'job' else 'project' end,
    coalesce(v_extra.job_id, v_extra.project_id));
  insert into public.order_extra_offers (
    offer_id, organization_id, order_extra_id, evidence_revision_id, order_id, charging_basis_id
  ) values (v_offer_id, p_organization_id, p_extra_id, v_extra.evidence_revision_id, v_order_id, v_basis_id);
  -- The work's Nachträge hear of it through their Nachweis.
  update public.work_artifacts artifact set updated_at = now()
  where artifact.organization_id = p_organization_id and artifact.id = v_extra.work_artifact_id;
  return v_offer_id;
end;
$$;

-- 5. As in 20271105100001: the changes of the job or project p_work_id (p_kind 'job' or 'project')
-- that are billable now, each accepted Nachtragsangebot of one of its orders or of a version of its
-- own Abrechnungsgrundlage, or for an ordered project of one of its jobs', whose Nachtrag stands
-- released and agreed for the revision it priced, and is not withdrawn.
create or replace function app_private.billing_order_changes(p_organization_id uuid, p_kind text, p_work_id uuid)
returns table (acceptance_id uuid, offer_number text, title text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select change.id, change_offer.offer_number, revision.title, change.created_at
  from public.order_extra_offers link
  join public.order_extras extra
    on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
  join public.offer_acceptances change
    on change.organization_id = p_organization_id and change.offer_id = link.offer_id
  join public.offers change_offer
    on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
  join public.work_artifact_revisions revision
    on revision.organization_id = p_organization_id and revision.id = link.evidence_revision_id
  cross join lateral app_private.order_change_state(p_organization_id, link.order_extra_id,
    link.evidence_revision_id) state
  where link.organization_id = p_organization_id
    and (link.order_id in (
        select work_order.id from public.orders work_order
        where work_order.organization_id = p_organization_id
          and ((p_kind = 'job' and work_order.job_id = p_work_id)
            or (p_kind = 'project' and work_order.project_id = p_work_id)))
      -- A job's Festpreis change belongs to its project's review once the project's order supersedes
      -- the job's basis, as the project's Auftragsumfang covers the job.
      or link.charging_basis_id in (
        select basis.id from public.work_charging_bases basis
        left join public.jobs job on job.organization_id = p_organization_id and job.id = basis.job_id
        where basis.organization_id = p_organization_id
          and case p_kind
            when 'job' then basis.job_id = p_work_id and not exists (
              select 1 from public.orders project_order
              where project_order.organization_id = p_organization_id and project_order.project_id = job.project_id)
            else basis.project_id = p_work_id or (job.project_id = p_work_id and exists (
              select 1 from public.orders project_order
              where project_order.organization_id = p_organization_id and project_order.project_id = p_work_id))
          end))
    and state.decision = 'released' and state.price_status = 'agreed' and extra.lead_state <> 'withdrawn';
$$;

-- 6. As in 20271020150000, and each released change of a Nachtragsangebot on
-- a version of the work's own Abrechnungsgrundlage, after the orders' changes.
-- A change whose Nachweis was withdrawn is in no branch, as billing_order_changes
-- bills none. Never a price or a rate.
create or replace function public.get_work_scope(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with bound_orders as (
    select work_order.id, work_order.created_at, offer.offer_number,
      case when work_order.job_id is not null then 'job' else 'project' end as work_kind
    from public.orders work_order
    join public.offers offer
      on offer.id = work_order.offer_id and offer.organization_id = p_organization_id
    where work_order.organization_id = p_organization_id
      and ((p_kind = 'job' and (work_order.job_id = p_work_id or work_order.project_id = (
          select job.project_id from public.jobs job
          where job.organization_id = p_organization_id and job.id = p_work_id)))
        or (p_kind = 'project' and work_order.project_id = p_work_id))
  ),
  bound as (
    select bound_orders.id as order_id, null::uuid as acceptance_id, null::uuid as agreement_id,
      bound_orders.created_at, bound_orders.offer_number, bound_orders.work_kind
    from bound_orders
    union all
    select null, change.id, null, change.created_at, change_offer.offer_number, bound_orders.work_kind
    from bound_orders
    join public.order_extra_offers link
      on link.organization_id = p_organization_id and link.order_id = bound_orders.id
    join public.order_extras extra
      on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
    join public.offer_acceptances change
      on change.organization_id = p_organization_id and change.offer_id = link.offer_id
    join public.offers change_offer
      on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
    cross join lateral app_private.order_change_state(p_organization_id, extra.id, link.evidence_revision_id) state
    where state.decision = 'released' and extra.lead_state <> 'withdrawn'
      -- On a job, a change of its project's order from another job's Nachweis stays with that job.
      and (p_kind = 'project' or extra.project_id is not null or extra.job_id = p_work_id)
    union all
    select null, change.id, null, change.created_at, change_offer.offer_number, p_kind
    from public.work_charging_bases basis
    join public.order_extra_offers link
      on link.organization_id = p_organization_id and link.charging_basis_id = basis.id
    join public.order_extras extra
      on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
    join public.offer_acceptances change
      on change.organization_id = p_organization_id and change.offer_id = link.offer_id
    join public.offers change_offer
      on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
    cross join lateral app_private.order_change_state(p_organization_id, extra.id, link.evidence_revision_id) state
    where basis.organization_id = p_organization_id
      and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id))
      and state.decision = 'released' and extra.lead_state <> 'withdrawn'
    union all
    select null, null, agreement.id, agreement.created_at, bound_orders.offer_number, bound_orders.work_kind
    from bound_orders
    join public.order_extra_rate_agreements agreement
      on agreement.organization_id = p_organization_id and agreement.order_id = bound_orders.id
    join public.order_extras extra
      on extra.organization_id = p_organization_id and extra.id = agreement.order_extra_id
    cross join lateral app_private.order_change_state(p_organization_id, extra.id,
      agreement.evidence_revision_id) state
    where state.decision = 'released' and extra.lead_state <> 'withdrawn'
      and not app_private.order_change_has_amount(p_organization_id, extra.id, agreement.evidence_revision_id)
      and (p_kind = 'project' or extra.project_id is not null or extra.job_id = p_work_id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'offerNumber', bound.offer_number,
      'workKind', bound.work_kind,
      'sections', case when bound.agreement_id is not null then (
        select jsonb_build_array(jsonb_build_object('number', '1', 'title', revision.title,
            'lines', jsonb_build_array(jsonb_build_object('number', null, 'kind', 'text',
              'name', change.change_description, 'description', '', 'quantity', null, 'unitLabel', null))))
        from public.order_extra_rate_agreements agreement
        join public.work_artifact_revisions revision
          on revision.organization_id = p_organization_id and revision.id = agreement.evidence_revision_id
        join public.work_artifact_change_details change
          on change.organization_id = p_organization_id and change.revision_id = revision.id
        where agreement.organization_id = p_organization_id and agreement.id = bound.agreement_id
      ) else (
        select coalesce(jsonb_agg(jsonb_build_object(
            'number', section.section_number, 'title', section.section_title, 'lines', section.lines)
          order by section.first_position), '[]'::jsonb)
        from (
          select line.section_number, line.section_title, min(line.position) as first_position,
            jsonb_agg(jsonb_build_object('number', line.number, 'kind', line.kind, 'name', line.name,
              'description', line.description, 'quantity', line.quantity::text, 'unitLabel', line.unit_label)
              order by line.position) as lines
          from (
            select order_line.section_number, order_line.section_title, order_line.position, order_line.number,
              order_line.kind, order_line.name, order_line.description, order_line.quantity,
              order_line.unit_label, order_line.amount_cents
            from public.order_lines order_line
            where order_line.organization_id = p_organization_id and order_line.order_id = bound.order_id
            union all
            select change_line.section_number, change_line.section_title, change_line.position,
              change_line.number, change_line.kind, change_line.name, change_line.description,
              change_line.quantity, change_line.unit_label, change_line.amount_cents
            from public.order_change_lines change_line
            where change_line.organization_id = p_organization_id
              and change_line.acceptance_id = bound.acceptance_id
          ) line
          where line.kind <> 'adjustment'
            and (line.kind = 'text' or (line.kind = 'free' and line.amount_cents >= 0 and line.quantity >= 0))
          group by line.section_number, line.section_title
        ) section
      ) end
    ) || case
      when bound.agreement_id is not null then '{"change": true, "timeAndMaterial": true}'::jsonb
      when bound.acceptance_id is not null then '{"change": true}'::jsonb
      else '{}'::jsonb end
    order by bound.order_id is null, bound.created_at,
      coalesce(bound.order_id, bound.acceptance_id, bound.agreement_id)),
    '[]'::jsonb)
  from bound;
$$;

-- As in 20271020130000, with baseline ('order' or 'festpreis'); on a Festpreis orderOfferNumber is
-- an empty string, which the released reader's string accepts.
create or replace function public.get_offer_extra(p_organization_id uuid, p_offer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'extraId', link.order_extra_id,
    'title', revision.title,
    'current', link.evidence_revision_id = extra.evidence_revision_id,
    'orderOfferNumber', coalesce(order_offer.offer_number, ''),
    'baseline', case when link.charging_basis_id is not null then 'festpreis' else 'order' end,
    'work', jsonb_build_object(
      'kind', case when extra.job_id is not null then 'job' else 'project' end,
      'workId', coalesce(extra.job_id, extra.project_id),
      'number', coalesce(job.job_number, project.project_number),
      'title', coalesce(job.title, project.name),
      'projectNumber', job_project.project_number))
  from public.order_extra_offers link
  join public.order_extras extra on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
  join public.work_artifact_revisions revision
    on revision.organization_id = p_organization_id and revision.id = link.evidence_revision_id
  left join public.orders work_order
    on work_order.organization_id = p_organization_id and work_order.id = link.order_id
  left join public.offers order_offer
    on order_offer.organization_id = p_organization_id and order_offer.id = work_order.offer_id
  left join public.jobs job on job.organization_id = p_organization_id and job.id = extra.job_id
  left join public.projects job_project
    on job_project.organization_id = p_organization_id and job_project.id = job.project_id
  left join public.projects project on project.organization_id = p_organization_id and project.id = extra.project_id
  where link.organization_id = p_organization_id and link.offer_id = p_offer_id;
$$;

-- 7. As in 20271204150000; a project's Festpreis Nachtragsangebot refreshes its lead view too.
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
    select basis.project_id from public.order_extra_offers link
    join public.work_charging_bases basis
      on basis.organization_id = link.organization_id and basis.id = link.charging_basis_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and basis.project_id is not null
    union
    select work_order.project_id from public.order_extra_rate_agreements agreement
    join public.orders work_order
      on work_order.organization_id = agreement.organization_id and work_order.id = agreement.order_id
    where agreement.organization_id = p_organization_id and agreement.order_extra_id = p_extra_id
      and work_order.project_id is not null));

end;
$$;
