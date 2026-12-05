-- An invoice from a step bills only what its corrections left on the original.
-- E2a's immutable tables are read, never written. Source keys stay in the database:
-- time positions from two people on one job must not be matched by their redacted source id.
-- Prevention: Tier 1 quantity check under save_billing_step's lock; Tier 2 correction tests.
-- Expand-only: a server-only read and a replacement with the same create signature.
-- Accepted rollback behavior: the previous app sends unnetted quantities. After a hand-back
-- the database refuses that unsafe draft, taking no number and writing no invoice. Keeping
-- an unguarded old RPC would preserve the billing defect. Its signature and return type stay
-- unchanged; work without hand-backs remains compatible.
create function public.get_work_billing_position_corrections(
  p_organization_id uuid, p_work_kind text, p_work_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'positionId', correction.id, 'correctsPositionId', original.id,
    'quantity', correction.quantity::text
  ) order by step.number, correction.position), '[]'::jsonb)
  from public.billing_steps step
  join public.billing_step_positions correction
    on correction.step_id = step.id and correction.organization_id = p_organization_id
  join public.billing_step_positions original
    on original.step_id = step.corrects_step_id and original.organization_id = p_organization_id
    and original.source_key = correction.source_key and original.source_kind = correction.source_kind
    and original.decision = correction.decision
  where step.organization_id = p_organization_id
    and ((p_work_kind = 'job' and step.job_id = p_work_id)
      or (p_work_kind = 'project' and step.project_id = p_work_id));
