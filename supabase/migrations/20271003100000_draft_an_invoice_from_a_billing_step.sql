-- The office opens an invoice draft from a frozen billing step, and a
-- reviewed position is billed at most once per billing role
-- (werk-flow/werkflow-planning#462, E2c W2).
--
-- 1. invoice_lines.billing_position_id: the reviewed position a line bills,
--    beside the catalog sources of
--    20270112100000_keep_the_catalog_source_of_invoice_lines.sql. The line's
--    values stay its own; once issued, the line and its position are fixed by
--    guard_issued_invoice_lines. No foreign key: a deleted job cascades its
--    billing steps away, and an issued line keeps the id it billed.
-- 2. invoice_billing_conflict: two invoices never both bill one position,
--    except a Schlussrechnung beside an Abschlagsrechnung of the same customer
--    and Rechnungsempfänger, which it deducts. An Anzahlungsrechnung bills no
--    position.
-- 3. keep_invoice_line_billing_position, at every line insert: a line names
--    only a billable position of its organization and its invoice's work, on
--    a plain Rechnung, an Abschlags- or a Schlussrechnung, never on a
--    Stornorechnung. A correction's lines,
--    which cancel_invoice copies before the correction's first history entry,
--    keep their original's positions while those exist, so a corrected
--    invoice bills them again; a deleted work's positions are gone with it.
-- 4. guard_invoice_billing_positions: a draft turns issued only while no
--    issued, uncancelled invoice bills one of its positions in conflict (2).
--    A cancelled invoice frees its positions.
-- 5. create_invoice_from_billing_step: in one call it creates the draft
--    through create_invoice, for the step's work and the work's customer, with
--    the lines and totals the server computed. Every line names a billable
--    position of the step (of any step of the work for a Schlussrechnung)
--    that no other uncancelled invoice holds in conflict, a draft included.
--    A Schlussrechnung is refused with billing_changed while the work holds
--    another number of steps than the caller read, counted under the lock
--    of 20271001090000's save_billing_step, so a step frozen meanwhile is
--    never missing from it. A Rechnung or Abschlagsrechnung takes only its
--    own step's positions, which no later step changes, so it neither counts
--    nor waits for a step being saved.
-- 6. save_invoice_draft: as in 20270112100000, and a line keeps or drops the
--    draft's own positions, each once; only the create and a correction add
--    one. A line removed from the draft frees its position. This release's
--    editor marks its saves (p_terms.linesCarrySources): a line without a
--    source then has none. A save without the mark, from the release before
--    this one, gives a line without a source the position of the draft's line
--    with its values, wherever it moved, so the lines it left unchanged keep
--    theirs. Accepted residual: such a save that changes a position line's
--    values frees its position.
-- 7. get_invoice_with_billing_positions: get_invoice_with_line_sources with
--    each position line's source, in one statement.
-- 8. get_work_invoiced_billing_positions: per reviewed position of a work,
--    the uncancelled invoices that hold it, drafts included.
--    get_invoice_created_by_attempt: the draft a press created, so a retried
--    press opens it before it reads anything else.
--
-- Two calls that decide on the same positions take the organization's
-- advisory lock for them first: the create and every issue of an invoice of
-- a kind that bills positions. The server computes every amount (lib/invoices/billing-step-*.ts);
-- no SQL here prices a line. E2a's tables are read, never written.
--
-- Expand-only: a nullable column, a check bound to it, new functions and
-- triggers; save_invoice_draft keeps its signature and every line it took.
--
-- Prevention: Tier 1 (the line trigger, the issue guard and the create's
-- checks under the locks), Tier 2 supabase/tests/invoice_billing_positions.sql
-- and supabase/tests/invoice_billing_positions_concurrency.sql.

-- 1. The position a line bills.
alter table public.invoice_lines add column billing_position_id uuid;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the check binds only the new column, which older code never writes
alter table public.invoice_lines add constraint invoice_lines_billing_position_source_check
  check (billing_position_id is null or (leistung_id is null and item_id is null)) not valid;
create index invoice_lines_billing_position_idx on public.invoice_lines (billing_position_id, organization_id)
  where billing_position_id is not null;

-- 2. Whether an invoice of p_kind may not bill a position an invoice of p_other_kind bills. Only a
-- Schlussrechnung deducts an earlier charge: an Abschlagsrechnung of its own customer and
-- Rechnungsempfänger (p_same_buyer), as 20270901100000 deducts it.
create function app_private.invoice_billing_conflict(p_kind text, p_other_kind text, p_same_buyer boolean)
returns boolean
language sql
immutable
security invoker
set search_path to ''
as $$
  select p_kind in ('rechnung', 'abschlagsrechnung', 'schlussrechnung')
    and p_other_kind in ('rechnung', 'abschlagsrechnung', 'schlussrechnung')
    and not (coalesce(p_same_buyer, false)
      and array[p_kind, p_other_kind] <@ array['abschlagsrechnung', 'schlussrechnung']
      and p_kind <> p_other_kind);
$$;
revoke all on function app_private.invoice_billing_conflict(text, text, boolean) from public, anon, authenticated;
grant execute on function app_private.invoice_billing_conflict(text, text, boolean) to service_role;

-- 3. The line's position. Refusal: billing_position_not_found.
create function app_private.keep_invoice_line_billing_position()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_invoice public.invoices;
begin
  select * into v_invoice from public.invoices invoice
  where invoice.id = new.invoice_id and invoice.organization_id = new.organization_id;
  -- cancel_invoice copies a correction's lines before its first history entry; a later save sends
  -- the positions the editor read.
  if new.billing_position_id is null and v_invoice.corrects_invoice_id is not null and not exists (
    select 1 from public.invoice_events event
    where event.invoice_id = new.invoice_id and event.organization_id = new.organization_id
  ) then
    select original.billing_position_id into new.billing_position_id
    from public.invoice_lines original
    join public.billing_step_positions position
      on position.id = original.billing_position_id and position.organization_id = original.organization_id
    where original.invoice_id = v_invoice.corrects_invoice_id and original.organization_id = new.organization_id
      and original.position = new.position;
  end if;
  if new.billing_position_id is null then
    return new;
  end if;
  if v_invoice.kind not in ('rechnung', 'abschlagsrechnung', 'schlussrechnung')
    or v_invoice.cancels_invoice_id is not null
    or not exists (
      select 1 from public.billing_step_positions position
      join public.billing_steps step on step.id = position.step_id and step.organization_id = position.organization_id
      where position.id = new.billing_position_id and position.organization_id = new.organization_id
        and position.decision = 'billable'
        and (step.job_id = v_invoice.job_id or step.project_id = v_invoice.project_id)
    )
  then
    raise exception 'billing_position_not_found';
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_invoice_line_billing_position() from public, anon, authenticated, service_role;
create trigger keep_invoice_line_billing_position before insert on public.invoice_lines
  for each row execute function app_private.keep_invoice_line_billing_position();

-- 4. No two issued invoices bill one position in conflict. Refusal: billing_position_invoiced.
create function app_private.guard_invoice_billing_positions()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if not (old.status = 'entwurf' and new.status <> 'entwurf')
    or new.kind not in ('rechnung', 'abschlagsrechnung', 'schlussrechnung')
    or not exists (
      select 1 from public.invoice_lines line
      where line.invoice_id = new.id and line.organization_id = new.organization_id
        and line.billing_position_id is not null
    )
  then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':invoice-billing-positions', 0));
  if exists (
    select 1 from public.invoice_lines line
    join public.invoice_lines other
      on other.organization_id = line.organization_id and other.billing_position_id = line.billing_position_id
      and other.invoice_id <> line.invoice_id
    join public.invoices held on held.id = other.invoice_id and held.organization_id = other.organization_id
    where line.invoice_id = new.id and line.organization_id = new.organization_id
      and held.status = 'ausgestellt'
      and app_private.invoice_billing_conflict(new.kind, held.kind,
        held.client_id = new.client_id and held.recipient_client_id = new.recipient_client_id)
  ) then
    raise exception 'billing_position_invoiced';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_invoice_billing_positions() from public, anon, authenticated, service_role;
