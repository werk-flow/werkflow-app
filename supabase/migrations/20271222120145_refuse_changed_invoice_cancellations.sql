create or replace function public.cancel_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_attempt_key uuid,
  p_reason text,
  p_correct boolean,
  p_expected_number text,
  p_expected_issue_date date,
  p_original_document_id uuid default null,
  p_original_storage_path text default null,
  p_original_file_name text default null,
  p_original_size_bytes bigint default null,
  p_original_content_hash text default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_reason text := btrim(p_reason);
  v_earlier public.invoice_events;
  v_original public.invoices;
  v_storno_id uuid;
  v_issued jsonb;
  v_correction_id uuid;
  v_parties public.work_billing_parties;
  v_series public.invoice_number_series;
  v_issue_date date;
  v_year integer;
  v_sequence integer;
  v_number text;
  v_answer jsonb;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_attempt_key is null
    or p_correct is null or coalesce(v_reason, '') = '' or char_length(v_reason) > 500
    or p_expected_number is null or p_expected_issue_date is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- A retry can carry another proposed number, day and PDF. Only the office's choices identify the request.
  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'cancel_invoice',
    jsonb_build_array(p_invoice_id, v_reason, p_correct));
  -- The event also answers a cancellation recorded before claims existed.
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'cancelled' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    -- Without an earlier claim the comparison above saw nothing, so what the cancellation stored decides.
    if (v_earlier.payload ->> 'correctionId' is not null) <> p_correct or not exists (
      select 1 from public.invoices storno
      where storno.id = (v_earlier.payload ->> 'stornoId')::uuid and storno.organization_id = p_organization_id
        and storno.cancellation_reason = v_reason
    ) then
      raise exception 'attempt_changed';
    end if;
    return v_earlier.payload || jsonb_build_object('originalDocumentId', (
      select storno.original_document_id from public.invoices storno
      where storno.id = (v_earlier.payload ->> 'stornoId')::uuid and storno.organization_id = p_organization_id
    ));
  end if;
  -- The invoice's work before the invoice: deleting a work locks its row, then clears the invoice's
  -- reference, and the Stornorechnung and correction take this key share for the same reference below,
  -- so taking it only after the invoice's lock could deadlock with that deletion. The read without a
  -- lock names the work; after the invoice's lock a reference is the same or, its work deleted, cleared.
  select * into v_original from public.invoices invoice
  where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id;
  perform 1 from public.projects project
  where project.id = v_original.project_id and project.organization_id = p_organization_id
  for key share;
  perform 1 from public.service_cases service_case
  where service_case.id = v_original.service_case_id and service_case.organization_id = p_organization_id
  for key share;
  perform 1 from public.jobs job
  where job.id = v_original.job_id and job.organization_id = p_organization_id
  for key share;
  select * into v_original from public.invoices invoice
  where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
  for update;
  if not found then raise exception 'invoice_not_found'; end if;
  if v_original.status = 'entwurf' then raise exception 'invoice_not_issued'; end if;
  if v_original.status = 'storniert' then raise exception 'invoice_cancelled'; end if;
  if v_original.cancels_invoice_id is not null then raise exception 'invoice_is_storno'; end if;
  if v_original.gross_cents < 0 then raise exception 'invoice_not_cancellable'; end if;
  -- The organization's lock and the row of the original's series, which issue_invoice takes again below,
  -- hold the number checked here.
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
  select * into v_series from public.invoice_number_series series
  where series.id = v_original.series_id and series.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'invoice_series_missing';
  end if;
  -- The day once the lock is held, as issue_invoice reads it, not when the transaction began.
  v_issue_date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_year := extract(year from v_issue_date)::integer;
  v_sequence := app_private.next_series_invoice_sequence(v_series, v_year);
  -- A used-up series has no number for the Stornorechnung; the server sends an empty number then.
  if v_sequence >= 999999999 then
    raise exception 'invoice_numbers_exhausted';
  end if;
  v_number := app_private.format_series_invoice_number(v_series, v_year, v_sequence);
  if v_issue_date is distinct from p_expected_issue_date or v_number is distinct from p_expected_number then
    raise exception 'invoice_number_moved';
  end if;

  v_storno_id := gen_random_uuid();
  v_correction_id := case when p_correct then gen_random_uuid() end;
  v_answer := jsonb_build_object(
    'stornoId', v_storno_id,
    'stornoNumber', v_number,
    'issueDate', v_issue_date,
    'correctionId', v_correction_id
  );
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_original.id, 'cancelled', 'storniert', v_original.version, v_answer,
    p_actor_id, p_attempt_key
  );

  insert into public.invoices (
    id, organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id,
    service_start, service_end, payment_due_days, order_reference, buyer_reference,
    line_net_cents, tax_cents, gross_cents, cancels_invoice_id, cancellation_reason, created_by, updated_by
  ) values (
    v_storno_id, p_organization_id, v_original.client_id, v_original.recipient_client_id, v_original.job_id,
    v_original.project_id, v_original.service_case_id, v_original.service_start, v_original.service_end,
    0, v_original.order_reference, v_original.buyer_reference,
    -v_original.line_net_cents, -v_original.tax_cents, -v_original.gross_cents,
    v_original.id, v_reason, p_actor_id, p_actor_id
  );
  -- Negating the quantity negates each line amount and each tax sum exactly:
  -- the line rule rounds half away from zero, symmetric around zero.
  insert into public.invoice_lines (
    organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
    price_quantity, tax_category, tax_rate_basis_points, net_cents, leistung_id, item_id
  )
  select p_organization_id, v_storno_id, line.position, line.name, line.description, -line.quantity, line.unit,
    line.unit_price_cents, line.price_quantity, line.tax_category, line.tax_rate_basis_points, -line.net_cents,
    line.leistung_id, line.item_id
  from public.invoice_lines line
  where line.invoice_id = v_original.id and line.organization_id = p_organization_id;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_storno_id, 'created', 'entwurf', 1,
    jsonb_build_object('cancelsInvoiceId', v_original.id), p_actor_id, gen_random_uuid()
  );
  v_issued := public.issue_invoice(
    p_actor_id, p_organization_id, v_storno_id, 1, gen_random_uuid(), v_original.issue_snapshot,
    p_expected_number, p_expected_issue_date, p_original_document_id, p_original_storage_path,
    p_original_file_name, p_original_size_bytes, p_original_content_hash
  );

  if p_correct then
    if coalesce(v_original.job_id, v_original.project_id, v_original.service_case_id) is not null then
      v_parties := app_private.current_work_billing_parties(p_organization_id,
        coalesce(v_original.job_id, v_original.project_id, v_original.service_case_id));
    end if;
    insert into public.invoices (
      id, organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id,
      service_start, service_end, payment_due_days, discount_days, discount_basis_points,
      order_reference, buyer_reference, opening_text, closing_text,
      line_net_cents, tax_cents, gross_cents, corrects_invoice_id, created_by, updated_by
    ) values (
      v_correction_id, p_organization_id, v_original.client_id,
      case when v_parties.client_id = v_original.client_id then v_parties.recipient_client_id
        else v_original.client_id end,
      v_original.job_id, v_original.project_id, v_original.service_case_id, v_original.service_start,
      v_original.service_end, v_original.payment_due_days, v_original.discount_days, v_original.discount_basis_points,
      v_original.order_reference, v_original.buyer_reference, v_original.opening_text, v_original.closing_text,
      v_original.line_net_cents, v_original.tax_cents, v_original.gross_cents, v_original.id,
      p_actor_id, p_actor_id
    );
    insert into public.invoice_lines (
      organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
      price_quantity, tax_category, tax_rate_basis_points, net_cents, leistung_id, item_id
    )
    select p_organization_id, v_correction_id, line.position, line.name, line.description, line.quantity,
      line.unit, line.unit_price_cents, line.price_quantity, line.tax_category, line.tax_rate_basis_points,
      line.net_cents, line.leistung_id, line.item_id
    from public.invoice_lines line
    where line.invoice_id = v_original.id and line.organization_id = p_organization_id;
    insert into public.invoice_events (
      organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
    ) values (
      p_organization_id, v_correction_id, 'created', 'entwurf', 1,
      jsonb_build_object('correctsInvoiceId', v_original.id), p_actor_id, gen_random_uuid()
    );
  end if;

  update public.invoices invoice set status = 'storniert'
  where invoice.id = v_original.id and invoice.organization_id = p_organization_id;
  return v_answer || jsonb_build_object('originalDocumentId', v_issued -> 'originalDocumentId');
end;
$$;
revoke all on function public.cancel_invoice(uuid, uuid, uuid, uuid, text, boolean, text, date, uuid, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.cancel_invoice(uuid, uuid, uuid, uuid, text, boolean, text, date, uuid, text, text, bigint, text)
  to service_role;
