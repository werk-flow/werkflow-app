-- A customer's own Zahlungsziel and Skonto start its invoice drafts
-- (werk-flow/werkflow-planning#682, E2c S1).
--
-- 1. client_payment_terms: one row per customer with its own Zahlungsziel in
--    days and an optional Skonto (percent in basis points and days). A
--    Zahlungsziel of null, like no row, means „wie in den Einstellungen“: the
--    customer then has no terms of its own, Skonto included. Like
--    invoice_settings, the row keeps who changed it last and when, at a
--    version a save expects.
-- 2. app_private.client_payment_terms: the one rule for the terms that apply
--    to a customer: its own, else the organization's invoice settings, else
--    their defaults (14 days, no Skonto).
-- 3. get_client_payment_terms, save_client_payment_terms: the customer page's
--    read and its save, Admin and Büro. A save touches the customer's row, the
--    published owning root, so an open customer page hears of it.
-- 4. create_invoice takes the terms of the draft's Rechnungsempfänger, who
--    receives and pays the invoice: its own, else the organization's. A draft
--    keeps the terms it started with; the office still changes them per draft.
--
-- Payment terms are office facts. The table is server-only: no client role
-- holds a grant, so a field worker reads no row.
--
-- Expand-only: a new table, new functions, and create_invoice keeps its
-- signature and answer.
--
-- Prevention: Tier 1 (the checks, the organization-scoped foreign key, RLS and
-- the grants), Tier 2 supabase/tests/client_payment_terms.sql.

-- 1. The customer's own terms.
create table public.client_payment_terms (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null,
  -- Null: no terms of its own; the organization's apply.
  payment_due_days integer,
  discount_days integer,
  -- 200 is 2 %.
  discount_basis_points integer,
  version integer not null default 1,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint client_payment_terms_pkey primary key (organization_id, client_id),
  constraint client_payment_terms_client_fk foreign key (client_id, organization_id)
    references public.clients (id, organization_id) on delete cascade,
  constraint client_payment_terms_payment_due_check check (payment_due_days between 0 and 365),
  -- A Skonto needs both parts, ends by the Zahlungsziel, and exists only beside an own Zahlungsziel.
  constraint client_payment_terms_discount_check check (
    (discount_days is null) = (discount_basis_points is null)
    and (discount_days is null or payment_due_days is not null)
    and discount_days between 1 and payment_due_days
    and discount_basis_points between 1 and 9999
  ),
  constraint client_payment_terms_version_check check (version >= 1)
);
create index client_payment_terms_updated_by_idx on public.client_payment_terms (updated_by);

alter table public.client_payment_terms enable row level security;
revoke all on table public.client_payment_terms from public, anon, authenticated, service_role;
grant select, insert, update on table public.client_payment_terms to service_role;

-- 2. The terms that apply to a customer: its own, else the organization's, else
-- their defaults. A null customer takes the organization's.
create function app_private.client_payment_terms(p_organization_id uuid, p_client_id uuid)
returns table (payment_due_days integer, discount_days integer, discount_basis_points integer)
language sql
stable
security invoker
set search_path to ''
as $$
  select own.payment_due_days, own.discount_days, own.discount_basis_points
  from public.client_payment_terms own
  where own.organization_id = p_organization_id and own.client_id = p_client_id
    and own.payment_due_days is not null
  union all
  select coalesce(settings.payment_due_days, 14), settings.discount_days, settings.discount_basis_points
  from (select 1) one
  left join public.invoice_settings settings on settings.organization_id = p_organization_id
  where not exists (
    select 1 from public.client_payment_terms own
    where own.organization_id = p_organization_id and own.client_id = p_client_id
      and own.payment_due_days is not null
  );
$$;
revoke all on function app_private.client_payment_terms(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.client_payment_terms(uuid, uuid) to service_role;

-- 3. The customer's terms: the version a save expects (0 for none), its own
-- terms or null, the organization's that apply without them, and the ones a
-- new draft to it takes. Refusal: client_not_found.
create function public.get_client_payment_terms(p_organization_id uuid, p_client_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_own public.client_payment_terms;
  v_organization record;
  v_applying record;
begin
  if not exists (
    select 1 from public.clients client
    where client.organization_id = p_organization_id and client.id = p_client_id
  ) then
    raise exception 'client_not_found';
  end if;
  select * into v_own from public.client_payment_terms own
  where own.organization_id = p_organization_id and own.client_id = p_client_id;
  select * into v_organization from app_private.client_payment_terms(p_organization_id, null);
  select * into v_applying from app_private.client_payment_terms(p_organization_id, p_client_id);
  return jsonb_build_object(
    'version', coalesce(v_own.version, 0),
    'own', case when v_own.payment_due_days is not null then jsonb_build_object(
      'paymentDueDays', v_own.payment_due_days,
      'discountDays', v_own.discount_days,
      'discountBasisPoints', v_own.discount_basis_points
    ) end,
    'organization', jsonb_build_object(
      'paymentDueDays', v_organization.payment_due_days,
      'discountDays', v_organization.discount_days,
      'discountBasisPoints', v_organization.discount_basis_points
    ),
    'applying', jsonb_build_object(
      'paymentDueDays', v_applying.payment_due_days,
      'discountDays', v_applying.discount_days,
      'discountBasisPoints', v_applying.discount_basis_points
    )
  );
end;
$$;
revoke all on function public.get_client_payment_terms(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_client_payment_terms(uuid, uuid) to service_role;

-- Saves the customer's own terms from p_expected_version (0: none saved yet).
-- p_terms holds paymentDueDays, discountDays and discountBasisPoints, or is
-- null for „wie in den Einstellungen“. Admin and Büro. A press repeated after
-- a lost answer finds its own terms stored and answers them. Returns the new
-- version, the customer and its row's stamp, which name the echo of this save.
-- Refusals: invalid_input, not_authorized, client_not_found, client_archived,
-- stale_version, and a check violation.
create function public.save_client_payment_terms(
  p_actor_id uuid,
  p_organization_id uuid,
  p_client_id uuid,
  p_expected_version integer,
  p_terms jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_client public.clients;
  v_own public.client_payment_terms;
  v_due integer := (p_terms ->> 'paymentDueDays')::integer;
  v_discount_days integer := (p_terms ->> 'discountDays')::integer;
  v_discount_basis_points integer := (p_terms ->> 'discountBasisPoints')::integer;
  v_version integer;
  v_updated_at timestamptz;
begin
  if p_actor_id is null or p_organization_id is null or p_client_id is null
    or p_expected_version is null or p_expected_version < 0
    or (p_terms is not null and (jsonb_typeof(p_terms) <> 'object' or v_due is null))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_client from public.clients client
  where client.organization_id = p_organization_id and client.id = p_client_id
  for no key update;
  if not found then raise exception 'client_not_found'; end if;
  if v_client.archived_at is not null then raise exception 'client_archived'; end if;

  select * into v_own from public.client_payment_terms own
  where own.organization_id = p_organization_id and own.client_id = p_client_id
  for update;
  if coalesce(v_own.version, 0) <> p_expected_version then
    -- The same terms stored at the next version: this press's own earlier save.
    if v_own.version = p_expected_version + 1 and v_own.updated_by = p_actor_id
      and (v_own.payment_due_days, v_own.discount_days, v_own.discount_basis_points)
        is not distinct from (v_due, v_discount_days, v_discount_basis_points)
    then
      return jsonb_build_object('version', v_own.version, 'clientId', p_client_id,
        'updatedAt', v_client.updated_at);
    end if;
    raise exception 'stale_version';
  end if;

  -- The customer's row lock serializes every save of its terms, so the row is not inserted meanwhile.
  insert into public.client_payment_terms (
    organization_id, client_id, payment_due_days, discount_days, discount_basis_points, updated_by
  ) values (p_organization_id, p_client_id, v_due, v_discount_days, v_discount_basis_points, p_actor_id)
  on conflict (organization_id, client_id) do update set
    payment_due_days = excluded.payment_due_days,
    discount_days = excluded.discount_days,
    discount_basis_points = excluded.discount_basis_points,
    version = public.client_payment_terms.version + 1,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning version into v_version;
  -- The customer's row is the published owning root: its change tells open pages of the new terms.
  -- No master data field changes, so the master history records nothing.
  update public.clients client set updated_at = now()
  where client.organization_id = p_organization_id and client.id = p_client_id
  returning client.updated_at into v_updated_at;
  return jsonb_build_object('version', v_version, 'clientId', p_client_id, 'updatedAt', v_updated_at);
end;
$$;
revoke all on function public.save_client_payment_terms(uuid, uuid, uuid, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_client_payment_terms(uuid, uuid, uuid, integer, jsonb) to service_role;

-- 4. A new draft starts with its Rechnungsempfänger's terms. Otherwise as in
-- 20270901100000_deduct_every_instalment_in_a_schlussrechnung.sql.
create or replace function public.create_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_kind text
)
returns uuid
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.invoice_events;
  v_archived boolean;
  v_work_client_id uuid;
  v_parties public.work_billing_parties;
  v_recipient_id uuid;
  v_invoice_id uuid;
  v_terms record;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null or p_client_id is null
    or (p_work_kind is null) <> (p_work_id is null)
    or p_work_kind not in ('job', 'project', 'service_case')
    or p_kind is null
    or p_kind not in ('rechnung', 'anzahlungsrechnung', 'abschlagsrechnung', 'schlussrechnung')
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'created' then raise exception 'invalid_input'; end if;
    return v_earlier.invoice_id;
  end if;

  select client.archived_at is not null into v_archived from public.clients client
  where client.id = p_client_id and client.organization_id = p_organization_id
  for share;
  if not found then raise exception 'client_not_found'; end if;
  if v_archived then raise exception 'client_archived'; end if;
  if p_work_kind = 'job' then
    select job.client_id into v_work_client_id from public.jobs job
    where job.id = p_work_id and job.organization_id = p_organization_id for share;
  elsif p_work_kind = 'project' then
    select project.client_id into v_work_client_id from public.projects project
    where project.id = p_work_id and project.organization_id = p_organization_id for share;
  elsif p_work_kind = 'service_case' then
    select service_case.client_id into v_work_client_id from public.service_cases service_case
    where service_case.id = p_work_id and service_case.organization_id = p_organization_id for share;
  end if;
  if p_work_kind is not null and (not found or v_work_client_id is distinct from p_client_id) then
    raise exception 'work_not_found';
  end if;
  if p_work_id is not null then
    v_parties := app_private.current_work_billing_parties(p_organization_id, p_work_id);
  end if;
  v_recipient_id := case when v_parties.client_id = p_client_id then v_parties.recipient_client_id
    else p_client_id end;
  select * into v_terms from app_private.client_payment_terms(p_organization_id, v_recipient_id);

  insert into public.invoices (
    organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id, kind,
    payment_due_days, discount_days, discount_basis_points, created_by, updated_by
  ) values (
    p_organization_id, p_client_id, v_recipient_id,
    case when p_work_kind = 'job' then p_work_id end,
    case when p_work_kind = 'project' then p_work_id end,
    case when p_work_kind = 'service_case' then p_work_id end,
    p_kind,
    v_terms.payment_due_days, v_terms.discount_days, v_terms.discount_basis_points,
    p_actor_id, p_actor_id
  )
  returning id into v_invoice_id;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, actor_id, attempt_key
  ) values (p_organization_id, v_invoice_id, 'created', 'entwurf', 1, p_actor_id, p_attempt_key);
  return v_invoice_id;
end;
$$;
revoke all on function public.create_invoice(uuid, uuid, uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.create_invoice(uuid, uuid, uuid, uuid, text, uuid, text) to service_role;