create trigger guard_invoice_billing_positions before update on public.invoices
  for each row when (old.status = 'entwurf' and new.status <> 'entwurf')
  execute function app_private.guard_invoice_billing_positions();

-- 5. A draft from a step. p_expected_steps is the number of the work's steps the caller read its
-- positions from, required for a Schlussrechnung; p_lines as save_invoice_draft takes them, each with the source
-- {"kind": "billing_position", "id": …}; p_totals the server's. A retry of the same press answers
-- with the first draft. Refusals: invalid_input, invoice_too_many_lines, billing_step_not_found, work_without_client,
-- billing_changed (a Schlussrechnung's work holds another number of steps), billing_position_not_found,
-- billing_position_invoiced, and those of create_invoice.
create function public.create_invoice_from_billing_step(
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

  -- A Schlussrechnung bills every step of the work. save_billing_step counts the work's steps under
  -- this lock and holds it until its step commits, so the count here reads every step saved before,
  -- and a step saved after it waits for this draft. Taken before the positions' lock, which no
  -- caller holds while it waits for this one.
  if p_kind = 'schlussrechnung' then
    perform pg_advisory_xact_lock(hashtextextended('billing_step:' || p_organization_id::text, 0));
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
        and position.decision = 'billable'
        and (step.id = v_step.id or (p_kind = 'schlussrechnung'
          and (step.job_id = v_step.job_id or step.project_id = v_step.project_id)))
    )
  ) then
    raise exception 'billing_position_not_found';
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