$$;
revoke all on function public.get_work_billing_position_corrections(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.get_work_billing_position_corrections(uuid, text, uuid) to service_role;

create or replace function public.create_invoice_from_billing_step(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_step_id uuid,
  p_expected_steps integer,
  p_kind text,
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
  v_step public.billing_steps;
  v_client_id uuid;
  v_invoice_id uuid;
  v_invoice public.invoices;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null or p_step_id is null
    or p_kind is null or p_kind not in ('rechnung', 'abschlagsrechnung', 'schlussrechnung')
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_totals) is distinct from 'object'
    or not exists (select 1 from jsonb_array_elements(p_lines))
    or exists (select 1 from jsonb_array_elements(p_lines) line
      where coalesce(line ->> 'quantity', '') !~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$'
        or line #>> '{source,kind}' is distinct from 'billing_position'
        or coalesce(line #>> '{source,id}', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    or (select count(distinct line #>> '{source,id}') from jsonb_array_elements(p_lines) line)
      <> jsonb_array_length(p_lines)
    or (p_kind = 'schlussrechnung' and coalesce(p_expected_steps, 0) < 1)
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'created' then raise exception 'invalid_input'; end if;
    return v_earlier.invoice_id;
  end if;
  -- After the replay: a retry answers with its draft even when later steps grew the work past it.
  if jsonb_array_length(p_lines) > 500 then raise exception 'invoice_too_many_lines'; end if;
  select * into v_step from public.billing_steps step
  where step.id = p_step_id and step.organization_id = p_organization_id;
  if not found then raise exception 'billing_step_not_found'; end if;
  if v_step.job_id is not null then
    select job.client_id into v_client_id from public.jobs job
    where job.id = v_step.job_id and job.organization_id = p_organization_id;
  else
    select project.client_id into v_client_id from public.projects project
    where project.id = v_step.project_id and project.organization_id = p_organization_id;
  end if;
  if v_client_id is null then raise exception 'work_without_client'; end if;

  -- Every kind checks corrections under the lock save_billing_step takes. A later correction
  -- waits for this create; an earlier one is visible to the quantity check below.
  perform pg_advisory_xact_lock(hashtextextended('billing_step:' || p_organization_id::text, 0));
  -- A Schlussrechnung bills every step of the work. save_billing_step counts the work's steps under
  -- this lock and holds it until its step commits, so the count here reads every step saved before,
  -- and a step saved after it waits for this draft. Taken before the positions' lock, which no
  -- caller holds while it waits for this one.
  if p_kind = 'schlussrechnung' then
    if (
      select count(*) from public.billing_steps step
      where step.organization_id = p_organization_id
        and (step.job_id = v_step.job_id or step.project_id = v_step.project_id)
    ) <> p_expected_steps then
      raise exception 'billing_changed';
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':invoice-billing-positions', 0));
  if exists (
    select 1 from jsonb_array_elements(p_lines) line
    where not exists (
      select 1 from public.billing_step_positions position
      join public.billing_steps step on step.id = position.step_id and step.organization_id = position.organization_id
      where position.id = (line #>> '{source,id}')::uuid and position.organization_id = p_organization_id
        and position.decision = 'billable' and step.corrects_step_id is null
        and (step.id = v_step.id or (p_kind = 'schlussrechnung'
          and (step.job_id = v_step.job_id or step.project_id = v_step.project_id)))
    )
  ) then
    raise exception 'billing_position_not_found';
  end if;

  -- Never draft a hand-back separately, or more of an original than remains.
  -- Keep genuine negative originals (for example a time credit) in their own sign.
  if exists (
    with returned as (
      select link."correctsPositionId" as id, sum(link.quantity::numeric) as quantity
      from jsonb_to_recordset(public.get_work_billing_position_corrections(
        p_organization_id, case when v_step.job_id is not null then 'job' else 'project' end,
        coalesce(v_step.job_id, v_step.project_id)
      )) as link("positionId" uuid, "correctsPositionId" uuid, quantity text)
      group by link."correctsPositionId"
    )
    select 1 from jsonb_array_elements(p_lines) line
    join public.billing_step_positions position
      on position.id = (line #>> '{source,id}')::uuid and position.organization_id = p_organization_id
    left join returned on returned.id = position.id
    where sign((line ->> 'quantity')::numeric) = 0
      or sign((line ->> 'quantity')::numeric) <> sign(position.quantity + coalesce(returned.quantity, 0))
      or abs((line ->> 'quantity')::numeric) > abs(position.quantity + coalesce(returned.quantity, 0))
  ) then
    raise exception 'billing_changed';
  end if;

  v_invoice_id := public.create_invoice(p_actor_id, p_organization_id, p_attempt_key, v_client_id,
    case when v_step.job_id is not null then 'job' else 'project' end, coalesce(v_step.job_id, v_step.project_id),
    p_kind);
  -- The new draft's customer and Rechnungsempfänger decide whether a Schlussrechnung deducts a holder.
  select * into v_invoice from public.invoices invoice
  where invoice.id = v_invoice_id and invoice.organization_id = p_organization_id;
  if exists (
    select 1 from jsonb_array_elements(p_lines) line
    join public.invoice_lines held
      on held.organization_id = p_organization_id and held.billing_position_id = (line #>> '{source,id}')::uuid
    join public.invoices holder on holder.id = held.invoice_id and holder.organization_id = held.organization_id
    where holder.id <> v_invoice.id and holder.status <> 'storniert'
      and app_private.invoice_billing_conflict(v_invoice.kind, holder.kind,
        holder.client_id = v_invoice.client_id and holder.recipient_client_id = v_invoice.recipient_client_id)
  ) then
    raise exception 'billing_position_invoiced';
  end if;
  insert into public.invoice_lines (
    organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
    price_quantity, tax_category, tax_rate_basis_points, net_cents, billing_position_id
  )
  select p_organization_id, v_invoice_id, line.ordinality::integer, line.value ->> 'name',
    coalesce(line.value ->> 'description', ''), (line.value ->> 'quantity')::numeric,
    line.value ->> 'unit', (line.value ->> 'unitPriceCents')::bigint,
    (line.value ->> 'priceQuantity')::integer, line.value ->> 'taxCategory',
    (line.value ->> 'taxRateBasisPoints')::integer, (line.value ->> 'netCents')::bigint,
    (line.value #>> '{source,id}')::uuid
  from jsonb_array_elements(p_lines) with ordinality as line(value, ordinality);
  update public.invoices invoice set
    line_net_cents = (p_totals ->> 'lineNetCents')::bigint,
    tax_cents = (p_totals ->> 'taxCents')::bigint,
    gross_cents = (p_totals ->> 'grossCents')::bigint
  where invoice.id = v_invoice_id and invoice.organization_id = p_organization_id
    and invoice.status = 'entwurf';
  return v_invoice_id;
end;
$$;
revoke all on function public.create_invoice_from_billing_step(uuid, uuid, uuid, uuid, integer, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_invoice_from_billing_step(uuid, uuid, uuid, uuid, integer, text, jsonb, jsonb)
  to service_role;
