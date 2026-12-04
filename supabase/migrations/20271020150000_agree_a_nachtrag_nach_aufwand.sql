-- A Nachtrag agreed „nach Aufwand“ freezes its own rates
-- (werk-flow/werkflow-planning#755, E2a K15b).
--
-- 1. order_extra_rate_agreements: the rates a Nachtrag agreed „nach Aufwand“
--    is charged at, frozen when the office records that agreement: for the
--    Auftraggeber of the order it changes, every Leistung of kind Arbeit or
--    Anfahrt with its price that day, by K13's snapshot rule
--    (lib/orders/charging-basis.ts, from app_private.work_charging_inputs).
--    One row per Nachweis revision: a repeated agreement on the same revision
--    takes the rates it froze first. The row is the change to the order, as an
--    accepted Nachtragsangebot is; it never changes and is never deleted.
-- 2. order_extras and order_extra_events: „Mit dem Kunden vereinbart“ without
--    an amount is the agreement „nach Aufwand“, and only with that revision's
--    rates (guard_order_extra_rates). The two checks that asked every agreed
--    Nachtrag for an amount are replaced by ones that ask it of a price only.
-- 3. check_charging_pricing: K13's check that a snapshot was resolved from the
--    inputs of its day, moved out of record_work_charging_basis (rebuilt from
--    20271020140000 with only that call changed), so both snapshots pass the
--    one check.
-- 4. order_extra_order: the order a Nachtrag changes, which create_extra_offer
--    (rebuilt from 20271020130000 with only that lookup changed) takes too.
--    order_client: the order's Auftraggeber as its accepted revision froze it.
--    get_order_extra_rate_inputs: what lib/orders/ resolves the rates from.
--    agree_order_extra_time_and_material: the office's step, in one call
--    under the Nachweis's and the Nachtrag's locks: the rates, the Nachtrag
--    agreed without an amount and its history entry. It refuses a Nachtrag
--    with an open or accepted Nachtragsangebot of the revision it reports,
--    and guard_extra_offer_rates refuses a Nachtragsangebot of a revision
--    agreed „nach Aufwand“, so a revision changes its order once.
-- 5. touch_order_change_work (as in 20271020130000) also touches the work of
--    an order a Nachtrag changed „nach Aufwand“. get_work_orders (as in
--    20271020130000) gains each order's `rateChanges`, with the rates, for the
--    office. get_work_scope (as in 20271020130000) lists a released one as
--    text only, marked `timeAndMaterial`: the Nachweis's title and what was
--    done, never a rate.
--
-- Rates are office facts. The new table is server-only, and the field's
-- projection holds no key of it.
--
-- Expand-only: a new table, eight new functions, two of them for two new triggers, two checks
-- replaced by wider ones, five replaced functions with their signatures,
-- whose answers only gain keys. A previous build reads a Nachtrag agreed
-- „nach Aufwand“ as agreed without an amount, and a released one in the
-- field's scope as one more change.
--
-- Prevention: Tier 1 (the ledger guard, the unique revision, the guards under
-- the locks, no client grant), Tier 2 supabase/tests/order_extra_rates.sql.

-- 1. The frozen rates.
create table public.order_extra_rate_agreements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_extra_id uuid not null,
  -- The Nachweis revision the agreement covers: the scope it is charged for.
  evidence_revision_id uuid not null,
  -- The order the change adds to: the job's own, else its project's, the oldest first.
  order_id uuid not null,
  -- The day whose prices were frozen: the day the office recorded the agreement.
  price_day date not null,
  -- As work_charging_bases.pricing: {condition, materialDiscountTenths, rates}.
  pricing jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint order_extra_rate_agreements_extra_fk foreign key (order_extra_id, organization_id)
    references public.order_extras (id, organization_id) on delete cascade,
  constraint order_extra_rate_agreements_revision_fk foreign key (evidence_revision_id, organization_id)
    references public.work_artifact_revisions (id, organization_id) on delete cascade,
  constraint order_extra_rate_agreements_order_fk foreign key (order_id, organization_id)
    references public.orders (id, organization_id) on delete cascade,
  constraint order_extra_rate_agreements_revision_unique unique (order_extra_id, evidence_revision_id),
  constraint order_extra_rate_agreements_id_organization_unique unique (id, organization_id),
  constraint order_extra_rate_agreements_pricing_check check (
    coalesce(jsonb_typeof(pricing -> 'rates') = 'array', false)
  )
);

