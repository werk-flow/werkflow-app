-- The Admin's release list (werk-flow/werkflow-planning#681, E2c F2): every
-- draft submitted for release, in submission order, with who submitted it.
-- The server reads each one's facts through get_invoice_with_billing_positions,
-- decides which stand out (lib/invoices/unusual.ts) and releases the others
-- one by one through issue_invoice and issue_final_invoice, so this adds no
-- second issue path. list_invoice_issue_attempts names which of a press's
-- attempt keys already issued an invoice, so a press repeated after a lost
-- answer is told apart from another Admin's release.
--
-- Expand-only: two new readers. Rollback: the previous release calls neither.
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

-- The invoices the actor issued under any of p_attempt_keys (one press, at most 20 keys).
create function public.list_invoice_issue_attempts(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_keys uuid[]
)
returns table (invoice_id uuid, attempt_key uuid)
language sql
stable
security invoker
set search_path to ''
as $$
  select event.invoice_id, event.attempt_key
  from public.invoice_events event
  where event.organization_id = p_organization_id and event.actor_id = p_actor_id
    and event.event_type = 'issued' and event.attempt_key = any(p_attempt_keys)
  order by event.invoice_id;
$$;
revoke all on function public.list_invoice_issue_attempts(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.list_invoice_issue_attempts(uuid, uuid, uuid[]) to service_role;
