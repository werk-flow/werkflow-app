-- Admin and Büro issue a Schlussrechnung for an Auftrag or Projekt: it states
-- the whole work and deducts each issued, uncancelled Anzahlungs- and
-- Abschlagsrechnung of that work with its VAT, so nothing is billed twice
-- (werk-flow/werkflow-planning#649, E2c W1b).
--
-- 1. invoices.kind takes 'schlussrechnung'. Like an instalment it names exactly
--    one Auftrag or Projekt (guard_invoice_kind already asks it of every kind
--    but a plain Rechnung).
-- 2. invoice_deductions: what an issued Schlussrechnung deducts, one row per
--    instalment and VAT rate: the instalment's number, Rechnungsdatum and kind,
--    and its net and VAT of that rate as issued. issue_final_invoice writes them
--    in the call that takes the number; they never change and stand only beside
--    an issued invoice.
-- 3. guard_final_invoice, under the series' row lock that every issue and
--    cancel takes first, so two of them never interleave:
--    a. a Schlussrechnung is issued only with the deductions of exactly every
--       issued, uncancelled instalment of its work, its customer and its
--       Rechnungsempfänger (an instalment billed to an earlier customer or
--       addressed to an earlier recipient is not this buyer's prepayment),
--       each rate's net the sum of
--       that instalment's lines and its VAT the instalment's VAT, its own net
--       its lines less the deducted net, nothing negative due, and no other
--       Schlussrechnung of the work standing;
--    b. no instalment is issued for a work whose Schlussrechnung stands;
--    c. no instalment that a standing Schlussrechnung deducts is cancelled:
--       checked when its Stornorechnung is inserted and issues, and when the
--       instalment turns Storniert.
--    Cancelling the Schlussrechnung frees its instalments for a new one.
-- 4. At most one uncancelled Schlussrechnung per work, also as unique indexes.
-- 5. create_invoice takes the new kind; issue_final_invoice copies the
--    deductions, sets the totals after them and issues in one call.
-- 6. get_invoice_with_line_sources: an instalment's list leaves the
--    Schlussrechnung out; a Schlussrechnung answers its frozen deductions (its
--    Stornorechnung those of the invoice it cancels), its draft what the work's
--    instalments give now: per rate the net, and each instalment's VAT, which
--    the server splits by rate with the invoice core.
-- 7. invoice_settling_job: the one rule E11 reads for a settled visit job.
--
-- The server computes every amount with the invoice core (lib/invoicing/):
-- the VAT of a deduction is the instalment's as issued, the Schlussrechnung's
-- VAT per rate the whole work's less the instalments', so the printed figures
-- and the e-invoice agree to the cent. The guard checks VAT with the same
-- per-category-and-rate, half-away-from-zero rule; final-invoice.property.test.ts
-- pins its numeric round(sum(net_cents) * rate / 10000) to the core.
--
-- Expand-only: a wider kind check, two partial unique indexes on rows no
-- release writes yet, a new table, new functions and triggers, create_invoice
-- and the reader replaced with their signatures. Not rollback-safe for a
-- Schlussrechnung: the previous release refuses the kind it does not know when
-- it reads one (migration rule 6), so after a rollback the invoice list and
-- that invoice's page fail to load until the release returns.
--
-- Prevention: Tier 1 (the check, the indexes, the guards), Tier 2
-- supabase/tests/invoice_final.sql.

-- 1. The kind.
-- @destructive: after release f5a7807b: the wider check replaces the narrower one; no release writes the new value
alter table public.invoices drop constraint invoices_kind_check;
-- @destructive: after release f5a7807b: the check binds only invoices.kind, whose values every release meets
alter table public.invoices add constraint invoices_kind_check
  check (kind in ('rechnung', 'anzahlungsrechnung', 'abschlagsrechnung', 'schlussrechnung')) not valid;

-- 4. One standing Schlussrechnung per work. Its Stornorechnung and a corrected one's draft are not standing.
-- @destructive: after release f5a7807b: binds only Schlussrechnungen, which no earlier release writes
create unique index invoices_one_final_per_job on public.invoices (job_id)
  where kind = 'schlussrechnung' and status = 'ausgestellt' and cancels_invoice_id is null and job_id is not null;
-- @destructive: after release f5a7807b: binds only Schlussrechnungen, which no earlier release writes
create unique index invoices_one_final_per_project on public.invoices (project_id)
  where kind = 'schlussrechnung' and status = 'ausgestellt' and cancels_invoice_id is null
    and project_id is not null;

-- 2. The deductions, frozen at issue.
create table public.invoice_deductions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  deducted_invoice_id uuid not null,
  invoice_number text not null,
  issue_date date not null,
  kind text not null,
  tax_category text not null,
  tax_rate_basis_points integer not null,
  net_cents bigint not null,
  tax_cents bigint not null,
  constraint invoice_deductions_invoice_fk foreign key (invoice_id, organization_id)
    references public.invoices (id, organization_id) on delete cascade,
  constraint invoice_deductions_deducted_fk foreign key (deducted_invoice_id, organization_id)
    references public.invoices (id, organization_id),
  constraint invoice_deductions_rate_unique unique (invoice_id, deducted_invoice_id, tax_category, tax_rate_basis_points),
  constraint invoice_deductions_kind_check check (kind in ('anzahlungsrechnung', 'abschlagsrechnung')),
  constraint invoice_deductions_tax_check check (
    (tax_category = 'S' and tax_rate_basis_points between 1 and 9999)
    or (tax_category = 'Z' and tax_rate_basis_points = 0)
  )
);
create index invoice_deductions_invoice_idx on public.invoice_deductions (invoice_id, organization_id);
create index invoice_deductions_deducted_idx on public.invoice_deductions (deducted_invoice_id, organization_id);
create index invoice_deductions_organization_id_fk_idx on public.invoice_deductions (organization_id);

-- The server reads and writes them; no session reads them.
alter table public.invoice_deductions enable row level security;
revoke all on table public.invoice_deductions from public, anon, authenticated, service_role;
grant select, insert on table public.invoice_deductions to service_role;

-- Written onto a Schlussrechnung draft only, never changed, removed only with the organization.
create function app_private.guard_invoice_deduction()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    -- The share lock waits for an issue in flight, as for an invoice's lines.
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
revoke all on function app_private.guard_invoice_deduction() from public, anon, authenticated, service_role;
create trigger guard_invoice_deduction before insert or update or delete on public.invoice_deductions
  for each row execute function app_private.guard_invoice_deduction();

-- At commit a deduction stands only beside its issued Schlussrechnung. Refusal: invoice_deductions_moved.
create function app_private.check_invoice_deduction_issued()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if not exists (
    select 1 from public.invoices invoice
    where invoice.id = new.invoice_id and invoice.organization_id = new.organization_id
      and invoice.status <> 'entwurf'
  ) then
    raise exception 'invoice_deductions_moved';
  end if;
  return null;
end;
$$;
revoke all on function app_private.check_invoice_deduction_issued() from public, anon, authenticated, service_role;
create constraint trigger invoice_deduction_issued after insert on public.invoice_deductions
  deferrable initially deferred
  for each row execute function app_private.check_invoice_deduction_issued();

-- 3. The guards. Refusals: invoice_deducted, invoice_final_issued, invoice_deductions_exceeded,
-- invoice_deductions_moved, invoice_final_negative.
create function app_private.guard_final_invoice()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_copied boolean;
  -- c. The instalment a change would cancel: a Stornorechnung's at its insert and its issue, and the
  -- instalment itself when it turns Storniert, which covers any order of writes in one transaction.
  v_cancelled uuid := case
    when tg_op = 'INSERT' then new.cancels_invoice_id
    when old.status = 'entwurf' and new.status <> 'entwurf' then new.cancels_invoice_id
    when old.status = 'ausgestellt' and new.status = 'storniert' then new.id
  end;
begin
  if tg_op = 'UPDATE' and (v_cancelled is not null or (old.status = 'entwurf' and new.status <> 'entwurf'))
    and new.kind <> 'rechnung'
  then
    -- The series' row lock, which every issue and cancel takes before it changes an invoice.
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
  -- b. An instalment, and a. a second Schlussrechnung, while one of the work stands.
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
  -- At most 100 instalments, as the server deducts and the reader answers them.
  if (select count(*) from public.invoices instalment
      where instalment.organization_id = new.organization_id and instalment.client_id = new.client_id
        and instalment.recipient_client_id = new.recipient_client_id
        and instalment.kind in ('anzahlungsrechnung', 'abschlagsrechnung')
        and instalment.status = 'ausgestellt' and instalment.cancels_invoice_id is null
        and (instalment.job_id = new.job_id or instalment.project_id = new.project_id)) > 100
  then
    raise exception 'invoice_deductions_exceeded';
  end if;
  -- a. The copy: per instalment, category and rate its net and VAT as issued.
  -- PostgreSQL round(numeric) rounds half away from zero, like the core's taxCentsOf.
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
    select line.tax_category, line.tax_rate_basis_points, sum(line.net_cents) as net_cents,
      round(sum(line.net_cents)::numeric * line.tax_rate_basis_points / 10000) as tax_cents
    from public.invoice_lines line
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
    and new.tax_cents = (select coalesce(sum(work_rates.tax_cents), 0) from work_rates)
      - (select coalesce(sum(copied.tax_cents), 0) from copied)
    and new.gross_cents = new.line_net_cents + new.tax_cents
  into v_copied;
  if not v_copied then
    raise exception 'invoice_deductions_moved';
  end if;
  -- Its Stornorechnung would ask the customer to pay, and cancel_invoice refuses a negative total.
  if new.gross_cents < 0 then
    raise exception 'invoice_final_negative';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_final_invoice() from public, anon, authenticated, service_role;
create trigger guard_final_invoice before insert or update on public.invoices
  for each row execute function app_private.guard_final_invoice();

-- 5. A draft of a kind. As in 20270901090000_issue_anzahlungs_and_abschlagsrechnungen_for_work.sql, and the
-- Schlussrechnung.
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
  v_invoice_id uuid;
  v_settings public.invoice_settings;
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

  select * into v_settings from public.invoice_settings settings
  where settings.organization_id = p_organization_id;

  insert into public.invoices (
    organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id, kind,
    payment_due_days, discount_days, discount_basis_points, created_by, updated_by
  ) values (
    p_organization_id, p_client_id,
    case when v_parties.client_id = p_client_id then v_parties.recipient_client_id else p_client_id end,
    case when p_work_kind = 'job' then p_work_id end,
    case when p_work_kind = 'project' then p_work_id end,
    case when p_work_kind = 'service_case' then p_work_id end,
    p_kind,
    coalesce(v_settings.payment_due_days, 14), v_settings.discount_days, v_settings.discount_basis_points,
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

-- Issues a Schlussrechnung draft: copies the deductions the server checked (p_deductions: per instalment and
-- rate invoiceId, taxCategory, taxRateBasisPoints, netCents, taxCents), takes the instalment's number, date and
-- kind from its row, sets the totals after the deductions (p_totals: lineNetCents, taxCents, grossCents), then
-- issues it through issue_invoice, all in one transaction; guard_final_invoice refuses a copy that is not the
-- work's. A retry of the same press: issue_invoice answers it with its first issue. Refusals: invalid_input
-- (not a Schlussrechnung), those of issue_invoice and of guard_final_invoice.
create function public.issue_final_invoice(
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
  v_invoice public.invoices;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or jsonb_typeof(p_deductions) is distinct from 'array' or jsonb_typeof(p_totals) is distinct from 'object'
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if (app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key)).id is null then
    v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
    if v_invoice.kind <> 'schlussrechnung' or v_invoice.cancels_invoice_id is not null then
      raise exception 'invalid_input';
    end if;
    -- An id of no instalment of the organization copies nothing, and the guard finds the copy short.
    insert into public.invoice_deductions (
      organization_id, invoice_id, deducted_invoice_id, invoice_number, issue_date, kind, tax_category,
      tax_rate_basis_points, net_cents, tax_cents
    )
    select p_organization_id, v_invoice.id, instalment.id, instalment.invoice_number, instalment.issue_date,
      instalment.kind, entry."taxCategory", entry."taxRateBasisPoints", entry."netCents", entry."taxCents"
    from jsonb_to_recordset(p_deductions) as entry(
      "invoiceId" uuid, "taxCategory" text, "taxRateBasisPoints" integer, "netCents" bigint, "taxCents" bigint)
    join public.invoices instalment
      on instalment.id = entry."invoiceId" and instalment.organization_id = p_organization_id
      and instalment.status <> 'entwurf';
    update public.invoices invoice set
      line_net_cents = (p_totals ->> 'lineNetCents')::bigint,
      tax_cents = (p_totals ->> 'taxCents')::bigint,
      gross_cents = (p_totals ->> 'grossCents')::bigint
    where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id;
  end if;
  return public.issue_invoice(p_actor_id, p_organization_id, p_invoice_id, p_expected_version, p_attempt_key,
    p_snapshot, p_expected_number, p_expected_issue_date, p_original_document_id, p_original_storage_path,
    p_original_file_name, p_original_size_bytes, p_original_content_hash);
end;
$$;
revoke all on function public.issue_final_invoice(
  uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, uuid, text, text, bigint, text
) from public, anon, authenticated;
grant execute on function public.issue_final_invoice(
  uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, uuid, text, text, bigint, text
) to service_role;

-- 6. As in 20270901090000_issue_anzahlungs_and_abschlagsrechnungen_for_work.sql, with the instalments of an
-- instalment only, and a Schlussrechnung's deductions and instalments for another buyer.
create or replace function public.get_invoice_with_line_sources(p_organization_id uuid, p_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with own as (
    select invoice.kind, invoice.status, invoice.client_id, invoice.recipient_client_id, invoice.job_id,
      invoice.project_id,
      invoice.cancels_invoice_id
    from public.invoices invoice
    where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
  ),
  -- The issued instalments of the same work, for an instalment only.
  instalments as materialized (
    select instalment.* from public.invoices instalment, own
    where own.kind in ('anzahlungsrechnung', 'abschlagsrechnung') and instalment.organization_id = p_organization_id
      and instalment.kind in ('anzahlungsrechnung', 'abschlagsrechnung') and instalment.status <> 'entwurf'
      and instalment.cancels_invoice_id is null
      and (instalment.job_id = own.job_id or instalment.project_id = own.project_id)
  ),
  -- What a Schlussrechnung draft would deduct now: the work's issued, uncancelled instalments of its customer and
  -- Rechnungsempfänger.
  deductible as materialized (
    select instalment.* from public.invoices instalment, own
    where own.kind = 'schlussrechnung' and own.status = 'entwurf' and instalment.organization_id = p_organization_id
      and instalment.client_id = own.client_id and instalment.recipient_client_id = own.recipient_client_id
      and instalment.kind in ('anzahlungsrechnung', 'abschlagsrechnung') and instalment.status = 'ausgestellt'
      and instalment.cancels_invoice_id is null
      and (instalment.job_id = own.job_id or instalment.project_id = own.project_id)
  ),
  -- The same work's standing instalments for another customer or Rechnungsempfänger stay visible on the
  -- draft, without moving their VAT between buyers.
  non_deductible as materialized (
    select instalment.* from public.invoices instalment, own
    where own.kind = 'schlussrechnung' and own.status = 'entwurf' and instalment.organization_id = p_organization_id
      and (instalment.client_id <> own.client_id or instalment.recipient_client_id <> own.recipient_client_id)
      and instalment.kind in ('anzahlungsrechnung', 'abschlagsrechnung') and instalment.status = 'ausgestellt'
      and instalment.cancels_invoice_id is null
      and (instalment.job_id = own.job_id or instalment.project_id = own.project_id)
  )
  select invoice.answer || jsonb_build_object('lineSources', coalesce((
    select jsonb_agg(case
        when leistung.id is not null then jsonb_build_object('kind', 'leistung', 'id', leistung.id,
          'number', leistung.leistung_number, 'name', leistung.name,
          'archived', leistung.archived_at is not null)
        when item.id is not null then jsonb_build_object('kind', 'article', 'id', item.id,
          'number', item.internal_sku, 'name', item.name, 'archived', not item.is_active)
      end order by line.position)
    from public.invoice_lines line
    left join public.leistungen leistung
      on leistung.id = line.leistung_id and leistung.organization_id = p_organization_id
    left join public.inventory_items item
      on item.id = line.item_id and item.organization_id = p_organization_id
    where line.invoice_id = p_invoice_id and line.organization_id = p_organization_id
  ), '[]'),
  'kind', own.kind,
  -- Oldest first, up to 200, and how many there are, so the page names the ones it leaves out.
  'instalmentCount', (select count(*) from instalments),
  'instalments', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', page.id,
        'invoiceNumber', page.invoice_number,
        'issueDate', page.issue_date,
        'kind', page.kind,
        'status', page.status,
        'lineNetCents', page.line_net_cents,
        'grossCents', page.gross_cents
      ) order by page.issued_at, page.id)
    from (select * from instalments order by issued_at, id limit 200) page
  ), '[]'),
  -- Issued: as frozen; a Stornorechnung: those of the invoice it cancels. Oldest instalment first.
  'deductions', coalesce((
    select jsonb_agg(jsonb_build_object(
        'invoiceId', deduction.deducted_invoice_id,
        'invoiceNumber', deduction.invoice_number,
        'issueDate', deduction.issue_date,
        'kind', deduction.kind,
        'taxRateBasisPoints', deduction.tax_rate_basis_points,
        'netCents', deduction.net_cents,
        'taxCents', deduction.tax_cents
      ) order by instalment.issued_at, instalment.id, deduction.tax_rate_basis_points desc)
    from public.invoice_deductions deduction
    join public.invoices instalment
      on instalment.id = deduction.deducted_invoice_id and instalment.organization_id = p_organization_id
    where deduction.organization_id = p_organization_id
      and deduction.invoice_id = coalesce(own.cancels_invoice_id, p_invoice_id)
  ), '[]'),
  -- Not deducted: the oldest 100 and how many there are, with the recipient's name as issued.
  'nonDeductibleCount', (select count(*) from non_deductible),
  'nonDeductible', coalesce((
    select jsonb_agg(jsonb_build_object(
        'invoiceNumber', page.invoice_number,
        'kind', page.kind,
        'recipientName', page.issue_snapshot -> 'buyer' ->> 'name'
      ) order by page.issued_at, page.id)
    from (select * from non_deductible order by issued_at, id limit 100) page
  ), '[]'),
  -- A draft: the oldest 100 and how many there are; the server issues none with more.
  'deductibleCount', (select count(*) from deductible),
  'deductible', coalesce((
    select jsonb_agg(jsonb_build_object(
        'invoiceId', page.id,
        'invoiceNumber', page.invoice_number,
        'issueDate', page.issue_date,
        'kind', page.kind,
        'taxCents', page.tax_cents,
        'rates', coalesce((
          select jsonb_agg(jsonb_build_object('taxRateBasisPoints', rate.tax_rate_basis_points,
            'netCents', rate.net_cents) order by rate.tax_rate_basis_points desc)
          from (
            select line.tax_rate_basis_points, sum(line.net_cents) as net_cents from public.invoice_lines line
            where line.invoice_id = page.id and line.organization_id = p_organization_id
            group by line.tax_rate_basis_points
          ) rate
        ), '[]')
      ) order by page.issued_at, page.id)
    from (select * from deductible order by issued_at, id limit 100) page
  ), '[]'))
  from (select public.get_invoice(p_organization_id, p_invoice_id) as answer) invoice, own
  where invoice.answer is not null;
$$;
revoke all on function public.get_invoice_with_line_sources(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_with_line_sources(uuid, uuid) to service_role;

-- 7. The invoice that settles a job for E11 (werk-flow/werkflow-planning#26): an issued, uncancelled plain
-- Rechnung or Schlussrechnung on it, a correction under its own number; the latest of several.
create function app_private.invoice_settling_job(p_organization_id uuid, p_job_id uuid)
returns table (invoice_id uuid, invoice_number text)
language sql
stable
security invoker
set search_path to ''
as $$
  select invoice.id, invoice.invoice_number from public.invoices invoice
  where invoice.organization_id = p_organization_id and invoice.job_id = p_job_id
    and invoice.kind in ('rechnung', 'schlussrechnung') and invoice.status = 'ausgestellt'
    and invoice.cancels_invoice_id is null
  order by invoice.issued_at desc, invoice.id desc
  limit 1;
$$;
revoke all on function app_private.invoice_settling_job(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.invoice_settling_job(uuid, uuid) to service_role;