create index order_extra_rate_agreements_organization_id_fk_idx
  on public.order_extra_rate_agreements (organization_id);
create index order_extra_rate_agreements_extra_idx
  on public.order_extra_rate_agreements (order_extra_id, organization_id);
create index order_extra_rate_agreements_revision_idx
  on public.order_extra_rate_agreements (evidence_revision_id, organization_id);
create index order_extra_rate_agreements_order_idx on public.order_extra_rate_agreements (order_id, organization_id);
create index order_extra_rate_agreements_created_by_idx on public.order_extra_rate_agreements (created_by);

-- The server reads and writes; no signed-in role reads a row or a column.
alter table public.order_extra_rate_agreements enable row level security;
revoke all on table public.order_extra_rate_agreements from public, anon, authenticated, service_role;
grant select, insert on table public.order_extra_rate_agreements to service_role;

-- Frozen rates never change: no update, no delete but a foreign key's cascade.
create trigger guard_event_ledger_history before update or delete on public.order_extra_rate_agreements
  for each row execute function app_private.guard_event_ledger_history();

-- 2. Agreed without an amount: only with the reported revision's rates.
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the replacing check below is wider; that release writes every agreed Nachtrag with an amount, which it still admits
alter table public.order_extras drop constraint order_extras_price_check;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: wider than the check it replaces, so every row that release writes passes
alter table public.order_extras add constraint order_extras_price_check check (case price_status
  when 'unpriced' then amount_cents is null
  when 'priced' then amount_cents is not null
  else true end) not valid;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the replacing check below is wider; that release writes every agreed step with an amount, which it still admits
alter table public.order_extra_events drop constraint order_extra_events_amount_check;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: wider than the check it replaces, so every row that release writes passes
alter table public.order_extra_events add constraint order_extra_events_amount_check
  check (event_type <> 'priced' or amount_cents is not null) not valid;

create function app_private.guard_order_extra_rates()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.order_extra_rate_agreements agreement
    where agreement.organization_id = new.organization_id and agreement.order_extra_id = new.id
      and agreement.evidence_revision_id = new.evidence_revision_id
  ) then
    raise exception 'order_extra_amount_missing';
  end if;
  return null;
end;
$$;
revoke all on function app_private.guard_order_extra_rates() from public, anon, authenticated;
create trigger guard_order_extra_rates after insert or update on public.order_extras
  for each row when (new.price_status = 'agreed' and new.amount_cents is null)
  execute function app_private.guard_order_extra_rates();

-- A Nachtragsangebot of a revision agreed „nach Aufwand“ would change the
-- order twice. create_extra_offer holds the Nachweis and the Nachtrag, as the
-- agreement does, so the check sees every committed agreement.
create function app_private.guard_extra_offer_rates()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if exists (
    select 1 from public.order_extra_rate_agreements agreement
    where agreement.organization_id = new.organization_id and agreement.order_extra_id = new.order_extra_id
      and agreement.evidence_revision_id = new.evidence_revision_id
  ) then
    raise exception 'extra_rates_agreed';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_extra_offer_rates() from public, anon, authenticated;
create trigger guard_extra_offer_rates before insert on public.order_extra_offers
  for each row execute function app_private.guard_extra_offer_rates();

