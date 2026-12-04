-- The Abrechnungsgrundlage of work without an offer records „Skonto für
-- Anzahlung“, frozen with its version, and the work's Skonto terms read it
-- (werk-flow/werkflow-planning#728, E2a K17b).
--
-- 1. work_charging_bases.skonto_tiers: the tiers a version was recorded with,
--    '[]' for none, which every existing version has. The check is
--    app_private.skonto_tiers_are_valid of 20271001140000, the offer's rule.
--    A version never changes (the ledger guard of 20271003125000), so neither
--    do its tiers.
-- 2. record_work_charging_basis as in 20271003125000, with its order check
--    matched by the work's kind and p_skonto_tiers last, defaulting to null,
--    so the previous build's call by name still resolves. That build never
--    sends tiers: null records none, and is refused (invalid_input) where the
--    newest version holds tiers, so a build that cannot show them never
--    records a version that drops them.
-- 3. get_work_charging_bases as in 20271003125000, with each version's tiers.
-- 4. get_work_skonto_terms as in 20271001140000, with the tiers of the
--    newest version of the work's Abrechnungsgrundlage, unless an order binds
--    the work or, for a job, its project: that Auftragsumfang superseded it.
--    readWorkSkontoTerms (lib/offers/reads.ts) answers from the orders first.
--
-- Rates, prices and tiers are office facts: the table keeps no client grant,
-- and every function grants to service_role only. lib/orders/ and
-- lib/offers/ establish identity, the manager role and the organization; the
-- write function checks the actor again.
--
-- Expand-only: a column with a constant default, a NOT VALID check, one
-- function replaced by the same signature plus a defaulted argument, and two
-- reads whose answers gain a key.
--
-- Prevention: Tier 1 (the check, the ledger guard, no client grant), Tier 2
-- supabase/tests/work_charging_basis_skonto_tiers.sql.

-- 1. The version's tiers.
alter table public.work_charging_bases add column skonto_tiers jsonb not null default '[]'::jsonb;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: that release never writes the new column, whose default the check admits
alter table public.work_charging_bases add constraint work_charging_bases_skonto_tiers_check
  check (app_private.skonto_tiers_are_valid(skonto_tiers)) not valid;
comment on column public.work_charging_bases.skonto_tiers is
  '„Skonto für Anzahlung“: [{prepaymentShareBasisPoints, skontoBasisPoints}] ordered by share, [] for none.';

-- 2. As in 20271003125000, plus p_skonto_tiers: the tiers of the new version,
-- each share and Skonto in basis points, ordered by share. Null is the
-- previous build's call: no tiers, refused while the newest version holds any.
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: a build that calls record_work_charging_basis by name without p_skonto_tiers resolves to the new signature, which keeps every argument and default and adds a defaulted one
drop function public.record_work_charging_basis(
  uuid, uuid, text, uuid, integer, uuid, text, text, date, text, text, bigint, text, jsonb, text
);
create function public.record_work_charging_basis(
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
  v_inputs jsonb;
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
  -- The previous build sends no tiers and shows none: it never replaces a version that holds some.
  if p_skonto_tiers is null and coalesce(v_current.skonto_tiers, '[]'::jsonb) <> '[]'::jsonb then
    raise exception 'invalid_input';
  end if;

  if p_kind = 'nach_aufwand' then
    if jsonb_typeof(p_pricing -> 'rates') is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(p_pricing -> 'rates') rate
      where jsonb_typeof(rate -> 'priceCents') is distinct from 'number'
        or (rate ->> 'priceCents')::numeric not between 0 and 100000000
        or (rate ->> 'priceCents')::numeric % 1 <> 0
    ) then
      raise exception 'invalid_input';
    end if;
    -- A condition and a price version never change, so the same condition
    -- id is the same discounts and own prices. Each rate's Leistung fields and
    -- price version must be the day's too: a Leistung added, archived,
    -- repriced or edited since makes the snapshot stale.
    v_inputs := app_private.work_charging_inputs(p_organization_id,
      app_private.work_charging_client(p_organization_id, p_work_kind, p_work_id), p_ordered_on);
    if (p_pricing #>> '{condition,id}') is distinct from (v_inputs #>> '{condition,id}')
      or (p_pricing ->> 'materialDiscountTenths')::integer
        is distinct from coalesce((v_inputs #>> '{condition,materialDiscountTenths}')::integer, 0)
      or (select coalesce(jsonb_agg(jsonb_build_object('id', rate -> 'leistungId', 'kind', rate -> 'kind',
            'number', rate -> 'number', 'name', rate -> 'name', 'unit', rate -> 'unit',
            'taxRateBasisPoints', rate -> 'taxRateBasisPoints', 'priceVersionId', rate -> 'priceVersionId',
            'listPriceCents', rate -> 'listPriceCents') order by rate ->> 'leistungId'), '[]'::jsonb)
          from jsonb_array_elements(p_pricing -> 'rates') rate)
        is distinct from (select coalesce(jsonb_agg(leistung - 'ownPriceCents' order by leistung ->> 'id'), '[]'::jsonb)
          from jsonb_array_elements(v_inputs -> 'leistungen') leistung)
    then
      raise exception 'prices_changed';
    end if;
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
    coalesce(p_skonto_tiers, '[]'::jsonb), p_attempt_key, p_actor_id, now()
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

-- 3. As in 20271003125000, with each version's tiers.
create or replace function public.get_work_charging_bases(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', basis.id,
      'version', basis.version,
      'replacesId', basis.replaces_id,
      'reason', basis.reason,
      'kind', basis.kind,
      'fixedPriceCents', basis.fixed_price_cents,
      'fixedPriceText', basis.fixed_price_text,
      'pricing', basis.pricing,
      'skontoTiers', basis.skonto_tiers,
      'orderedByName', basis.ordered_by_name,
      'orderedOn', basis.ordered_on,
      'orderChannel', basis.order_channel,
      'note', basis.note,
      'recordedAt', basis.created_at,
      -- A former member stays named, without their current email.
      'recordedBy', (select jsonb_build_object('firstName', profile.first_name,
          'lastName', profile.last_name,
          'email', case when exists (select 1 from public.organization_members member
            where member.organization_id = p_organization_id and member.user_id = profile.id)
            then profile.email end)
        from public.profiles profile where profile.id = basis.created_by)
    ) order by basis.version desc), '[]'::jsonb)
  from public.work_charging_bases basis
  where basis.organization_id = p_organization_id
    and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id));
