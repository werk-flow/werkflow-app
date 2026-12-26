-- „Abrechnung prüfen“ names the invoices each saved step stands on. A draft
-- that waits for the Admin's release read „Entwurf“ there, although the list
-- and the invoice's own page call it „Zur Freigabe“.
--
-- Each entry gains `submitted`: a draft submitted for release. An issued invoice
-- keeps its submitted_at and waits for nothing, so it answers false, as
-- list_invoice_page does.
--
-- Expand-only: signature, order, owner and grants stay. The previous release
-- ignores `submitted`. supabase/tests/invoice_billing_positions.sql holds the rule.

create or replace function public.get_work_invoiced_billing_positions(
  p_organization_id uuid,
  p_work_kind text,
  p_work_id uuid
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'positionId', line.billing_position_id,
      'invoiceId', invoice.id,
      'invoiceNumber', invoice.invoice_number,
      'kind', invoice.kind,
      'status', invoice.status,
      'submitted', invoice.status = 'entwurf' and invoice.submitted_at is not null
    ) order by line.billing_position_id, invoice.id), '[]')
  from public.invoices invoice
  join public.invoice_lines line
    on line.invoice_id = invoice.id and line.organization_id = invoice.organization_id
    and line.billing_position_id is not null
  where invoice.organization_id = p_organization_id and invoice.status <> 'storniert'
    and ((p_work_kind = 'job' and invoice.job_id = p_work_id)
      or (p_work_kind = 'project' and invoice.project_id = p_work_id));
$$;
