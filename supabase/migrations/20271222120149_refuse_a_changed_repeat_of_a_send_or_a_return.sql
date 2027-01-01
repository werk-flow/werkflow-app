-- A repeated „Als gesendet festhalten“ or „Zurückgeben“ with changed input is
-- refused instead of answered with the first result (werk-flow/werkflow-planning#1520).
--
-- send_offer and return_invoice found the earlier call and answered it without
-- comparing what was sent now, so a changed channel or note was dropped and the
-- page reported success. Now a repeat with the same input answers the first
-- result, as before, and a changed one raises attempt_changed and writes nothing.
--
-- Expand-only: signatures, grants, settings and every other line of both
-- functions stay. The earlier release already passes attempt_changed on.

-- 1. As in 20270701140000; an earlier send, found by its key or by the same
-- draft version, answers only a repeat with its channel. Every 'sent' event has
-- held its channel since 20270601090000.
-- retry-key: own-comparison — the channel is all the office enters; the day and the PDF may differ in a repeat of the same send
create or replace function public.send_offer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_expected_content_version integer,
  p_attempt_key uuid,
  p_channel text,
  p_sent_on date,
  p_recipient_name text,
  p_recipient_address text,
  p_snapshot jsonb,
  p_document_id uuid default null,
  p_storage_path text default null,
  p_file_name text default null,
  p_size_bytes bigint default null,
  p_content_hash text default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_offer public.offers;
  v_earlier public.offer_events;
  v_revision integer;
  v_content jsonb;
  v_name text;
  v_counter integer := 1;
  v_constraint text;
begin
  if p_actor_id is null or p_organization_id is null or p_offer_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_content_version is null or p_sent_on is null
    or p_channel is null or p_channel not in ('download', 'email', 'post', 'persoenlich')
    or btrim(coalesce(p_recipient_name, '')) = '' or jsonb_typeof(p_snapshot) is distinct from 'object'
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_offer from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  for update;
  if not found then raise exception 'offer_not_found'; end if;

  -- Under the row lock an earlier send of this offer has committed its event.
  select * into v_earlier from public.offer_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key;
  if found and (v_earlier.event_type <> 'sent' or v_earlier.offer_id <> p_offer_id) then
    raise exception 'invalid_input';
  end if;
  if not found then
    -- The same draft sent from another tab or under a lost key.
    select * into v_earlier from public.offer_events event
    where event.organization_id = p_organization_id and event.offer_id = p_offer_id
      and event.event_type = 'sent'
      and (event.payload ->> 'fromVersion')::integer = p_expected_version
      and (event.payload ->> 'fromContentVersion')::integer = p_expected_content_version;
  end if;
  if found then
    if v_earlier.payload ->> 'channel' <> p_channel then
      raise exception 'attempt_changed';
    end if;
    return jsonb_build_object('revision', (v_earlier.payload ->> 'revision')::integer,
      'documentId', v_earlier.payload ->> 'documentId', 'replay', true);
  end if;

  if v_offer.status <> 'entwurf' then raise exception 'offer_not_editable'; end if;
  if v_offer.version <> p_expected_version or v_offer.content_version <> p_expected_content_version then
    raise exception 'offer_changed';
  end if;
  if p_document_id is null or p_storage_path is null or p_file_name is null or p_size_bytes is null
    or p_size_bytes <= 0 or p_content_hash is null or p_content_hash !~ '^[0-9a-f]{64}$'
    or p_storage_path not like p_organization_id::text || '/' || p_document_id::text || '/%'
    -- The PDF is dated the day the server rendered it; a send across midnight keeps that day.
    or p_sent_on not between (clock_timestamp() at time zone 'Europe/Berlin')::date - 1
      and (clock_timestamp() at time zone 'Europe/Berlin')::date
  then
    raise exception 'invalid_input';
  end if;
  if v_offer.valid_until < p_sent_on then raise exception 'offer_expired'; end if;
  if not exists (
    select 1 from public.offer_positions line
    where line.organization_id = p_organization_id and line.offer_id = p_offer_id
  ) then
    raise exception 'offer_empty';
  end if;
  if p_snapshot ->> 'positionTypes' is distinct from 'true' and exists (
    select 1 from public.offer_positions line
    where line.organization_id = p_organization_id and line.offer_id = p_offer_id
      and line.position_type <> 'normal'
  ) then
    raise exception 'offer_not_editable';
  end if;
  -- An older rendering printed no Nachlass or Zuschlag.
  if p_snapshot ->> 'adjustments' is distinct from 'true' and exists (
    select 1 from public.offer_positions line
    where line.organization_id = p_organization_id and line.offer_id = p_offer_id
      and line.kind = 'adjustment'
  ) then
    raise exception 'offer_not_editable';
  end if;

  -- The content as stored, with each priced Position's printed number (a text line has none)
  -- and its article or Leistung, a type other than „normal“ with an Alternativposition's
  -- Position by its printed number, and without its cost (20270501090000): a revision keeps
  -- what the customer got, never the office's calculation.
  select coalesce(jsonb_agg(jsonb_build_object(
      'number', section.position::text,
      'title', section.title,
      'netCents', section.net_cents,
      'positions', coalesce((
        with numbered as (
          select line.*, count(*) filter (where line.kind <> 'text')
            over (order by line.position) as counted
          from public.offer_positions line
          where line.organization_id = p_organization_id and line.section_id = section.id
        )
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'number', case when numbered.kind <> 'text' then section.position || '.' || numbered.counted end,
          'kind', numbered.kind, 'name', numbered.name, 'description', numbered.description,
          'quantity', numbered.quantity::text, 'unit', numbered.unit, 'unitLabel', numbered.unit_label,
          'unitPriceCents', case when numbered.kind = 'free' then numbered.unit_price_cents end,
          'priceQuantity', numbered.price_quantity,
          'taxRateBasisPoints', case when numbered.kind = 'free' then numbered.tax_rate_basis_points end,
          'amountCents', numbered.amount_cents,
          'adjustment', case when numbered.kind = 'adjustment' then jsonb_strip_nulls(jsonb_build_object(
            'direction', numbered.price_adjustment, 'scope', numbered.price_adjustment_scope,
            'percentHundredths', numbered.price_adjustment_percent_hundredths,
            'amountCents', numbered.unit_price_cents, 'taxRateBasisPoints', numbered.tax_rate_basis_points)) end,
          'taxSplit', numbered.tax_split,
          'itemId', numbered.item_id, 'leistungId', numbered.leistung_id,
          'positionType', nullif(numbered.position_type, 'normal'),
          'alternativeTo', (select section.position || '.' || base.counted from numbered base
            where base.position = numbered.alternative_to)
        )) order by numbered.position)
        from numbered
      ), '[]'::jsonb)
    ) order by section.position), '[]'::jsonb)
  into v_content
  from public.offer_sections section
  where section.organization_id = p_organization_id and section.offer_id = p_offer_id;

  select coalesce(max(revision.revision), 0) + 1 into v_revision from public.offer_revisions revision
  where revision.organization_id = p_organization_id and revision.offer_id = p_offer_id;

  -- The PDF lands in the library root, where an active name is unique: the
  -- first free `name (n).pdf`, as a Servicebericht is named
  -- (20261219113104), also when another upload takes the name meanwhile.
  v_name := btrim(p_file_name);
  loop
    if not exists (
      select 1 from public.documents document
      where document.organization_id = p_organization_id and document.folder_id is null
        and document.deleted_at is null and lower(btrim(document.display_name)) = lower(v_name)
    ) then
      begin
        insert into public.documents (
          id, organization_id, folder_id, storage_bucket, storage_path, original_file_name, display_name,
          category, mime_type, size_bytes, uploaded_by, document_date, retention_class, metadata
        ) values (
          p_document_id, p_organization_id, null, 'organization-documents', p_storage_path, v_name,
          v_name, 'offer', 'application/pdf', p_size_bytes, p_actor_id, p_sent_on, 'ten_years',
          jsonb_build_object('offerId', p_offer_id, 'revision', v_revision, 'contentHash', p_content_hash)
        );
        exit;
      exception when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
      end;
    end if;
    v_counter := v_counter + 1;
    v_name := regexp_replace(btrim(p_file_name), '\.pdf$', '', 'i') || ' (' || v_counter || ').pdf';
  end loop;
  insert into public.document_links (organization_id, document_id, offer_id, created_by)
  values (p_organization_id, p_document_id, p_offer_id, p_actor_id);
  insert into public.document_links (organization_id, document_id, client_id, created_by)
  values (p_organization_id, p_document_id, v_offer.client_id, p_actor_id);
  insert into public.document_audit_events (
    organization_id, document_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, p_document_id, p_actor_id, 'uploaded',
    jsonb_build_object('source', 'offer_send', 'offerId', p_offer_id, 'revision', v_revision,
      'storagePath', p_storage_path, 'contentHash', p_content_hash, 'clientId', v_offer.client_id)
  );
  perform public.file_document(p_actor_id, p_organization_id, p_document_id);

  insert into public.offer_revisions (
    organization_id, offer_id, revision, offer_number, title, valid_until, sent_on, channel,
    client_id, recipient_client_id, recipient_name, recipient_address, snapshot, content,
    net_cents, tax_cents, gross_cents, document_id, sent_by
  ) values (
    p_organization_id, p_offer_id, v_revision, v_offer.offer_number, v_offer.title, v_offer.valid_until,
    p_sent_on, p_channel, v_offer.client_id, v_offer.recipient_client_id, btrim(p_recipient_name),
    nullif(btrim(coalesce(p_recipient_address, '')), ''), p_snapshot, v_content,
    v_offer.net_cents, v_offer.tax_cents, v_offer.gross_cents, p_document_id, p_actor_id
  );
  update public.offers offer set
    status = 'gesendet',
    version = offer.version + 1,
    updated_by = p_actor_id
  where offer.organization_id = p_organization_id and offer.id = p_offer_id;
  insert into public.offer_events (
    organization_id, offer_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, p_offer_id, 'sent', 'gesendet', v_offer.version + 1,
    jsonb_build_object('revision', v_revision, 'channel', p_channel, 'documentId', p_document_id,
      'fromVersion', v_offer.version, 'fromContentVersion', v_offer.content_version,
      'grossCents', v_offer.gross_cents),
    p_actor_id, p_attempt_key
  );
  return jsonb_build_object('revision', v_revision, 'documentId', p_document_id, 'replay', false);