$$;

-- 4. As in 20271001140000: {orders: [{tiers}], chargingBasis: {tiers} | null}.
-- chargingBasis holds the newest version's tiers of work that no order binds,
-- neither itself nor, for a job, its project.
create or replace function public.get_work_skonto_terms(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when exists (
      select 1 from public.jobs job
      where p_kind = 'job' and job.id = p_work_id and job.organization_id = p_organization_id
      union all
      select 1 from public.projects project
      where p_kind = 'project' and project.id = p_work_id and project.organization_id = p_organization_id
    ) then jsonb_build_object('orders', coalesce((
      select jsonb_agg(jsonb_build_object('tiers', revision.skonto_tiers)
        order by work_order.created_at, work_order.id)
      from public.orders work_order
      join public.offer_acceptances acceptance
        on acceptance.id = work_order.acceptance_id and acceptance.organization_id = p_organization_id
      join public.offer_revisions revision
        on revision.offer_id = acceptance.offer_id and revision.revision = acceptance.revision
        and revision.organization_id = p_organization_id
      where work_order.organization_id = p_organization_id
        and ((p_kind = 'job' and work_order.job_id = p_work_id)
          or (p_kind = 'project' and work_order.project_id = p_work_id))
    ), '[]'::jsonb),
    'chargingBasis', (
      select jsonb_build_object('tiers', basis.skonto_tiers)
      from public.work_charging_bases basis
      where basis.organization_id = p_organization_id
        and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id))
        and not exists (
          select 1 from public.orders work_order
          where work_order.organization_id = p_organization_id
            and ((p_kind = 'job' and work_order.job_id = p_work_id)
              or (p_kind = 'project' and work_order.project_id = p_work_id)
              or work_order.project_id = (select job.project_id from public.jobs job
                where p_kind = 'job' and job.organization_id = p_organization_id and job.id = p_work_id))
        )
      order by basis.version desc
      limit 1
    ))
  end;
$$;
