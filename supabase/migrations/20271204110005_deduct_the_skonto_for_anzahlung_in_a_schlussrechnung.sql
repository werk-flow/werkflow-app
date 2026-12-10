-- A Schlussrechnung deducts the work's „Skonto für Anzahlung“ as a document
-- allowance per VAT rate (EN 16931 BG-20), frozen at issue
-- (werk-flow/werkflow-planning#650, E2c W1c).
--
-- 1. invoices.prepayment_skonto_removed: the office removed the Skonto from
--    this Schlussrechnung draft, for example because the Anzahlung was paid
--    late. set_invoice_prepayment_skonto sets it on a draft with a history
--    entry. It leaves the draft's version alone, so an editor with unsaved
--    lines saves them afterwards; the issue confirms the Skonto the office
--    saw, and the guard refuses a Skonto the office removed meanwhile.
-- 2. invoice_allowances: what an issued Schlussrechnung took off, one row per
--    VAT rate: the percentage, the whole work's net of that rate before the
--    instalments are deducted, the amount and the reason. The server picks
--    the tier from E2a's terms (lib/offers/reads.ts) and computes every
--    amount with the invoice core; issue_final_invoice_with_allowances
--    copies them in the call that takes the number. They never change and
--    stand only beside an issued invoice.
-- 3. guard_final_invoice, as in 20270901100000, and with its allowances:
--    none while the office removed the Skonto; one percentage; one row for
--    each rate whose work net is not zero, on exactly that net, its amount
--    that net times the percentage rounded half away from zero; only beside
--    a deducted Anzahlungsrechnung. The totals are the work's lines less the
--    allowances less the deductions, the VAT per rate computed on the reduced
--    net, less the deducted VAT. Refusal: invoice_skonto_moved.
-- 4. get_invoice_with_billing_positions answers the removal and the
--    allowances (a Stornorechnung's: those of the invoice it cancels).
--
-- The guard checks VAT and the allowance with the core's half-away-from-zero
-- rule (PostgreSQL's numeric round); lib/invoicing/final-invoice.property.test.ts
-- pins that rule to the core.
--
-- Expand-only: a column with a constant default, a new table, new functions
-- and triggers, issue_final_invoice_with_allowances beside an unchanged
-- issue_final_invoice (the previous release calls that one, which issues
-- without an allowance), guard_final_invoice
-- and get_invoice_with_billing_positions replaced with their signatures (the
-- reader answers two keys more).
-- Not rollback-safe for an issued Schlussrechnung with a Skonto (accepted
-- residual, as for W1b's Schlussrechnung): the previous release reads no
-- allowance, so until the release returns its page shows the remainder
-- without the Skonto, and its Storno and „Beleg erstellen“ fail closed on
-- invoice_totals_mismatch. Its stored amounts and filed original stay right.
--
-- Prevention: Tier 1 (the checks, the guards, no client grant), Tier 2
-- supabase/tests/invoice_final_skonto.sql.

-- 1. The office's removal.
alter table public.invoices add column prepayment_skonto_removed boolean not null default false;

-- 2. The allowances, frozen at issue.
create table public.invoice_allowances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  tax_category text not null,
  tax_rate_basis_points integer not null,
  percent_basis_points integer not null,
  basis_cents bigint not null,
  amount_cents bigint not null,
  reason_code text not null,
  reason text not null,
  constraint invoice_allowances_invoice_fk foreign key (invoice_id, organization_id)
    references public.invoices (id, organization_id) on delete cascade,
  constraint invoice_allowances_rate_unique unique (invoice_id, tax_category, tax_rate_basis_points),
  constraint invoice_allowances_tax_check check (
    (tax_category = 'S' and tax_rate_basis_points between 1 and 9999)
    or (tax_category = 'Z' and tax_rate_basis_points = 0)
  ),
  constraint invoice_allowances_percent_check check (percent_basis_points between 1 and 10000),
  constraint invoice_allowances_reason_check check (reason_code = '95' and reason = 'Skonto für Anzahlung')
);
create index invoice_allowances_invoice_idx on public.invoice_allowances (invoice_id, organization_id);
create index invoice_allowances_organization_id_fk_idx on public.invoice_allowances (organization_id);

-- The server reads and writes them; no session reads them.
alter table public.invoice_allowances enable row level security;
revoke all on table public.invoice_allowances from public, anon, authenticated, service_role;
grant select, insert on table public.invoice_allowances to service_role;

-- Written onto a Schlussrechnung draft only, never changed, removed only with the organization.
create function app_private.guard_invoice_allowance()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    -- The share lock waits for an issue in flight, as for a deduction.
    perform 1 from public.invoices invoice
    where invoice.id = new.invoice_id and invoice.organization_id = new.organization_id
      and invoice.kind = 'schlussrechnung' and invoice.status = 'entwurf' and invoice.cancels_invoice_id is null
    for share;
    if found then
      return new;
    end if;
  elsif tg_op = 'DELETE' and not exists (
    select 1 from public.organizations organization where organization.id = old.organization_id
  ) then
    return old;
  end if;
  raise exception 'invoice_issued';
end;
$$;
revoke all on function app_private.guard_invoice_allowance() from public, anon, authenticated, service_role;
create trigger guard_invoice_allowance before insert or update or delete on public.invoice_allowances
  for each row execute function app_private.guard_invoice_allowance();

-- At commit an allowance stands only beside its issued Schlussrechnung. Refusal: invoice_skonto_moved.
create function app_private.check_invoice_allowance_issued()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_status text;
begin
  -- The invoice row under a share lock, so its status cannot change while this commit decides.
  select invoice.status into v_status
  from public.invoices invoice
  where invoice.id = new.invoice_id and invoice.organization_id = new.organization_id
  for share;
  if v_status is null or v_status = 'entwurf' then
    raise exception 'invoice_skonto_moved';
  end if;
  return null;
end;
$$;
revoke all on function app_private.check_invoice_allowance_issued() from public, anon, authenticated, service_role;
create constraint trigger invoice_allowance_issued after insert on public.invoice_allowances
  deferrable initially deferred
  for each row execute function app_private.check_invoice_allowance_issued();

-- 3. As in 20270901100000_deduct_every_instalment_in_a_schlussrechnung.sql, with the allowances. Refusals:
-- invoice_deducted, invoice_final_issued, invoice_deductions_exceeded, invoice_deductions_moved,
-- invoice_skonto_moved, invoice_final_negative.
create or replace function app_private.guard_final_invoice()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_copied boolean;
  v_allowed boolean;
  v_cancelled uuid := case
    when tg_op = 'INSERT' then new.cancels_invoice_id
    when old.status = 'entwurf' and new.status <> 'entwurf' then new.cancels_invoice_id
    when old.status = 'ausgestellt' and new.status = 'storniert' then new.id
  end;
begin
  if tg_op = 'UPDATE' and (v_cancelled is not null or (old.status = 'entwurf' and new.status <> 'entwurf'))
    and new.kind <> 'rechnung'
  then
    perform 1 from public.invoice_settings settings where settings.organization_id = new.organization_id for update;
  end if;
  if v_cancelled is not null then
    if exists (
      select 1 from public.invoice_deductions deduction
      join public.invoices final
        on final.id = deduction.invoice_id and final.organization_id = deduction.organization_id
        and final.status = 'ausgestellt'
      where deduction.organization_id = new.organization_id and deduction.deducted_invoice_id = v_cancelled
    ) then
      raise exception 'invoice_deducted';
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' or not (old.status = 'entwurf' and new.status <> 'entwurf') or new.kind = 'rechnung' then
    return new;
  end if;
  if exists (
    select 1 from public.invoices final
    where final.organization_id = new.organization_id and final.id <> new.id
      and final.kind = 'schlussrechnung' and final.status = 'ausgestellt' and final.cancels_invoice_id is null
      and (final.job_id = new.job_id or final.project_id = new.project_id)
  ) then
    raise exception 'invoice_final_issued';
  end if;
  if new.kind <> 'schlussrechnung' then
    return new;
  end if;
  if (select count(*) from public.invoices instalment
      where instalment.organization_id = new.organization_id and instalment.client_id = new.client_id
        and instalment.recipient_client_id = new.recipient_client_id
        and instalment.kind in ('anzahlungsrechnung', 'abschlagsrechnung')
        and instalment.status = 'ausgestellt' and instalment.cancels_invoice_id is null
        and (instalment.job_id = new.job_id or instalment.project_id = new.project_id)) > 100
  then
    raise exception 'invoice_deductions_exceeded';
  end if;
  -- The allowances: one percentage, on each rate's whole work net, rounded half away from zero once per
  -- rate, beside a deducted Anzahlungsrechnung, and none while the office removed the Skonto.
  with work_rates as (
    select line.tax_category, line.tax_rate_basis_points, sum(line.net_cents) as net_cents
    from public.invoice_lines line
    where line.invoice_id = new.id and line.organization_id = new.organization_id
    group by line.tax_category, line.tax_rate_basis_points
  ), allowances as (
    select allowance.tax_category, allowance.tax_rate_basis_points, allowance.percent_basis_points,
      allowance.basis_cents, allowance.amount_cents
    from public.invoice_allowances allowance
    where allowance.invoice_id = new.id and allowance.organization_id = new.organization_id
  )
  select not exists (select 1 from allowances) or (
      not new.prepayment_skonto_removed
      and (select count(distinct allowances.percent_basis_points) from allowances) = 1
      and not exists (
        select 1 from allowances
        left join work_rates using (tax_category, tax_rate_basis_points)
        where allowances.basis_cents = 0 or allowances.basis_cents is distinct from work_rates.net_cents
          or allowances.amount_cents
            <> round(allowances.basis_cents::numeric * allowances.percent_basis_points / 10000))
      and not exists (
        select 1 from work_rates
        where work_rates.net_cents <> 0 and not exists (
          select 1 from allowances
          where allowances.tax_category = work_rates.tax_category
            and allowances.tax_rate_basis_points = work_rates.tax_rate_basis_points))
      and exists (
        select 1 from public.invoice_deductions deduction
        where deduction.invoice_id = new.id and deduction.organization_id = new.organization_id
          and deduction.kind = 'anzahlungsrechnung'))
  into v_allowed;
  if not v_allowed then
    raise exception 'invoice_skonto_moved';
  end if;
  -- The copy: per instalment, category and rate its net and VAT as issued; the totals after the allowances
  -- and the deductions. PostgreSQL round(numeric) rounds half away from zero, like the core's taxCentsOf.
  with standing as (
    select instalment.id, instalment.invoice_number, instalment.issue_date, instalment.kind, instalment.tax_cents
    from public.invoices instalment
    where instalment.organization_id = new.organization_id and instalment.client_id = new.client_id
        and instalment.recipient_client_id = new.recipient_client_id
      and instalment.kind in ('anzahlungsrechnung', 'abschlagsrechnung')
      and instalment.status = 'ausgestellt' and instalment.cancels_invoice_id is null
      and (instalment.job_id = new.job_id or instalment.project_id = new.project_id)
  ), expected as (
    select standing.id, standing.invoice_number, standing.issue_date, standing.kind, line.tax_category,
      line.tax_rate_basis_points, sum(line.net_cents) as net_cents,
      round(sum(line.net_cents)::numeric * line.tax_rate_basis_points / 10000) as tax_cents
    from standing
    join public.invoice_lines line on line.invoice_id = standing.id and line.organization_id = new.organization_id
    group by standing.id, standing.invoice_number, standing.issue_date, standing.kind, line.tax_category,
      line.tax_rate_basis_points
  ), copied as (
    select deduction.deducted_invoice_id, deduction.invoice_number, deduction.issue_date, deduction.kind,
      deduction.tax_category, deduction.tax_rate_basis_points, deduction.net_cents, deduction.tax_cents
    from public.invoice_deductions deduction
    where deduction.invoice_id = new.id and deduction.organization_id = new.organization_id
  ), work_rates as (
    select line.tax_category, line.tax_rate_basis_points,
      sum(line.net_cents) - coalesce(max(allowance.amount_cents), 0) as net_cents
    from public.invoice_lines line
    left join public.invoice_allowances allowance
      on allowance.invoice_id = new.id and allowance.organization_id = new.organization_id
      and allowance.tax_category = line.tax_category and allowance.tax_rate_basis_points = line.tax_rate_basis_points
    where line.invoice_id = new.id and line.organization_id = new.organization_id
    group by line.tax_category, line.tax_rate_basis_points
  )
  select not exists (
      select * from expected
      except select deducted_invoice_id, invoice_number, issue_date, kind, tax_category, tax_rate_basis_points,
        net_cents, tax_cents from copied)
    and not exists (
      select deducted_invoice_id, invoice_number, issue_date, kind, tax_category, tax_rate_basis_points,
        net_cents, tax_cents
      from copied except select * from expected)
    and not exists (
      select 1 from standing
      where standing.tax_cents is distinct from (
        select sum(copied.tax_cents) from copied where copied.deducted_invoice_id = standing.id))
    and new.line_net_cents = (select coalesce(sum(work_rates.net_cents), 0) from work_rates)
      - (select coalesce(sum(copied.net_cents), 0) from copied)
    and new.tax_cents = (
        select coalesce(sum(round(work_rates.net_cents::numeric * work_rates.tax_rate_basis_points / 10000)), 0)
        from work_rates)
      - (select coalesce(sum(copied.tax_cents), 0) from copied)
    and new.gross_cents = new.line_net_cents + new.tax_cents
  into v_copied;
  if not v_copied then
    raise exception 'invoice_deductions_moved';
  end if;
  if new.gross_cents < 0 then
    raise exception 'invoice_final_negative';
  end if;
  return new;
end;
$$;

-- 2. Issues a Schlussrechnung draft with its allowances (p_allowances: per rate taxCategory,
-- taxRateBasisPoints, percentBasisPoints, basisCents, amountCents, reasonCode, reason; empty for none),
-- computed while the office's removal stood as p_prepayment_skonto_removed and from the work's tiers as
-- p_skonto_tiers (null when the work's orders disagree). A removal or its undo since then, under the draft's
-- lock, and other tiers since then, under the work's lock that an offer's conversion takes, are refused
-- (invoice_skonto_moved). So is a percentage other than the one those tiers give: the highest tier whose
-- share of the whole work's net the deducted Anzahlungsrechnungen reach, compared exactly
-- (lib/invoices/prepayment-skonto.ts; prepayment-skonto.property.test.ts holds the rule), and none when the
-- office removed it. The work is locked before the draft, in the order a deleted work clears a draft's
-- reference. Then it copies the deductions and issues through issue_final_invoice of 20270901100000, all in
-- one transaction, whose issue_invoice (20271204110001) takes the organization's lock, then the
-- Schlussrechnung kind's series, and numbers from that series; guard_final_invoice refuses allowances that
-- are not the work's, under the organization's lock the issue already holds. The claim ties
-- the key to the full request. A matching retry answers the first issue. Refusals include
-- invalid_input, attempt_changed and those of issue_invoice and guard_final_invoice.
create function public.issue_final_invoice_with_allowances(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_snapshot jsonb,
  p_expected_number text,
  p_expected_issue_date date,
  p_deductions jsonb,
  p_totals jsonb,
  p_allowances jsonb,
  p_prepayment_skonto_removed boolean,
  p_skonto_tiers jsonb,
  p_original_document_id uuid default null,
  p_original_storage_path text default null,
  p_original_file_name text default null,
  p_original_size_bytes bigint default null,
  p_original_content_hash text default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_first_attempt boolean;
  v_invoice public.invoices;
  v_job_id uuid;
  v_project_id uuid;
  v_tiers jsonb;
  v_work_net bigint;
  v_prepaid bigint;
  v_percent integer;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or jsonb_typeof(p_allowances) is distinct from 'array' or p_prepayment_skonto_removed is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'issue_final_invoice_with_allowances', jsonb_build_object(
      'invoiceId', p_invoice_id, 'expectedVersion', p_expected_version, 'snapshot', p_snapshot,
      'expectedNumber', p_expected_number, 'expectedIssueDate', p_expected_issue_date,
      'deductions', p_deductions, 'totals', p_totals, 'allowances', p_allowances,
      'prepaymentSkontoRemoved', p_prepayment_skonto_removed, 'skontoTiers', p_skonto_tiers,
      'originalDocumentId', p_original_document_id, 'originalStoragePath', p_original_storage_path,
      'originalFileName', p_original_file_name, 'originalSizeBytes', p_original_size_bytes,
      'originalContentHash', p_original_content_hash));
  if v_first_attempt then
    -- Older invoice functions use this lock and ledger. Refuse a key they already used.
    if (app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key)).id is not null then
      raise exception 'attempt_changed';
    end if;
    -- The work's row first, held against a conversion that adds an order, then the draft's.
    select invoice.job_id, invoice.project_id into v_job_id, v_project_id from public.invoices invoice
    where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id;
    perform 1 from public.jobs job where job.id = v_job_id and job.organization_id = p_organization_id for share;
    perform 1 from public.projects project
    where project.id = v_project_id and project.organization_id = p_organization_id for share;
    v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
    if v_invoice.kind <> 'schlussrechnung' or v_invoice.cancels_invoice_id is not null then
      raise exception 'invalid_input';
    end if;
    if v_invoice.prepayment_skonto_removed <> p_prepayment_skonto_removed
      or v_invoice.job_id is distinct from v_job_id or v_invoice.project_id is distinct from v_project_id
    then
      raise exception 'invoice_skonto_moved';
    end if;
    -- The work's tiers as get_work_skonto_terms answers them: one agreed list, [] without orders or work,
    -- null when orders differ.
    select case when count(distinct terms.value -> 'tiers') > 1 then null
        else coalesce((array_agg(terms.value -> 'tiers'))[1], '[]'::jsonb) end
    into v_tiers
    from jsonb_array_elements(coalesce(public.get_work_skonto_terms(p_organization_id,
      case when v_invoice.job_id is not null then 'job' else 'project' end,
      coalesce(v_invoice.job_id, v_invoice.project_id)) -> 'orders', '[]'::jsonb)) terms;
    if v_tiers is distinct from p_skonto_tiers then
      raise exception 'invoice_skonto_moved';
    end if;
    -- The percentage they give; guard_final_invoice checks each allowance's base and amount.
    select coalesce(sum(line.net_cents), 0) into v_work_net from public.invoice_lines line
    where line.invoice_id = v_invoice.id and line.organization_id = p_organization_id;
    select coalesce(sum(entry."netCents"), 0) into v_prepaid
    from jsonb_to_recordset(p_deductions) as entry("invoiceId" uuid, "netCents" bigint)
    -- Only rows the copy takes: an issued instalment, as guard_final_invoice then holds them to the standing ones.
    join public.invoices instalment
      on instalment.id = entry."invoiceId" and instalment.organization_id = p_organization_id
      and instalment.kind = 'anzahlungsrechnung' and instalment.status <> 'entwurf';
    select (tier.value ->> 'skontoBasisPoints')::integer into v_percent
    from jsonb_array_elements(case
        when v_invoice.prepayment_skonto_removed or v_work_net <= 0 or v_prepaid <= 0 then '[]'::jsonb
        else coalesce(v_tiers, '[]'::jsonb) end) with ordinality as tier(value, position)
    where v_prepaid::numeric * 10000 >= (tier.value ->> 'prepaymentShareBasisPoints')::numeric * v_work_net
    order by tier.position desc
    limit 1;
    if (v_percent is not null and jsonb_array_length(p_allowances) = 0) or exists (
      select 1 from jsonb_array_elements(p_allowances) allowance
      where (allowance ->> 'percentBasisPoints')::integer is distinct from v_percent)
    then
      raise exception 'invoice_skonto_moved';
    end if;
    insert into public.invoice_allowances (
      organization_id, invoice_id, tax_category, tax_rate_basis_points, percent_basis_points, basis_cents,
      amount_cents, reason_code, reason
    )
    select p_organization_id, v_invoice.id, entry."taxCategory", entry."taxRateBasisPoints",
      entry."percentBasisPoints", entry."basisCents", entry."amountCents", entry."reasonCode", entry.reason
    from jsonb_to_recordset(p_allowances) as entry(
      "taxCategory" text, "taxRateBasisPoints" integer, "percentBasisPoints" integer, "basisCents" bigint,
      "amountCents" bigint, "reasonCode" text, reason text);
  end if;
  -- Freeze whether the original was filed at issue. A replay returns the original ID from the claim
  -- even if another transaction filed it later.
  return public.issue_final_invoice(p_actor_id, p_organization_id, p_invoice_id, p_expected_version,
    p_attempt_key, p_snapshot || jsonb_build_object('originalFiledAtIssue', p_original_document_id is not null),
    p_expected_number, p_expected_issue_date, p_deductions, p_totals,
    p_original_document_id, p_original_storage_path, p_original_file_name, p_original_size_bytes,
    p_original_content_hash) || jsonb_build_object('originalDocumentId', p_original_document_id);
end;
$$;
revoke all on function public.issue_final_invoice_with_allowances(
  uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text, text, bigint,
  text
) from public, anon, authenticated;
grant execute on function public.issue_final_invoice_with_allowances(
  uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text, text, bigint,
  text
) to service_role;

-- 1. Removes the Skonto from a Schlussrechnung draft, or takes it back, and writes a history entry at the
-- draft's version, which it leaves as it is. A retry of the same press answers again. Refusals: invalid_input
-- (not a Schlussrechnung draft), attempt_changed, not_authorized, invoice_not_found, invoice_not_draft.
create function public.set_invoice_prepayment_skonto(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_attempt_key uuid,
  p_removed boolean
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_first_attempt boolean;
  v_invoice public.invoices;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_attempt_key is null
    or p_removed is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'set_invoice_prepayment_skonto', jsonb_build_object('invoiceId', p_invoice_id, 'removed', p_removed));
  if not v_first_attempt then return; end if;
  if (app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key)).id is not null then
    raise exception 'attempt_changed';
  end if;
  select * into v_invoice from public.invoices invoice
  where invoice.organization_id = p_organization_id and invoice.id = p_invoice_id
  for update;
  if not found then raise exception 'invoice_not_found'; end if;
  if v_invoice.status <> 'entwurf' then raise exception 'invoice_not_draft'; end if;
  if v_invoice.kind <> 'schlussrechnung' or v_invoice.cancels_invoice_id is not null then
    raise exception 'invalid_input';
  end if;
  update public.invoices invoice set
    prepayment_skonto_removed = p_removed,
    updated_by = p_actor_id,
    updated_at = now()
  where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_invoice.id, 'saved', 'entwurf', v_invoice.version,
    jsonb_build_object('prepaymentSkontoRemoved', p_removed), p_actor_id, p_attempt_key
  );
end;
$$;
revoke all on function public.set_invoice_prepayment_skonto(uuid, uuid, uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.set_invoice_prepayment_skonto(uuid, uuid, uuid, uuid, boolean)
  to service_role;

-- 4. As in 20271003100000_draft_an_invoice_from_a_billing_step.sql, with the Skonto's removal and the
-- allowances: the invoice's own, a Stornorechnung's those of the invoice it cancels.
create or replace function public.get_invoice_with_billing_positions(p_organization_id uuid, p_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select detail.answer || jsonb_build_object('lineSources', coalesce((
    select jsonb_agg(case
        when position.id is not null then jsonb_build_object('kind', 'billing_position', 'id', position.id,
          'number', step.number::text, 'name', position.name, 'archived', false)
        else detail.answer -> 'lineSources' -> (line.ordinal - 1)::integer
      end order by line.ordinal)
    from (
      select own.billing_position_id, row_number() over (order by own.position) as ordinal
      from public.invoice_lines own
      where own.invoice_id = p_invoice_id and own.organization_id = p_organization_id
    ) line
    left join public.billing_step_positions position
      on position.id = line.billing_position_id and position.organization_id = p_organization_id
    left join public.billing_steps step on step.id = position.step_id and step.organization_id = p_organization_id
  ), '[]'),
  'prepaymentSkontoRemoved', invoice.prepayment_skonto_removed,
  'allowances', coalesce((
    select jsonb_agg(jsonb_build_object(
        'taxRateBasisPoints', allowance.tax_rate_basis_points,
        'percentBasisPoints', allowance.percent_basis_points,
        'basisCents', allowance.basis_cents,
        'amountCents', allowance.amount_cents
      ) order by allowance.tax_rate_basis_points desc)
    from public.invoice_allowances allowance
    where allowance.organization_id = p_organization_id
      and allowance.invoice_id = coalesce(invoice.cancels_invoice_id, invoice.id)
  ), '[]'))
  from (select public.get_invoice_with_line_sources(p_organization_id, p_invoice_id) as answer) detail
  join public.invoices invoice on invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
  where detail.answer is not null;
$$;
