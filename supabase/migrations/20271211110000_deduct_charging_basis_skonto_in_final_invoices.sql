-- Older builds keep their order-only terms contract. The current build checks the
-- same work terms as its draft, including a charging basis when it still applies.
-- Both entry points claim their request in the same retry ledger and share the issue transaction.

-- The same request fields bind a retry to the issue each entry point prepared.
create function app_private.final_invoice_issue_request(
  p_invoice_id uuid,
  p_expected_version integer,
  p_snapshot jsonb,
  p_expected_number text,
  p_expected_issue_date date,
  p_deductions jsonb,
  p_totals jsonb,
  p_allowances jsonb,
  p_prepayment_skonto_removed boolean,
  p_skonto_tiers jsonb,
  p_original_document_id uuid,
  p_original_storage_path text,
  p_original_file_name text,
  p_original_size_bytes bigint,
  p_original_content_hash text
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'invoiceId', p_invoice_id, 'expectedVersion', p_expected_version, 'snapshot', p_snapshot,
    'expectedNumber', p_expected_number, 'expectedIssueDate', p_expected_issue_date,
    'deductions', p_deductions, 'totals', p_totals, 'allowances', p_allowances,
    'prepaymentSkontoRemoved', p_prepayment_skonto_removed, 'skontoTiers', p_skonto_tiers,
    'originalDocumentId', p_original_document_id, 'originalStoragePath', p_original_storage_path,
    'originalFileName', p_original_file_name, 'originalSizeBytes', p_original_size_bytes,
    'originalContentHash', p_original_content_hash);
$$;
revoke all on function app_private.final_invoice_issue_request(
  uuid, integer, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text, text, bigint, text
) from public, anon, authenticated;
grant execute on function app_private.final_invoice_issue_request(
  uuid, integer, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text, text, bigint, text
) to service_role;

-- Both entry points call this after locking the actor and claiming the retry key.
create function app_private.issue_final_with_skonto_terms(
  p_include_charging_basis boolean,
  p_first_attempt boolean,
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
  v_invoice public.invoices;
  v_job_id uuid;
  v_project_id uuid;
  v_parent_project_id uuid;
  v_terms jsonb;
  v_tiers jsonb;
  v_work_net bigint;
  v_prepaid bigint;
  v_percent integer;
begin
  if p_first_attempt then
    -- Older invoice functions use this lock and ledger. Refuse a key they already used.
    if (app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key)).id is not null then
      raise exception 'attempt_changed';
    end if;
    -- The work's row first, held against a conversion that adds an order, then the draft's.
    select invoice.job_id, invoice.project_id into v_job_id, v_project_id from public.invoices invoice
    where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id;
    select case when p_include_charging_basis then job.project_id end into v_parent_project_id
    from public.jobs job
    where job.id = v_job_id and job.organization_id = p_organization_id for share;
    perform 1 from public.projects project
    where project.id = v_project_id and project.organization_id = p_organization_id for share;
    if v_parent_project_id is not null then
      -- A parent's order supersedes the job's charging basis. Conversion holds FOR UPDATE.
      -- A customer edit holds NO KEY UPDATE and can wait for this job. KEY SHARE lets it
      -- proceed, and NOWAIT also avoids waiting on a parent deletion that needs the job.
      begin
        perform 1 from public.projects project
        where project.id = v_parent_project_id and project.organization_id = p_organization_id
        for key share nowait;
      exception when lock_not_available then
        raise exception 'invoice_skonto_moved';
      end;
    end if;
    v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
    if v_invoice.kind <> 'schlussrechnung' or v_invoice.cancels_invoice_id is not null then
      raise exception 'invalid_input';
    end if;
    if v_invoice.prepayment_skonto_removed <> p_prepayment_skonto_removed
      or v_invoice.job_id is distinct from v_job_id or v_invoice.project_id is distinct from v_project_id
    then
      raise exception 'invoice_skonto_moved';
    end if;
    -- Same precedence as readWorkSkontoTerms. An order's empty list is authoritative, and
    -- conflicting orders have no agreed list. A charging basis applies only without orders.
    v_terms := public.get_work_skonto_terms(p_organization_id,
      case when v_invoice.job_id is not null then 'job' else 'project' end,
      coalesce(v_invoice.job_id, v_invoice.project_id));
    select case when count(distinct terms.value -> 'tiers') > 1 then null
        else coalesce((array_agg(terms.value -> 'tiers'))[1],
          case when p_include_charging_basis then v_terms #> '{chargingBasis,tiers}' end, '[]'::jsonb)
      end
    into v_tiers
    from jsonb_array_elements(coalesce(v_terms -> 'orders', '[]'::jsonb)) terms;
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
revoke all on function app_private.issue_final_with_skonto_terms(
  boolean, boolean, uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text,
  text, bigint, text
) from public, anon, authenticated;
grant execute on function app_private.issue_final_with_skonto_terms(
  boolean, boolean, uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text,
  text, bigint, text
) to service_role;

create or replace function public.issue_final_invoice_with_allowances(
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
set search_path = ''
as $$
declare
  v_first_attempt boolean;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or jsonb_typeof(p_allowances) is distinct from 'array' or p_prepayment_skonto_removed is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'issue_final_invoice_with_allowances', app_private.final_invoice_issue_request(
      p_invoice_id, p_expected_version, p_snapshot, p_expected_number, p_expected_issue_date,
      p_deductions, p_totals, p_allowances, p_prepayment_skonto_removed, p_skonto_tiers,
      p_original_document_id, p_original_storage_path, p_original_file_name, p_original_size_bytes,
      p_original_content_hash));
  return app_private.issue_final_with_skonto_terms(false, v_first_attempt, p_actor_id, p_organization_id,
    p_invoice_id, p_expected_version, p_attempt_key, p_snapshot, p_expected_number, p_expected_issue_date,
    p_deductions, p_totals, p_allowances, p_prepayment_skonto_removed, p_skonto_tiers, p_original_document_id,
    p_original_storage_path, p_original_file_name, p_original_size_bytes, p_original_content_hash);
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

create function public.issue_final_invoice_with_work_skonto(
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
set search_path = ''
as $$
declare
  v_first_attempt boolean;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or jsonb_typeof(p_allowances) is distinct from 'array' or p_prepayment_skonto_removed is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'issue_final_invoice_with_work_skonto', app_private.final_invoice_issue_request(
      p_invoice_id, p_expected_version, p_snapshot, p_expected_number, p_expected_issue_date,
      p_deductions, p_totals, p_allowances, p_prepayment_skonto_removed, p_skonto_tiers,
      p_original_document_id, p_original_storage_path, p_original_file_name, p_original_size_bytes,
      p_original_content_hash));
  return app_private.issue_final_with_skonto_terms(true, v_first_attempt, p_actor_id, p_organization_id,
    p_invoice_id, p_expected_version, p_attempt_key, p_snapshot, p_expected_number, p_expected_issue_date,
    p_deductions, p_totals, p_allowances, p_prepayment_skonto_removed, p_skonto_tiers, p_original_document_id,
    p_original_storage_path, p_original_file_name, p_original_size_bytes, p_original_content_hash);
end;
$$;
revoke all on function public.issue_final_invoice_with_work_skonto(
  uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text, text, bigint,
  text
) from public, anon, authenticated;
grant execute on function public.issue_final_invoice_with_work_skonto(
  uuid, uuid, uuid, integer, uuid, jsonb, text, date, jsonb, jsonb, jsonb, boolean, jsonb, uuid, text, text, bigint,
  text
) to service_role;
