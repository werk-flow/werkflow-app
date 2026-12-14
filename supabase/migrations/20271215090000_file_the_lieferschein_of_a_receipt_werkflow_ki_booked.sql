-- WerkFlow KI files the Lieferschein of a receipt it booked as that receipt's
-- original (KI-18b, werk-flow/werkflow-planning#544): a filed document with
-- the retention class `ten_years`, linked to the order's Auftrag or Projekt,
-- recorded as the receipt's original. Booking, registration, link and filing commit together.
-- The class (decision 55 of werk-flow/werkflow-planning#20): the Lieferschein backs a
-- stock booking, so it is a Buchungsbeleg (AO §147, HGB §257). It is the default until an
-- adviser reviews the retention schedule at a customer's onboarding.

-- The original of a booked receipt, one at most. Its own append-only table: a receipt is
-- append-only (guard_inventory_ledger_append_only), so the booking cannot name it afterwards.
create table public.inventory_goods_receipt_originals (
  receipt_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document_id uuid not null,
  created_at timestamptz not null default now(),
  -- Ids are unique across organizations: one original per receipt, one receipt per document.
  primary key (receipt_id, organization_id),
  unique (document_id, organization_id),
  foreign key (receipt_id, organization_id) references public.inventory_goods_receipts (id, organization_id),
  foreign key (document_id, organization_id) references public.documents (id, organization_id)
);
-- The organization's key leads no other index: its deletion finds the rows through this one.
create index inventory_goods_receipt_originals_organization_id_idx
  on public.inventory_goods_receipt_originals (organization_id);
create trigger guard_inventory_goods_receipt_originals_append_only
before update or delete on public.inventory_goods_receipt_originals
for each row execute function app_private.guard_inventory_ledger_append_only();
-- RLS without a policy: read only through the server, as the receipts are.
alter table public.inventory_goods_receipt_originals enable row level security;
revoke all on table public.inventory_goods_receipt_originals from public, anon, authenticated, service_role;
grant select on table public.inventory_goods_receipt_originals to service_role;

-- Registers the copy the server staged of the receipt's Lieferschein as a
-- filed document and records it as the receipt's original. p_staged is
-- {documentId, storagePath}: a new document id and the key the server copied
-- the thread file to, inside that document's folder. The thread file must
-- still be the actor's, a document manager. The document is inserted filed, with the
-- `filed` audit entry public.file_document writes: decide_ai_card is a definer entry, and
-- file_document's lock step stays executable by service_role for the library's own filing
-- (security_boundaries.sql, condition (a)). Refusals: receipt_original_missing, and
-- not_authorized, which refuses the whole decision; every other one fails the booking.
create function app_private.file_goods_receipt_original(
  p_organization_id uuid,
  p_actor_id uuid,
  p_receipt_id uuid,
  p_order public.inventory_purchase_orders,
  p_arguments jsonb,
  p_staged jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_document_id uuid;
  v_path text := p_staged ->> 'storagePath';
  v_file public.ai_thread_files;
  v_number text := p_arguments ->> 'lieferscheinnummer';
  v_base text;
  v_extension text := '';
  v_name text;
  v_counter integer := 1;
  v_constraint text;
  v_filed public.documents;
begin
  if not app_private.is_document_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if pg_catalog.jsonb_typeof(p_staged) is distinct from 'object'
    or (p_staged ->> 'documentId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'receipt_original_missing';
  end if;
  v_document_id := (p_staged ->> 'documentId')::uuid;
  select * into v_file from public.ai_thread_files file
  where file.id = (p_arguments ->> 'dateiId')::uuid and file.organization_id = p_organization_id
    and file.user_id = p_actor_id;
  if not found or v_path is null
    or not pg_catalog.starts_with(v_path, p_organization_id::text || '/' || v_document_id::text || '/')
    or exists (select 1 from public.documents document where document.id = v_document_id) then
    raise exception 'receipt_original_missing';
  end if;

  -- The document lands in the library root, where an active name is unique: the first free
  -- `name (n)`, before a file name's extension, as the library names a copy. Another
  -- registration may take the name meanwhile: then the next one, as the library refuses only it.
  v_base := case when v_number is null then pg_catalog.btrim(v_file.file_name) else 'Lieferschein ' || v_number end;
  if v_number is null then
    v_extension := coalesce(pg_catalog.substring(v_base, '\.[A-Za-z0-9]{1,5}$'), '');
    v_base := pg_catalog.left(v_base, pg_catalog.length(v_base) - pg_catalog.length(v_extension));
  end if;
  v_name := v_base || v_extension;
  loop
    begin
      insert into public.documents (
        id, organization_id, folder_id, storage_bucket, storage_path, original_file_name, display_name,
        category, mime_type, size_bytes, uploaded_by, retention_class, metadata, filed_at, filed_by
      ) values (
        v_document_id, p_organization_id, null, 'organization-documents', v_path, v_file.file_name, v_name,
        'other', v_file.mime_type, v_file.size_bytes, p_actor_id, 'ten_years',
        pg_catalog.jsonb_build_object('goodsReceiptId', p_receipt_id, 'aiThreadFileId', v_file.id),
        pg_catalog.now(), p_actor_id
      )
      returning * into v_filed;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
      v_counter := v_counter + 1;
      v_name := v_base || ' (' || v_counter || ')' || v_extension;
    end;
  end loop;
  if p_order.job_id is not null or p_order.project_id is not null then
    insert into public.document_links (organization_id, document_id, job_id, project_id, created_by)
    -- One target a link: the Auftrag, otherwise the Projekt.
    values (p_organization_id, v_document_id, p_order.job_id,
      case when p_order.job_id is null then p_order.project_id end, p_actor_id);
  end if;
  insert into public.document_audit_events (
    organization_id, document_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, v_document_id, p_actor_id, 'uploaded',
    pg_catalog.jsonb_build_object('source', 'ai_goods_receipt', 'goodsReceiptId', p_receipt_id,
      'storagePath', v_path, 'jobId', p_order.job_id, 'projectId', p_order.project_id)
  );
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, v_document_id, null, p_actor_id, 'filed',
    pg_catalog.jsonb_build_object(
      'documentDate', v_filed.document_date, 'retentionClass', v_filed.retention_class,
      'retentionEndsOn', v_filed.retention_ends_on, 'versionNumber', v_filed.current_version_number,
      'storagePath', v_filed.storage_path
    )
  );
  insert into public.inventory_goods_receipt_originals (receipt_id, organization_id, document_id)
  values (p_receipt_id, p_organization_id, v_document_id);
end;
$$;
revoke all on function app_private.file_goods_receipt_original(uuid, uuid, uuid,
  public.inventory_purchase_orders, jsonb, jsonb) from public, anon, authenticated, service_role;

-- As in 20271214090000_book_a_goods_receipt_proposed_by_werkflow_ki.sql, and p_decision also
-- carries `staged`, the server's copy of the Lieferschein, which the booking files as its original.
-- A p_decision without the key, the previous release's call, books without one.
create or replace function app_private.book_goods_receipt_from_ai_approval(
  p_organization_id uuid,
  p_actor_id uuid,
  p_approval_id uuid,
  p_decision jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_arguments jsonb := p_decision -> 'arguments';
  v_correction jsonb := p_decision -> 'correction';
  v_approval public.ai_approvals;
  v_lines jsonb;
  v_booked jsonb;
  v_order public.inventory_purchase_orders;
  v_receipt_id uuid;
begin
  v_approval := app_private.lock_ai_approval(p_organization_id, p_actor_id, p_approval_id,
    'wareneingang_vorschlagen', v_arguments);
  if v_approval.status = 'executed' then return false; end if;
  if exists (
    select 1 from public.ai_approvals sibling
    where sibling.thread_id = v_approval.thread_id and sibling.organization_id = p_organization_id
      and pg_catalog.split_part(sibling.item_key, ':tool:', 1) = pg_catalog.split_part(v_approval.item_key, ':tool:', 1)
      and sibling.id <> v_approval.id and sibling.tool_name = 'wareneingang_vorschlagen'
  ) then
    raise exception 'ai_receipt_per_card';
  end if;

  -- The correction names the bound lines in their order and changes only quantity and unit.
  v_lines := v_arguments -> 'positionen';
  if v_correction is not null and pg_catalog.jsonb_typeof(v_correction) <> 'null' then
    -- OR does not stop at its first true operand: each check that would raise on
    -- a wrong JSON type runs only once that type is known.
    if pg_catalog.jsonb_typeof(v_correction) <> 'array' then raise exception 'ai_correction_invalid'; end if;
    if pg_catalog.jsonb_array_length(v_correction) <> pg_catalog.jsonb_array_length(v_lines)
      or exists (
        select 1
        from pg_catalog.jsonb_array_elements(v_lines) with ordinality bound(value, position)
        left join pg_catalog.jsonb_array_elements(v_correction) with ordinality corrected(value, position)
          on corrected.position = bound.position
        cross join lateral (select case when pg_catalog.jsonb_typeof(corrected.value -> 'menge') = 'number'
          then (corrected.value ->> 'menge')::numeric end as quantity) corrected_quantity
        where pg_catalog.jsonb_typeof(corrected.value) is distinct from 'object'
          or (select pg_catalog.array_agg(key order by key) from pg_catalog.jsonb_object_keys(
              case when pg_catalog.jsonb_typeof(corrected.value) = 'object' then corrected.value else '{}' end) key)
            is distinct from array['bestellpositionId', 'einheit', 'menge']
          or corrected.value ->> 'bestellpositionId' is distinct from bound.value ->> 'bestellpositionId'
          or coalesce(corrected.value ->> 'einheit', '') not in ('bestellt', 'basis')
          or corrected_quantity.quantity is null
          or corrected_quantity.quantity not between 0.001 and 999999999.999
          or corrected_quantity.quantity <> round(corrected_quantity.quantity, 3)
      )
    then
      raise exception 'ai_correction_invalid';
    end if;
    v_lines := v_correction;
  end if;

  -- Each line in the order unit or the base unit it names; book_goods_receipt checks both under its lock.
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'orderLineId', line.id, 'quantity', (entry.value -> 'menge'),
      'unit', case entry.value ->> 'einheit' when 'bestellt' then line.unit else line.base_unit end)
      order by entry.position)
    into v_booked
  from pg_catalog.jsonb_array_elements(v_lines) with ordinality entry(value, position)
  left join public.inventory_purchase_order_lines line
    on line.id = (entry.value ->> 'bestellpositionId')::uuid and line.organization_id = p_organization_id
      and line.order_id = (v_arguments ->> 'bestellungId')::uuid;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_booked) booked where booked.value ->> 'orderLineId' is null) then
    raise exception 'order_line_not_found';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_booked) booked where booked.value ->> 'unit' is null) then
    raise exception 'receipt_unit_unknown';
  end if;

  v_receipt_id := public.book_goods_receipt(
    p_organization_id, p_actor_id, (v_arguments ->> 'bestellungId')::uuid, v_approval.id, v_booked,
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'orderLineId', shown.value ->> 'bestellpositionId', 'receivedBaseQuantity', shown.value -> 'menge')
        order by shown.position)
      from pg_catalog.jsonb_array_elements(v_arguments -> 'erhalten') with ordinality shown(value, position)),
    null, v_arguments ->> 'lieferscheinnummer', null, 'lieferschein', (v_arguments ->> 'dateiId')::uuid
  );
  select * into v_order from public.inventory_purchase_orders purchase_order
  where purchase_order.id = (v_arguments ->> 'bestellungId')::uuid and purchase_order.organization_id = p_organization_id;
  -- The Lieferschein becomes the receipt's filed original in the same transaction: a booked
  -- receipt never lacks it. A receipt the same file already booked keeps the original it has.
  -- The previous release's call carries no `staged` key and books as before, without an
  -- original, so an approval made while both releases serve still runs; the app from this
  -- release on always sends the key, and a null or invalid copy refuses the booking.
  if p_decision ? 'staged' and not exists (select 1 from public.inventory_goods_receipt_originals original
      where original.receipt_id = v_receipt_id and original.organization_id = p_organization_id) then
    perform app_private.file_goods_receipt_original(p_organization_id, p_actor_id, v_receipt_id, v_order,
      v_arguments, p_decision -> 'staged');
  end if;
  -- The booking's and the filing's locks may have waited: access and the approval must still hold
  -- on the wall clock now.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'ai_actor_without_access';
  end if;
  if v_approval.expires_at <= pg_catalog.clock_timestamp() then raise exception 'ai_approval_expired'; end if;
  update public.ai_approvals approval set status = 'executed', decided_at = now()
  where approval.id = v_approval.id
  returning * into v_approval;
  -- The card shows what was booked: a corrected line its quantity and unit, and what was proposed.
  update public.ai_thread_items item
  set body = pg_catalog.jsonb_set(item.body, '{approval,receipt,lines}', (
    select pg_catalog.jsonb_agg(case
        when booked.value is null or booked.value = proposed.value then shown.value
        else shown.value || pg_catalog.jsonb_build_object(
          'quantity', booked.value -> 'menge', 'unit', booked.value -> 'einheit',
          'marks', pg_catalog.jsonb_build_array('Korrigiert. Vorgeschlagen: '
            || pg_catalog.replace(pg_catalog.trim_scale((proposed.value ->> 'menge')::numeric)::text, '.', ',')
            || ' ' || coalesce(case when proposed.value ->> 'einheit' = 'bestellt'
              then shown.value #>> '{orderUnit,label}' end, shown.value ->> 'baseUnit')))
      end order by shown.position)
    from pg_catalog.jsonb_array_elements(item.body #> '{approval,receipt,lines}') with ordinality shown(value, position)
    left join pg_catalog.jsonb_array_elements(v_lines) booked(value)
      on booked.value ->> 'bestellpositionId' = shown.value ->> 'orderLineId'
    left join pg_catalog.jsonb_array_elements(v_arguments -> 'positionen') proposed(value)
      on proposed.value ->> 'bestellpositionId' = shown.value ->> 'orderLineId'))
  where v_lines is distinct from v_arguments -> 'positionen'
    and item.thread_id = v_approval.thread_id and item.organization_id = p_organization_id
    and item.idempotency_key = v_approval.item_key and item.kind = 'tool_call'
    and pg_catalog.jsonb_typeof(item.body #> '{approval,receipt,lines}') = 'array';
  perform app_private.show_ai_approval(v_approval, pg_catalog.jsonb_build_object(
    'label', 'Bestellung ' || coalesce(v_order.supplier_order_number, 'öffnen'),
    'href', '/inventar/bestellungen/' || v_order.id
  ));
  return true;
end;
$$;
revoke all on function app_private.book_goods_receipt_from_ai_approval(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;