-- 6. The save, with each line's position. As in
-- 20270112100000_keep_the_catalog_source_of_invoice_lines.sql, and the source billing_position.
-- Refusal beside those: billing_position_not_found.
create or replace function public.save_invoice_draft(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_terms jsonb,
  p_lines jsonb,
  p_totals jsonb
)
returns integer
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.invoice_events;
  v_invoice public.invoices;
  v_line_positions jsonb;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_attempt_key is null
    or p_expected_version is null or jsonb_typeof(p_terms) is distinct from 'object'
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_totals) is distinct from 'object'
    -- numeric(12,3) would round a fourth decimal silently.
    or exists (select 1 from jsonb_array_elements(p_lines) line
      where coalesce(line ->> 'quantity', '') !~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$')
    -- A source is absent, null, a Leistung, an article or a reviewed position.
    or exists (select 1 from jsonb_array_elements(p_lines) line
      where coalesce(jsonb_typeof(line -> 'source'), 'null') <> 'null'
        and coalesce(line #>> '{source,kind}', '') not in ('leistung', 'article', 'billing_position'))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'saved' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    return v_earlier.version;
  end if;
  v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);

  if exists (
    select 1 from jsonb_array_elements(p_lines) line
    where (line #>> '{source,kind}' = 'leistung' and not exists (
        select 1 from public.leistungen leistung
        where leistung.id = (line #>> '{source,id}')::uuid and leistung.organization_id = p_organization_id))
      or (line #>> '{source,kind}' = 'article' and not exists (
        select 1 from public.inventory_items item
        where item.id = (line #>> '{source,id}')::uuid and item.organization_id = p_organization_id))
  ) then
    raise exception 'source_not_found';
  end if;

  -- Each line's position: the one it names; without a source and without this release's mark, the one
  -- of the draft's line with the same values, the n-th such line for the n-th such incoming line,
  -- wherever the lines moved. Only the draft's own positions, each once.
  with incoming as (
    select line.ordinality, line.value,
      line.value ->> 'name' as name, coalesce(line.value ->> 'description', '') as description,
      (line.value ->> 'quantity')::numeric as quantity, line.value ->> 'unit' as unit,
      (line.value ->> 'unitPriceCents')::bigint as unit_price_cents,
      (line.value ->> 'priceQuantity')::integer as price_quantity,
      (line.value ->> 'taxRateBasisPoints')::integer as tax_rate_basis_points
    from jsonb_array_elements(p_lines) with ordinality as line(value, ordinality)
  ), unsourced as (
    select incoming.*, row_number() over (partition by name, description, quantity, unit, unit_price_cents,
      price_quantity, tax_rate_basis_points order by ordinality) as rank
    from incoming where coalesce(jsonb_typeof(incoming.value -> 'source'), 'null') = 'null'
      and (p_terms ->> 'linesCarrySources') is distinct from 'true'
  ), kept as (
    select own.billing_position_id, own.name, own.description, own.quantity, own.unit, own.unit_price_cents,
      own.price_quantity, own.tax_rate_basis_points,
      row_number() over (partition by own.name, own.description, own.quantity, own.unit, own.unit_price_cents,
        own.price_quantity, own.tax_rate_basis_points order by own.position) as rank
    from public.invoice_lines own
    where own.invoice_id = v_invoice.id and own.organization_id = p_organization_id
      and own.billing_position_id is not null
      and not exists (select 1 from incoming
        where incoming.value #>> '{source,kind}' = 'billing_position'
          and incoming.value #>> '{source,id}' = own.billing_position_id::text)
  )
  select coalesce(jsonb_agg(case
      when incoming.value #>> '{source,kind}' = 'billing_position' then incoming.value #> '{source,id}'
      else to_jsonb(kept.billing_position_id)
    end order by incoming.ordinality), '[]')
  into v_line_positions
  from incoming
  left join unsourced on unsourced.ordinality = incoming.ordinality
  left join kept
    on (kept.name, kept.description, kept.quantity, kept.unit, kept.unit_price_cents, kept.price_quantity,
      kept.tax_rate_basis_points, kept.rank) = (unsourced.name, unsourced.description, unsourced.quantity,
      unsourced.unit, unsourced.unit_price_cents, unsourced.price_quantity, unsourced.tax_rate_basis_points,
      unsourced.rank);
  if exists (
      select 1 from jsonb_array_elements_text(v_line_positions) position_id
      where position_id is not null and not exists (
        select 1 from public.invoice_lines own
        where own.invoice_id = v_invoice.id and own.organization_id = p_organization_id
          and own.billing_position_id::text = position_id))
    or (select count(position_id) <> count(distinct position_id)
      from jsonb_array_elements_text(v_line_positions) position_id)
  then
    raise exception 'billing_position_not_found';
  end if;

  update public.invoices invoice set
    service_start = (p_terms ->> 'serviceStart')::date,
    service_end = (p_terms ->> 'serviceEnd')::date,
    payment_due_days = (p_terms ->> 'paymentDueDays')::integer,
    discount_days = (p_terms ->> 'discountDays')::integer,
    discount_basis_points = (p_terms ->> 'discountBasisPoints')::integer,
    order_reference = coalesce(p_terms ->> 'orderReference', ''),
    buyer_reference = coalesce(p_terms ->> 'buyerReference', ''),
    opening_text = coalesce(p_terms ->> 'openingText', ''),
    closing_text = coalesce(p_terms ->> 'closingText', ''),
    line_net_cents = (p_totals ->> 'lineNetCents')::bigint,
    tax_cents = (p_totals ->> 'taxCents')::bigint,
    gross_cents = (p_totals ->> 'grossCents')::bigint,
    version = invoice.version + 1,
    updated_by = p_actor_id,
    updated_at = now()
  where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id
    and invoice.version = p_expected_version;

  delete from public.invoice_lines line
  where line.invoice_id = v_invoice.id and line.organization_id = p_organization_id;
  insert into public.invoice_lines (
    organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
    price_quantity, tax_category, tax_rate_basis_points, net_cents, leistung_id, item_id, billing_position_id
  )
  select p_organization_id, v_invoice.id, line.ordinality::integer, line.value ->> 'name',
    coalesce(line.value ->> 'description', ''), (line.value ->> 'quantity')::numeric,
    line.value ->> 'unit', (line.value ->> 'unitPriceCents')::bigint,
    (line.value ->> 'priceQuantity')::integer, line.value ->> 'taxCategory',
    (line.value ->> 'taxRateBasisPoints')::integer, (line.value ->> 'netCents')::bigint,
    case when line.value #>> '{source,kind}' = 'leistung' then (line.value #>> '{source,id}')::uuid end,
    case when line.value #>> '{source,kind}' = 'article' then (line.value #>> '{source,id}')::uuid end,
    (v_line_positions ->> (line.ordinality - 1)::integer)::uuid
  from jsonb_array_elements(p_lines) with ordinality as line(value, ordinality);

  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_invoice.id, 'saved', 'entwurf', v_invoice.version + 1,
    jsonb_build_object('lineCount', jsonb_array_length(p_lines),
      'grossCentsBefore', v_invoice.gross_cents, 'grossCents', (p_totals ->> 'grossCents')::bigint),
    p_actor_id, p_attempt_key
  );
  return v_invoice.version + 1;
end;
$$;
revoke all on function public.save_invoice_draft(uuid, uuid, uuid, integer, uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_invoice_draft(uuid, uuid, uuid, integer, uuid, jsonb, jsonb, jsonb)
  to service_role;

-- 7. The invoice with each line's source: a position line's names its step's number and the
-- position's name; every other line keeps get_invoice_with_line_sources' source. One statement, so
-- both read the same lines; null when there is no invoice.
create function public.get_invoice_with_billing_positions(p_organization_id uuid, p_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select detail.answer || jsonb_build_object('lineSources', coalesce((
    select jsonb_agg(case
        when position.id is not null then jsonb_build_object('kind', 'billing_position', 'id', position.id,
          'number', step.number::text, 'name', position.name, 'archived', false)
        else detail.answer -> 'lineSources' -> (line.ordinal - 1)::integer
      end order by line.ordinal)
    from (
      select own.billing_position_id, row_number() over (order by own.position) as ordinal
      from public.invoice_lines own
      where own.invoice_id = p_invoice_id and own.organization_id = p_organization_id
    ) line
    left join public.billing_step_positions position
      on position.id = line.billing_position_id and position.organization_id = p_organization_id
    left join public.billing_steps step on step.id = position.step_id and step.organization_id = p_organization_id
  ), '[]'))
  from (select public.get_invoice_with_line_sources(p_organization_id, p_invoice_id) as answer) detail
  where detail.answer is not null;
$$;
revoke all on function public.get_invoice_with_billing_positions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_with_billing_positions(uuid, uuid) to service_role;

-- 8. Each position of a work's invoices that are not cancelled, with its invoice's number, kind and
-- status, by position; a Stornorechnung names none.
create function public.get_work_invoiced_billing_positions(
  p_organization_id uuid,
  p_work_kind text,
  p_work_id uuid
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'positionId', line.billing_position_id,
      'invoiceId', invoice.id,
      'invoiceNumber', invoice.invoice_number,
      'kind', invoice.kind,
      'status', invoice.status
    ) order by line.billing_position_id, invoice.id), '[]')
  from public.invoices invoice
  join public.invoice_lines line
    on line.invoice_id = invoice.id and line.organization_id = invoice.organization_id
    and line.billing_position_id is not null
  where invoice.organization_id = p_organization_id and invoice.status <> 'storniert'
    and ((p_work_kind = 'job' and invoice.job_id = p_work_id)
      or (p_work_kind = 'project' and invoice.project_id = p_work_id));
$$;
revoke all on function public.get_work_invoiced_billing_positions(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.get_work_invoiced_billing_positions(uuid, text, uuid) to service_role;

-- The draft p_actor_id's press p_attempt_key created; null for none.
create function public.get_invoice_created_by_attempt(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid
) returns uuid language sql stable security invoker set search_path = '' as $$
  select event.invoice_id from public.invoice_events event
  where event.organization_id = p_organization_id and event.actor_id = p_actor_id
    and event.attempt_key = p_attempt_key and event.event_type = 'created';
$$;
revoke all on function public.get_invoice_created_by_attempt(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_created_by_attempt(uuid, uuid, uuid) to service_role;