-- 3. Whether the „nach Aufwand“ snapshot p_pricing was resolved from p_inputs,
-- the inputs of its day (app_private.work_charging_inputs): invalid_input for
-- a malformed snapshot, prices_changed for a stale one. A condition and a
-- price version never change, so the same condition id is the same discounts
-- and own prices. Each rate's Leistung fields and price version must be the
-- day's too: a Leistung added, archived, repriced or edited since makes the
-- snapshot stale. No price is computed here.
create function app_private.check_charging_pricing(p_pricing jsonb, p_inputs jsonb)
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_pricing) is distinct from 'object'
    or jsonb_typeof(p_pricing -> 'materialDiscountTenths') is distinct from 'number'
    or jsonb_typeof(p_pricing -> 'rates') is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(p_pricing -> 'rates') rate
      where jsonb_typeof(rate -> 'priceCents') is distinct from 'number'
        or (rate ->> 'priceCents')::numeric not between 0 and 100000000
        or (rate ->> 'priceCents')::numeric % 1 <> 0
    )
  then
    raise exception 'invalid_input';
  end if;
  if (p_pricing #>> '{condition,id}') is distinct from (p_inputs #>> '{condition,id}')
    or (p_pricing ->> 'materialDiscountTenths')::integer
      is distinct from coalesce((p_inputs #>> '{condition,materialDiscountTenths}')::integer, 0)
    or (select coalesce(jsonb_agg(jsonb_build_object('id', rate -> 'leistungId', 'kind', rate -> 'kind',
          'number', rate -> 'number', 'name', rate -> 'name', 'unit', rate -> 'unit',
          'taxRateBasisPoints', rate -> 'taxRateBasisPoints', 'priceVersionId', rate -> 'priceVersionId',
          'listPriceCents', rate -> 'listPriceCents') order by rate ->> 'leistungId'), '[]'::jsonb)
        from jsonb_array_elements(p_pricing -> 'rates') rate)
      is distinct from (select coalesce(jsonb_agg(leistung - 'ownPriceCents' order by leistung ->> 'id'), '[]'::jsonb)
        from jsonb_array_elements(p_inputs -> 'leistungen') leistung)
  then
    raise exception 'prices_changed';
  end if;
end;
$$;
revoke all on function app_private.check_charging_pricing(jsonb, jsonb) from public, anon, authenticated;
grant execute on function app_private.check_charging_pricing(jsonb, jsonb) to service_role;

-- As in 20271020140000, keeping its Skonto tiers and defaults; only the
-- snapshot check is check_charging_pricing.
create or replace function public.record_work_charging_basis(
  p_actor_id uuid,
  p_organization_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_kind text,
  p_ordered_by_name text,
  p_ordered_on date,
  p_order_channel text,
  p_note text,
  p_fixed_price_cents bigint default null,
  p_fixed_price_text text default null,
  p_pricing jsonb default null,
  p_reason text default null,
  p_skonto_tiers jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.work_charging_bases;
  v_current public.work_charging_bases;
  v_id uuid;
  v_updated_at timestamptz;
begin
  if p_actor_id is null or p_organization_id is null or p_work_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_version < 0 or p_work_kind is null
    or p_work_kind not in ('job', 'project') or p_ordered_on is null
    or p_ordered_on > (now() at time zone 'Europe/Berlin')::date
    or (p_kind = 'nach_aufwand' and (jsonb_typeof(p_pricing) is distinct from 'object'
      or jsonb_typeof(p_pricing -> 'materialDiscountTenths') is distinct from 'number'))
    or (p_expected_version > 0 and btrim(coalesce(p_reason, '')) = '')
    or (p_skonto_tiers is not null and not app_private.skonto_tiers_are_valid(p_skonto_tiers))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_work_kind = 'job' then
    select job.updated_at into v_updated_at from public.jobs job
    where job.organization_id = p_organization_id and job.id = p_work_id
    for update;
  else
    select project.updated_at into v_updated_at from public.projects project
    where project.organization_id = p_organization_id and project.id = p_work_id
    for update;
  end if;
  if not found then raise exception 'work_not_found'; end if;

  -- Under the work's row lock an earlier record under this key has committed.
  select * into v_earlier from public.work_charging_bases basis
  where basis.organization_id = p_organization_id and basis.attempt_key = p_attempt_key;
  if found then
    if v_earlier.work_id <> p_work_id then raise exception 'invalid_input'; end if;
    return jsonb_build_object('basisId', v_earlier.id, 'version', v_earlier.version, 'workId', p_work_id,
      'updatedAt', v_earlier.created_at, 'replay', true);
  end if;

  -- Conversion locks its offer, then either its job or its project, never
  -- a project's child jobs. Locking job then parent here has no reverse edge.
  if p_work_kind = 'job' then
    perform 1 from public.projects project
    where project.organization_id = p_organization_id
      and project.id = (select job.project_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = p_work_id)
    for update;
  end if;

  -- A job of a project with an order is covered by the project's Auftragsumfang.
  if exists (
    select 1 from public.orders work_order
    where work_order.organization_id = p_organization_id
      and ((p_work_kind = 'job' and work_order.job_id = p_work_id)
        or (p_work_kind = 'project' and work_order.project_id = p_work_id)
        or work_order.project_id = (select job.project_id from public.jobs job
          where p_work_kind = 'job' and job.organization_id = p_organization_id and job.id = p_work_id))
  ) then
    raise exception 'work_has_order';
  end if;
  select * into v_current from public.work_charging_bases basis
  where basis.organization_id = p_organization_id and basis.work_id = p_work_id
  order by basis.version desc
  limit 1;
  if coalesce(v_current.version, 0) <> p_expected_version then raise exception 'basis_changed'; end if;

  if p_kind = 'nach_aufwand' then
    perform app_private.check_charging_pricing(p_pricing, app_private.work_charging_inputs(p_organization_id,
      app_private.work_charging_client(p_organization_id, p_work_kind, p_work_id), p_ordered_on));
  end if;

  insert into public.work_charging_bases (
    organization_id, job_id, project_id, work_id, version, replaces_id, reason, kind,
    fixed_price_cents, fixed_price_text, pricing, ordered_by_name, ordered_on, order_channel, note,
    skonto_tiers, attempt_key, created_by, created_at
  ) values (
    p_organization_id,
    case when p_work_kind = 'job' then p_work_id end,
    case when p_work_kind = 'project' then p_work_id end,
    p_work_id, p_expected_version + 1, v_current.id,
    case when p_expected_version > 0 then btrim(p_reason) end,
    p_kind,
    case when p_kind = 'festpreis' then p_fixed_price_cents end,
    case when p_kind = 'festpreis' then btrim(p_fixed_price_text) end,
    case when p_kind = 'nach_aufwand' then p_pricing end,
    btrim(coalesce(p_ordered_by_name, '')), p_ordered_on, p_order_channel, btrim(coalesce(p_note, '')),
    -- The previous build sends no tiers and shows none: its change keeps the agreed ones.
    coalesce(p_skonto_tiers, v_current.skonto_tiers, '[]'::jsonb), p_attempt_key, p_actor_id, now()
  )
  returning id into v_id;

  -- The work's row is the published owning root of its office pages.
  if p_work_kind = 'job' then
    update public.jobs job set updated_at = now()
    where job.organization_id = p_organization_id and job.id = p_work_id
    returning job.updated_at into v_updated_at;
  else
    update public.projects project set updated_at = now()
    where project.organization_id = p_organization_id and project.id = p_work_id
    returning project.updated_at into v_updated_at;
  end if;
  return jsonb_build_object('basisId', v_id, 'version', p_expected_version + 1, 'workId', p_work_id,
    'updatedAt', v_updated_at, 'replay', false);
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'invalid_input';
end;
$$;
revoke all on function public.record_work_charging_basis(
  uuid, uuid, text, uuid, integer, uuid, text, text, date, text, text, bigint, text, jsonb, text, jsonb
) from public, anon, authenticated;
grant execute on function public.record_work_charging_basis(
  uuid, uuid, text, uuid, integer, uuid, text, text, date, text, text, bigint, text, jsonb, text, jsonb
) to service_role;

-- 4. The order a Nachtrag changes: its job's own, else its project's, the
-- oldest first; null without one. create_extra_offer picks it here too.
create function app_private.order_extra_order(p_organization_id uuid, p_extra_id uuid)
returns public.orders language sql stable security invoker set search_path = '' as $$
  select work_order.* from public.order_extras extra
  join public.orders work_order on work_order.organization_id = p_organization_id
    and (work_order.job_id = extra.job_id
      or work_order.project_id = coalesce(extra.project_id, (
        select job.project_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = extra.job_id)))
  where extra.organization_id = p_organization_id and extra.id = p_extra_id
  order by work_order.job_id is null, work_order.created_at, work_order.id
  limit 1;
$$;
revoke all on function app_private.order_extra_order(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.order_extra_order(uuid, uuid) to service_role;

-- The Auftraggeber of the order p_order_id: the one its accepted revision
-- froze, which a later change of the work's billing parties leaves as it was.
create function app_private.order_client(p_organization_id uuid, p_order_id uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select revision.client_id from public.orders work_order
  join public.offer_acceptances acceptance
    on acceptance.organization_id = p_organization_id and acceptance.id = work_order.acceptance_id
  join public.offer_revisions revision on revision.organization_id = p_organization_id
    and revision.offer_id = work_order.offer_id and revision.revision = acceptance.revision
  where work_order.organization_id = p_organization_id and work_order.id = p_order_id;
$$;
revoke all on function app_private.order_client(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.order_client(uuid, uuid) to service_role;

-- What the rates of the organization's Nachtrag p_extra_id are resolved from
-- today, in Berlin: the inputs of the Auftraggeber of the order it changes.
-- Null for no such Nachtrag or no order.
create function public.get_order_extra_rate_inputs(p_organization_id uuid, p_extra_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.work_charging_inputs(p_organization_id,
    app_private.order_client(p_organization_id, work_order.id), (now() at time zone 'Europe/Berlin')::date)
  from app_private.order_extra_order(p_organization_id, p_extra_id) work_order
  where work_order.id is not null;
$$;
revoke all on function public.get_order_extra_rate_inputs(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_order_extra_rate_inputs(uuid, uuid) to service_role;

-- As in 20271020130000; the order is order_extra_order's, the one an
-- agreement „nach Aufwand“ changes too.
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

  v_order_id := (app_private.order_extra_order(p_organization_id, p_extra_id)).id;
  if v_order_id is null then raise exception 'order_not_found'; end if;

  if v_extra.job_id is not null then
    select job.client_id, job.site_id, job.contact_id into v_client_id, v_site_id, v_contact_id
    from public.jobs job where job.organization_id = p_organization_id and job.id = v_extra.job_id;
  else
    select project.client_id, project.site_id, project.contact_id into v_client_id, v_site_id, v_contact_id
    from public.projects project where project.organization_id = p_organization_id and project.id = v_extra.project_id;
  end if;
  select 'Nachtrag: ' || left(btrim(revision.title), 190) into v_title from public.work_artifact_revisions revision
  where revision.organization_id = p_organization_id and revision.id = v_extra.evidence_revision_id;

  v_offer_id := public.create_offer(p_actor_id, p_organization_id, p_attempt_key, v_title, v_client_id,
    v_site_id, v_contact_id, case when v_extra.job_id is not null then 'job' else 'project' end,
    coalesce(v_extra.job_id, v_extra.project_id));
  insert into public.order_extra_offers (offer_id, organization_id, order_extra_id, evidence_revision_id, order_id)
  values (v_offer_id, p_organization_id, p_extra_id, v_extra.evidence_revision_id, v_order_id);
  -- The work's Nachträge hear of it through their Nachweis.
  update public.work_artifacts artifact set updated_at = now()
  where artifact.organization_id = p_organization_id and artifact.id = v_extra.work_artifact_id;
  return v_offer_id;
end;
$$;

-- The office agrees the Nachtrag p_extra_id, still at p_expected_version,
-- „nach Aufwand“: its rates are p_pricing, which lib/orders/ resolved from
-- get_order_extra_rate_inputs, frozen for the revision it reports, unless
-- that revision froze them already, whose rates it then takes; p_pricing is
-- null when lib/orders/ found no inputs, which a replay and such a revision
-- need not. The Nachtrag
-- is „Mit dem Kunden vereinbart“ without an amount, with its history entry.
-- The answer is {version, replay}; a call under the attempt key of an
-- earlier one answers it.
-- Refusals: invalid_input, not_authorized, order_extra_not_found,
-- order_extra_attempt_conflict, order_extra_changed, order_extra_withdrawn,
-- order_extra_declined, extra_offer_open, extra_offer_accepted (a
-- Nachtragsangebot of the reported revision is open or accepted),
-- order_not_found, order_extra_unchanged (agreed „nach Aufwand“ already),
-- prices_changed (the inputs changed since lib/orders/ read them).
create function public.agree_order_extra_time_and_material(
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
  return jsonb_build_object('version', v_extra.version, 'replay', false);
end;
$$;
revoke all on function public.agree_order_extra_time_and_material(uuid, uuid, uuid, integer, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.agree_order_extra_time_and_material(uuid, uuid, uuid, integer, uuid, jsonb)
  to service_role;

-- 5. As in 20271020130000; an order changed „nach Aufwand“ is touched too.
create or replace function app_private.touch_order_change_work(p_organization_id uuid, p_extra_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_order_ids uuid[];
begin
  -- The Nachtrag's own job first, as a job edit takes it before its lead's row: no project or lead row is
  -- held while plan_job_material and the job's trigger reach for it.
  perform 1 from public.jobs job
  join public.order_extras extra on extra.organization_id = job.organization_id and extra.job_id = job.id
  where extra.organization_id = p_organization_id and extra.id = p_extra_id
  for no key update of job;
  -- The orders it changed: by an accepted Nachtragsangebot or „nach Aufwand“.
  v_order_ids := array(
    select link.order_id from public.order_extra_offers link
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and exists (select 1 from public.offer_acceptances acceptance
        where acceptance.organization_id = p_organization_id and acceptance.offer_id = link.offer_id)
    union
    select agreement.order_id from public.order_extra_rate_agreements agreement
    where agreement.organization_id = p_organization_id and agreement.order_extra_id = p_extra_id);
  update public.jobs job set updated_at = now()
  from public.orders work_order
  where work_order.organization_id = p_organization_id and work_order.id = any (v_order_ids)
    and job.organization_id = p_organization_id and job.id = work_order.job_id;
  update public.projects project set updated_at = now()
  from public.orders work_order
  where work_order.organization_id = p_organization_id and work_order.id = any (v_order_ids)
    and project.organization_id = p_organization_id and project.id = work_order.project_id;
  -- A project row has no lead trigger: its lead's view hears the change through the holding.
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

-- A revision can be corrected to an amount after a dispute. Its latest event,
-- not the existence of its frozen rates, decides whether those rates still
-- describe the change. Earlier revisions keep their own decision.
create function app_private.order_change_has_amount(p_organization_id uuid, p_extra_id uuid, p_revision_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select event.amount_cents is not null from public.order_extra_events event
  where event.organization_id = p_organization_id and event.order_extra_id = p_extra_id
    and event.revision_id = p_revision_id
  order by event.created_at desc, event.id desc
  limit 1;
$$;
revoke all on function app_private.order_change_has_amount(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.order_change_has_amount(uuid, uuid, uuid) to service_role;

-- The orders of the job or project p_work_id as in 20271020130000, each
-- also with its changes „nach Aufwand“, oldest first: the frozen rates, who
-- agreed them when, the title of the Nachweis revision they cover, and the
-- decision and price status of that revision.
create or replace function public.get_work_orders(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', work_order.id,
      'offerId', offer.id,
      'offerNumber', offer.offer_number,
      'revision', acceptance.revision,
      'acceptedByName', acceptance.accepted_by_name,
      'acceptedOn', acceptance.accepted_on,
      'convertedAt', work_order.created_at,
      'convertedBy', (select jsonb_build_object('firstName', profile.first_name,
          'lastName', profile.last_name, 'email', profile.email)
        from public.profiles profile where profile.id = work_order.created_by),
      'scope', acceptance.scope,
      'netCents', acceptance.net_cents,
      'taxCents', acceptance.tax_cents,
      'grossCents', acceptance.gross_cents,
      'changes', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'acceptanceId', change.id,
            'offerId', change_offer.id,
            'offerNumber', change_offer.offer_number,
            'revision', change.revision,
            'acceptedByName', change.accepted_by_name,
            'acceptedOn', change.accepted_on,
            'scope', change.scope,
            'netCents', change.net_cents,
            'taxCents', change.tax_cents,
            'grossCents', change.gross_cents,
            'extraTitle', revision.title,
            'decision', state.decision,
            'priceStatus', state.price_status
          ) order by change.created_at, change.id), '[]'::jsonb)
        from public.order_extra_offers link
        join public.offer_acceptances change
          on change.organization_id = p_organization_id and change.offer_id = link.offer_id
        join public.offers change_offer
          on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
        join public.work_artifact_revisions revision
          on revision.organization_id = p_organization_id and revision.id = link.evidence_revision_id
        cross join lateral app_private.order_change_state(p_organization_id, link.order_extra_id,
          link.evidence_revision_id) state
        where link.organization_id = p_organization_id and link.order_id = work_order.id
      ),
      'rateChanges', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'agreementId', agreement.id,
            'priceDay', agreement.price_day,
            'agreedAt', agreement.created_at,
            'agreedBy', (select jsonb_build_object('firstName', profile.first_name,
                'lastName', profile.last_name, 'email', profile.email)
              from public.profiles profile where profile.id = agreement.created_by),
            'pricing', agreement.pricing,
            'extraTitle', revision.title,
            'decision', state.decision,
            'priceStatus', state.price_status
          ) order by agreement.created_at, agreement.id), '[]'::jsonb)
        from public.order_extra_rate_agreements agreement
        join public.work_artifact_revisions revision
          on revision.organization_id = p_organization_id and revision.id = agreement.evidence_revision_id
        cross join lateral app_private.order_change_state(p_organization_id, agreement.order_extra_id,
          agreement.evidence_revision_id) state
        where agreement.organization_id = p_organization_id and agreement.order_id = work_order.id
          and not app_private.order_change_has_amount(p_organization_id, agreement.order_extra_id,
            agreement.evidence_revision_id)
      )
    ) order by work_order.created_at, work_order.id), '[]'::jsonb)
  from public.orders work_order
  join public.offers offer
    on offer.id = work_order.offer_id and offer.organization_id = p_organization_id
  join public.offer_acceptances acceptance
    on acceptance.id = work_order.acceptance_id and acceptance.organization_id = p_organization_id
  where work_order.organization_id = p_organization_id
    and ((p_kind = 'job' and work_order.job_id = p_work_id)
      or (p_kind = 'project' and work_order.project_id = p_work_id));
$$;

-- The scope of the job or project p_work_id for the field and the project
-- lead as in 20271020130000, and each change „nach Aufwand“ of the bound
-- orders released for the revision it covers, marked `timeAndMaterial`: the
-- Nachweis revision's title and what it reports done, as one text line.
-- Never a rate.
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
    where state.decision = 'released'
      -- On a job, a change of its project's order from another job's Nachweis stays with that job.
      and (p_kind = 'project' or extra.project_id is not null or extra.job_id = p_work_id)
    union all
    select null, null, agreement.id, agreement.created_at, bound_orders.offer_number, bound_orders.work_kind
    from bound_orders
    join public.order_extra_rate_agreements agreement
      on agreement.organization_id = p_organization_id and agreement.order_id = bound_orders.id
    join public.order_extras extra
      on extra.organization_id = p_organization_id and extra.id = agreement.order_extra_id
    cross join lateral app_private.order_change_state(p_organization_id, extra.id,
      agreement.evidence_revision_id) state
    where state.decision = 'released'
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
