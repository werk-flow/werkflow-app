-- The invoice list filters by customer, and the customer's page lists its
-- last changed invoices (werk-flow/werkflow-planning#1005).
--
-- list_invoice_page as in 20270902090000, with p_client_id last, defaulting
-- to null for every customer. An invoice counts for its customer, not for
-- another Rechnungsempfänger. `hasAny` then answers for that customer;
-- `waitingCount` stays the organization's. A customer of another
-- organization has no invoice here: every row is bound to p_organization_id.
--
-- Two signatures would both fit the previous build's call, so the new one
-- replaces the old in this transaction. That build calls by name without
-- p_client_id and resolves to the new signature with the same answer.
--
-- Prevention: Tier 2 supabase/tests/invoice_drafts.sql.

-- @destructive: after release d27943a0454a155cf7f48911a8c8db8a2eff6e36: a build that calls list_invoice_page by name without p_client_id resolves to the new signature, which keeps every argument and default and adds a defaulted one
drop function public.list_invoice_page(uuid, text, text, integer, integer);
-- @destructive: after release d27943a0454a155cf7f48911a8c8db8a2eff6e36: that build's call by name resolves to this signature, which only adds a defaulted argument
create function public.list_invoice_page(
  p_organization_id uuid,
  p_status text default null,
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 50,
  p_client_id uuid default null
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matching as materialized (
    select invoice.id, invoice.updated_at
    from public.invoices invoice
    join public.clients client on client.id = invoice.client_id and client.organization_id = p_organization_id
    join public.clients recipient
      on recipient.id = invoice.recipient_client_id and recipient.organization_id = p_organization_id
    left join public.invoices referred
      on referred.id = coalesce(invoice.cancels_invoice_id, invoice.corrects_invoice_id)
      and referred.organization_id = p_organization_id
    where invoice.organization_id = p_organization_id
      and (p_client_id is null or invoice.client_id = p_client_id)
      and (
        p_status is null
        or (p_status = 'zur_freigabe' and invoice.status = 'entwurf' and invoice.submitted_at is not null)
        or (p_status = 'entwurf' and invoice.status = 'entwurf' and invoice.submitted_at is null)
        or (p_status not in ('zur_freigabe', 'entwurf') and invoice.status = p_status)
      )
      and (
        coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', invoice.invoice_number, client.name, recipient.name,
          referred.invoice_number)), lower(p_search)) > 0
      )
  ), page as (
    select * from matching order by updated_at desc, id desc
    limit least(greatest(p_page_size, 1), 100)
    offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'hasAny', exists (
      select 1 from public.invoices invoice where invoice.organization_id = p_organization_id
        and (p_client_id is null or invoice.client_id = p_client_id)
    ),
    'waitingCount', (
      select count(*) from public.invoices invoice
      where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
        and invoice.submitted_at is not null),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', invoice.id,
        'invoiceNumber', invoice.invoice_number,
        'status', invoice.status,
        'submitted', invoice.status = 'entwurf' and invoice.submitted_at is not null,
        'kind', invoice.kind,
        'clientName', client.name,
        'recipientName', case when invoice.recipient_client_id <> invoice.client_id then recipient.name end,
        'grossCents', invoice.gross_cents,
        'updatedAt', invoice.updated_at,
        'refersTo', case when referred.id is not null then jsonb_build_object(
          'kind', case when invoice.cancels_invoice_id is not null then 'storno' else 'korrektur' end,
          'invoiceNumber', referred.invoice_number) end
      ) order by page.updated_at desc, page.id desc)
      from page
      join public.invoices invoice on invoice.id = page.id and invoice.organization_id = p_organization_id
      join public.clients client on client.id = invoice.client_id and client.organization_id = p_organization_id
      join public.clients recipient
        on recipient.id = invoice.recipient_client_id and recipient.organization_id = p_organization_id
      left join public.invoices referred
        on referred.id = coalesce(invoice.cancels_invoice_id, invoice.corrects_invoice_id)
        and referred.organization_id = p_organization_id
    ), '[]')
  );
$$;
revoke all on function public.list_invoice_page(uuid, text, text, integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.list_invoice_page(uuid, text, text, integer, integer, uuid) to service_role;