end;
$$;
revoke all on function public.send_offer(uuid, uuid, uuid, integer, integer, uuid, text, date, text, text, jsonb,
  uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.send_offer(uuid, uuid, uuid, integer, integer, uuid, text, date, text, text, jsonb,
  uuid, text, text, bigint, text) to service_role;

-- 2. As in 20270902090000; an earlier return answers only a repeat with its
-- trimmed note. An empty note and none are the same.
-- retry-key: own-comparison — beside the invoice, which it checks already, the note is all the Admin enters
create or replace function public.return_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_note text
)
returns integer
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_earlier public.invoice_events;
  v_invoice public.invoices;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_expected_version is null
    or p_attempt_key is null or char_length(v_note) > 500
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.invoice_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'returned' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    if coalesce(v_earlier.payload ->> 'note', '') <> v_note then
      raise exception 'attempt_changed';
    end if;
    return v_earlier.version;
  end if;
  v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
  if v_invoice.submitted_at is null then raise exception 'invoice_not_submitted'; end if;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_invoice.id, 'returned', 'entwurf', v_invoice.version + 1,
    jsonb_build_object('note', nullif(v_note, '')), p_actor_id, p_attempt_key
  );
  update public.invoices invoice set
    submitted_at = null,
    version = invoice.version + 1,
    updated_by = p_actor_id,
    updated_at = now()
  where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id
    and invoice.version = p_expected_version;
  return v_invoice.version + 1;
end;
$$;
revoke all on function public.return_invoice(uuid, uuid, uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.return_invoice(uuid, uuid, uuid, integer, uuid, text) to service_role;
