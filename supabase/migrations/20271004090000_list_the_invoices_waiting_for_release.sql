-- The Admin's release list (werk-flow/werkflow-planning#681, E2c F2): every
-- draft submitted for release, in submission order, with who submitted it.
-- The server reads each one's facts through get_invoice_with_line_sources,
-- decides which stand out (lib/invoices/unusual.ts) and releases the others
-- one by one through issue_invoice and issue_final_invoice, so this adds no
-- second issue path.
--
-- Expand-only: one new reader. Rollback: the previous release does not call it.
--
-- Prevention: Tier 2 supabase/tests/invoice_release_queue.sql.

create function public.list_submitted_invoices(p_organization_id uuid)
returns table (id uuid, version integer, submitted_at timestamptz, submitted_by_name text)
language sql
stable
security invoker
set search_path to ''
as $$
  select
    invoice.id,
    invoice.version,
    invoice.submitted_at,
    nullif(btrim(concat_ws(' ', profile.first_name, profile.last_name)), '')
  from public.invoices invoice
  left join lateral (
    select submitted.actor_id from public.invoice_events submitted
    where submitted.invoice_id = invoice.id and submitted.organization_id = p_organization_id
      and submitted.event_type = 'submitted' and submitted.version = invoice.version
  ) submitter on true
  left join public.profiles profile on profile.id = submitter.actor_id
  where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
    and invoice.submitted_at is not null
  order by invoice.submitted_at, invoice.id;
$$;
revoke all on function public.list_submitted_invoices(uuid) from public, anon, authenticated;
grant execute on function public.list_submitted_invoices(uuid) to service_role;
