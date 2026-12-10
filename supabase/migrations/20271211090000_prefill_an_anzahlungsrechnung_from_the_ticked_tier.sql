-- Store the office's deposit draft and its server-computed lines in one transaction.
-- Keep create_invoice available for empty drafts and the previous release.
create function public.create_prefilled_deposit_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_lines jsonb,
  p_totals jsonb
)
returns uuid
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.invoice_events;
  v_invoice_id uuid;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or p_client_id is null or p_work_id is null or p_work_kind is null or p_work_kind not in ('job', 'project')
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_totals) is distinct from 'object'
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Claim the office's request. The lines are computed from current work and may
  -- differ on a retry, which must still return the first draft.
  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'create_prefilled_deposit_invoice', jsonb_build_object(
      'clientId', p_client_id, 'workKind', p_work_kind, 'workId', p_work_id));
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'created' then raise exception 'invalid_input'; end if;
    return v_earlier.invoice_id;
  end if;

  v_invoice_id := public.create_invoice(p_actor_id, p_organization_id, p_attempt_key, p_client_id,
    p_work_kind, p_work_id, 'anzahlungsrechnung');
  insert into public.invoice_lines (
    organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
    price_quantity, tax_category, tax_rate_basis_points, net_cents
  )
  select p_organization_id, v_invoice_id, line.ordinality::integer, line.value ->> 'name',
    line.value ->> 'description', (line.value ->> 'quantity')::numeric, line.value ->> 'unit',
    (line.value ->> 'unitPriceCents')::bigint, (line.value ->> 'priceQuantity')::integer,
    line.value ->> 'taxCategory', (line.value ->> 'taxRateBasisPoints')::integer,
    (line.value ->> 'netCents')::bigint
  from jsonb_array_elements(p_lines) with ordinality as line(value, ordinality);
  update public.invoices invoice set
    line_net_cents = (p_totals ->> 'lineNetCents')::bigint,
    tax_cents = (p_totals ->> 'taxCents')::bigint,
    gross_cents = (p_totals ->> 'grossCents')::bigint
  where invoice.id = v_invoice_id and invoice.organization_id = p_organization_id;
  return v_invoice_id;
end;
$$;
revoke all on function public.create_prefilled_deposit_invoice(uuid, uuid, uuid, uuid, text, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_prefilled_deposit_invoice(uuid, uuid, uuid, uuid, text, uuid, jsonb, jsonb)
  to service_role;
