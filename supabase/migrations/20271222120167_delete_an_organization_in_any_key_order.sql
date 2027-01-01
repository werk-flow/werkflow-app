-- An organization with an issued invoice can be deleted whatever the order of its foreign keys is.
-- PostgreSQL runs the cascades of one deletion in the order of the keys' trigger names, which number
-- the keys as they were created. The migrations create the key of invoices before that of
-- invoice_lines, so the lines' guard found no invoice any more. A database restored from a logical
-- dump creates them the other way round: the lines went first, the guard still found the issued
-- invoice, and it refused the deletion with invoice_issued.
--
-- The guard now recognizes the organization's deletion as prevent_historic_work_delete does: inside a
-- cascade, and only for an organization that app.deleting_organization_ids names. Neither is enough
-- alone, so a direct delete stays refused whatever that setting holds.
--
-- Locks: none new. The deletion of an organization no longer asks for the share lock on each line's
-- invoice. Every other writer takes it as before.
--
-- Expand-only: the same trigger function, otherwise as in
-- 20270902090000_require_an_admin_release_for_invoices.sql.

create or replace function app_private.guard_issued_invoice_lines()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_invoice record;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 and old.organization_id::text = any (
    string_to_array(current_setting('app.deleting_organization_ids', true), ',')
  ) then return old; end if;

  for v_invoice in
    select invoice.status, invoice.submitted_at from public.invoices invoice
    where (tg_op <> 'INSERT' and invoice.id = old.invoice_id and invoice.organization_id = old.organization_id)
      or (tg_op <> 'DELETE' and invoice.id = new.invoice_id and invoice.organization_id = new.organization_id)
    for share
  loop
    if v_invoice.status <> 'entwurf' then
      raise exception 'invoice_issued';
    end if;
    if v_invoice.submitted_at is not null then
      raise exception 'invoice_submitted';
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function app_private.guard_issued_invoice_lines() from public, anon, authenticated, service_role;
