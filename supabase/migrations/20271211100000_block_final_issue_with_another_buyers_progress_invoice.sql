-- Restate the Schlussrechnung guard from 20271204110005. A standing
-- Abschlagsrechnung of the same work to a different customer or recipient
-- blocks issue and supplies its number in the refusal detail.
create or replace function app_private.guard_final_invoice()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_copied boolean;
  v_allowed boolean;
  v_other_recipient_number text;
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
  -- Issues and cancellations take the organization's invoice_settings lock even across number series.
  -- Read after that lock, without taking an invoice row lock in the reverse order of cancellation.
  select instalment.invoice_number into v_other_recipient_number
  from public.invoices instalment
  where instalment.organization_id = new.organization_id
    and (instalment.job_id = new.job_id or instalment.project_id = new.project_id)
    and instalment.kind = 'abschlagsrechnung' and instalment.status = 'ausgestellt'
    and instalment.cancels_invoice_id is null
    and (instalment.client_id is distinct from new.client_id
      or instalment.recipient_client_id is distinct from new.recipient_client_id)
  order by instalment.issued_at, instalment.id
  limit 1;
  if found then
    raise exception 'invoice_other_recipient_instalment' using detail = v_other_recipient_number;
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
