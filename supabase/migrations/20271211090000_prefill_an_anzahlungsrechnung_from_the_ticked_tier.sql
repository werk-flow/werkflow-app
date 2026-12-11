-- Store the office's deposit draft and its server-computed lines in one transaction.
-- Keep create_invoice available for empty drafts and the previous release.
create function public.create_prefilled_deposit_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_expected_scope jsonb,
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
  v_first_claim boolean;
  v_choices jsonb[];
  v_chosen_tier jsonb;
  v_work_orders jsonb;
  v_source_ids jsonb;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or p_client_id is null or p_work_id is null or p_work_kind is null or p_work_kind not in ('job', 'project')
    or (p_expected_scope is not null and jsonb_typeof(p_expected_scope) <> 'object')
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_totals) is distinct from 'object'
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Claim the office's request. The lines are computed from current work and may
  -- differ on a retry, which must still return the first draft.
  v_first_claim := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'create_prefilled_deposit_invoice', jsonb_build_object(
      'clientId', p_client_id, 'workKind', p_work_kind, 'workId', p_work_id));
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'created' then raise exception 'invalid_input'; end if;
    -- A pre-deployment draft has no claim yet. Match its stored request before adopting the key.
    if v_first_claim and not exists (
      select 1 from public.invoices invoice
      where invoice.organization_id = p_organization_id and invoice.id = v_earlier.invoice_id
        and invoice.kind = 'anzahlungsrechnung' and invoice.client_id = p_client_id
        and ((p_work_kind = 'job' and invoice.job_id = p_work_id)
          or (p_work_kind = 'project' and invoice.project_id = p_work_id))
    ) then
      raise exception 'attempt_changed';
    end if;
    return v_earlier.invoice_id;
  end if;

  v_invoice_id := public.create_invoice(p_actor_id, p_organization_id, p_attempt_key, p_client_id,
    p_work_kind, p_work_id, 'anzahlungsrechnung');
  -- create_invoice locks the parent. Order conversion locks it too, and an
  -- accepted or released Nachtrag updates it through touch_order_change_work.
  -- Recheck the premise under that lock before writing the calculated lines.
  v_choices := array(select distinct order_terms.value -> 'chosenTier'
    from jsonb_array_elements(public.get_work_skonto_terms(p_organization_id, p_work_kind, p_work_id)
      -> 'orders') order_terms);
  if cardinality(v_choices) = 1 then
    v_chosen_tier := nullif(v_choices[1], 'null'::jsonb);
  end if;
  if v_chosen_tier is distinct from (p_expected_scope -> 'chosenTier') then
    raise exception 'invoice_deposit_changed';
  end if;
  if p_expected_scope is not null then
    v_work_orders := public.get_work_orders(p_organization_id, p_work_kind, p_work_id);
    select coalesce(jsonb_agg(source.id order by source.id), '[]'::jsonb) into v_source_ids
    from (
      select (work_order.value ->> 'id')::uuid as id from jsonb_array_elements(v_work_orders) work_order
      union all
      select (change.value ->> 'acceptanceId')::uuid
      from jsonb_array_elements(v_work_orders) work_order
      cross join lateral jsonb_array_elements(work_order.value -> 'changes') change
      where change.value ->> 'decision' = 'released'
    ) source;
    if v_source_ids is distinct from (p_expected_scope -> 'sourceIds') then
      raise exception 'invoice_deposit_changed';
    end if;
  elsif jsonb_array_length(p_lines) <> 0 then
    raise exception 'invalid_input';
  end if;
  if jsonb_array_length(p_lines) = 0 then return v_invoice_id; end if;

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
revoke all on function public.create_prefilled_deposit_invoice(uuid, uuid, uuid, uuid, text, uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_prefilled_deposit_invoice(uuid, uuid, uuid, uuid, text, uuid, jsonb, jsonb, jsonb)
  to service_role;
