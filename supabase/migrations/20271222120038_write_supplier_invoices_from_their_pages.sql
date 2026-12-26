-- What the pages for incoming invoices write (werk-flow/werkflow-planning#1328).
--
-- 1. An upload becomes a document of the library and a supplier invoice in one call. A refused duplicate undoes
--    both, so no document is left and none is ever deleted. Its detail names the known invoices.
-- 2. A correction takes the supplier as a name. The organization's other unchecked invoices with the same VAT id
--    and no supplier then get it as a proposal.
-- 3. The last day for Skonto is saved alone, beside the values the version before had.
-- 4. The findings about sums per tax rate and of the lines compare sums, so another rate or order answers none of them.
-- What no screen calls yet stays in app_private. Safe for the previous release: it has no supplier invoices, and
-- every signature and right it could call stays.

-- The one supplier a seller's VAT id stands for on the organization's other invoices, or null for none or several.
create function app_private.supplier_of_vat_id(p_organization_id uuid, p_vat_id text, p_except_id uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select case when count(distinct r.supplier_id) = 1 then (array_agg(r.supplier_id))[1] end
  from public.supplier_invoices i
  cross join lateral app_private.current_supplier_invoice_revision(i.organization_id, i.id) r
  where i.organization_id = p_organization_id and i.id is distinct from p_except_id and i.state <> 'rejected'
    and r.supplier_id is not null
    and app_private.stated_number_key(r.seller_vat_id) = app_private.stated_number_key(p_vat_id);
$$;
revoke all on function app_private.supplier_of_vat_id(uuid, text, uuid) from public, anon, authenticated, service_role;

-- A version's values in the shape write_supplier_invoice_version takes, for a next version that keeps them. Null for
-- none.
create function app_private.supplier_invoice_values(p_organization_id uuid, p_revision_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select to_jsonb(r) - array['id', 'organization_id', 'supplier_invoice_id', 'version', 'value_source', 'created_by',
      'created_at']
    || jsonb_build_object('taxes', app_private.supplier_invoice_tax_rows(p_organization_id, r.id), 'lines', coalesce((
      select jsonb_agg(to_jsonb(line) - array['id', 'organization_id', 'revision_id', 'position'] order by line.position)
      from public.supplier_invoice_lines line
      where line.organization_id = p_organization_id and line.revision_id = r.id), '[]'))
  from public.supplier_invoice_revisions r
  where r.id = p_revision_id and r.organization_id = p_organization_id;
$$;
revoke all on function app_private.supplier_invoice_values(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_values(uuid, uuid) to service_role;

-- Gives the supplier, as a proposal, to every invoice to check that states this VAT id and has none. Each gets its
-- next version with its other values as they were, and a history entry. One stays without a supplier when it would
-- become a duplicate, and one that somebody saves or decides at this moment is left to that person.
create function app_private.propose_supplier_to_unchecked_invoices(
  p_actor_id uuid, p_organization_id uuid, p_supplier_id uuid, p_vat_id text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_version integer;
  v_given public.supplier_invoice_revisions;
begin
  for v_id in
    select i.id from public.supplier_invoices i
    cross join lateral app_private.current_supplier_invoice_revision(i.organization_id, i.id) r
    where i.organization_id = p_organization_id and i.state = 'to_check' and r.supplier_id is null
      and app_private.stated_number_key(r.seller_vat_id) = app_private.stated_number_key(p_vat_id)
    order by i.created_at, i.id
  loop
    select i.version into v_version from public.supplier_invoices i
    where i.id = v_id and i.organization_id = p_organization_id and i.state = 'to_check' for update skip locked;
    continue when not found;
    -- Read again under the lock.
    v_given := app_private.current_supplier_invoice_revision(p_organization_id, v_id);
    continue when v_given.supplier_id is not null or app_private.stated_number_key(v_given.seller_vat_id)
      is distinct from app_private.stated_number_key(p_vat_id);
    begin
      perform app_private.write_supplier_invoice_version(p_actor_id, p_organization_id, v_id, v_version,
        gen_random_uuid(), v_given.value_source, app_private.supplier_invoice_values(p_organization_id, v_given.id)
          || jsonb_build_object('supplier_id', p_supplier_id, 'supplier_proposed', true));
    exception when raise_exception then
      if sqlerrm <> 'supplier_invoice_duplicate' then raise; end if;
    end;
  end loop;
end $$;
revoke all on function app_private.propose_supplier_to_unchecked_invoices(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;

-- As 20271222120035_read_supplier_invoices_for_their_pages.sql, with these changes. A correction can name its supplier
-- in `supplier_name`: the one of that name, case aside, or a new one, by the rule of the article form.
-- `supplier_proposed` keeps the mark of a version that is carried on. The lock of the organization comes before the
-- supplier is looked up. A refused duplicate names the found invoices in its detail. An assigned supplier is proposed
-- to the seller's other unchecked invoices.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
create or replace function app_private.write_supplier_invoice_version(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_value_source text, p_values jsonb, p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null,
  p_document_id uuid default null, p_content_hash text default null, p_reading jsonb default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_version integer;
  v_before public.supplier_invoice_revisions;
  v_after public.supplier_invoice_revisions;
  v_found uuid[];
  v_document public.documents;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  if p_expected_version = 0 then
    select * into v_document from public.documents d where d.id = p_document_id and d.organization_id = p_organization_id
      and d.deleted_at is null and d.filed_at is not null for update;
    if not found then raise exception 'document_not_found'; end if;
    -- Evidence of an Arbeitsnachweis stays readable on its job after the link is gone.
    if exists (select 1 from public.document_links l
        where l.document_id = p_document_id and l.organization_id = p_organization_id)
      or exists (select 1 from public.work_artifact_revision_documents evidence
        where evidence.document_id = p_document_id and evidence.organization_id = p_organization_id)
      or exists (select 1 from public.personnel_documents protected
        where protected.document_id = p_document_id and protected.organization_id = p_organization_id) then
      raise exception 'document_linked';
    end if;
    if v_document.retention_class is null then raise exception 'document_filed'; end if;
    insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, created_by)
    values (p_supplier_invoice_id, p_organization_id, p_document_id, p_content_hash, p_actor_id);
  end if;
  perform app_private.lock_supplier_invoice(p_organization_id, p_supplier_invoice_id, p_expected_version);
  -- One writer at a time in an organization, so two sessions never both miss the other's invoice, supplier or number.
  perform pg_advisory_xact_lock(hashtextextended('supplier_invoices:' || p_organization_id::text, 0));
  v_version := p_expected_version + 1;
  v_before := app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id);
  if (p_values is null) <> (p_value_source is null) or (p_values is null and p_expected_version > 0)
    or p_values - array['kind', 'supplier_id', 'supplier_name', 'supplier_proposed', 'seller_name', 'seller_vat_id',
      'seller_tax_number', 'invoice_number',
      'issue_date', 'due_date', 'skonto_until', 'service_start', 'service_end', 'order_number', 'net_cents', 'tax_cents',
      'gross_cents', 'prepaid_cents', 'taxes', 'lines'] <> '{}'
    or p_values ? 'supplier_name' and (p_expected_version = 0 or p_values ? 'supplier_id'
      or coalesce(p_values ->> 'supplier_name', '') !~ '[^\s\u00a0\u2007\u202f\ufeff]' or char_length(p_values ->> 'supplier_name') > 300)
    or jsonb_typeof(p_values -> 'taxes') <> 'array' or jsonb_typeof(p_values -> 'lines') <> 'array'
    or exists (select 1 from jsonb_array_elements(p_values -> 'taxes') tax
      where tax - array['tax_category', 'tax_rate_basis_points', 'net_cents', 'tax_cents'] <> '{}')
    or exists (select 1 from jsonb_array_elements(p_values -> 'lines') line
      where line - array['article_number', 'name', 'description', 'order_number', 'quantity', 'unit', 'unit_price_cents',
        'price_quantity', 'net_cents', 'tax_category', 'tax_rate_basis_points'] <> '{}')
    -- A nested value would become text, and the order of a date's parts would depend on the session.
    or exists (select 1 from (select p_values - array['taxes', 'lines']
        union all select jsonb_array_elements(p_values -> 'taxes')
        union all select jsonb_array_elements(p_values -> 'lines')) part(content), jsonb_each(part.content) field
      where jsonb_typeof(field.value) in ('object', 'array')
        or (field.key in ('issue_date', 'due_date', 'skonto_until', 'service_start', 'service_end')
          and field.value #>> '{}' !~ '^\d{4}-\d\d-\d\d$'))
  then
    raise exception 'invalid_input';
  end if;

  if p_values is not null then
    v_after := jsonb_populate_record(null::public.supplier_invoice_revisions, p_values);
    if p_values ? 'supplier_name' then
      -- Trimmed as the article form does it: white space \s leaves out, as a copied text ends with, would make a
      -- second supplier that looks the same.
      v_after.supplier_id := app_private.ensure_inventory_supplier(p_organization_id,
        regexp_replace(p_values ->> 'supplier_name', '^[\s\u00a0\u2007\u202f\ufeff]+|[\s\u00a0\u2007\u202f\ufeff]+$', '', 'g'));
      v_after.supplier_proposed := false;
    elsif not p_values ? 'supplier_id' then
      v_after.supplier_id := app_private.supplier_of_vat_id(p_organization_id, v_after.seller_vat_id, p_supplier_invoice_id);
      v_after.supplier_proposed := true;
    end if;
    insert into public.supplier_invoice_revisions (organization_id, supplier_invoice_id, version, value_source, kind,
      supplier_id, supplier_proposed, seller_name, seller_vat_id, seller_tax_number, invoice_number, issue_date, due_date,
      skonto_until, service_start, service_end, order_number, net_cents, tax_cents, gross_cents, prepaid_cents, created_by)
    values (p_organization_id, p_supplier_invoice_id, v_version, p_value_source, v_after.kind, v_after.supplier_id,
      v_after.supplier_id is not null and coalesce(v_after.supplier_proposed, false), v_after.seller_name,
      v_after.seller_vat_id,
      v_after.seller_tax_number, v_after.invoice_number, v_after.issue_date, v_after.due_date, v_after.skonto_until,
      v_after.service_start, v_after.service_end, v_after.order_number, v_after.net_cents, v_after.tax_cents,
      v_after.gross_cents, v_after.prepaid_cents, p_actor_id)
    returning * into v_after;
    insert into public.supplier_invoice_taxes (organization_id, revision_id, tax_category, tax_rate_basis_points,
      net_cents, tax_cents)
    select p_organization_id, v_after.id, tax.tax_category, tax.tax_rate_basis_points, tax.net_cents, tax.tax_cents
    from jsonb_populate_recordset(null::public.supplier_invoice_taxes, p_values -> 'taxes') tax;
    insert into public.supplier_invoice_lines (organization_id, revision_id, position, article_number, name, description,
      order_number, quantity, unit, unit_price_cents, price_quantity, net_cents, tax_category, tax_rate_basis_points)
    select p_organization_id, v_after.id, given.ordinality, line.article_number, line.name, line.description,
      line.order_number, line.quantity, line.unit, line.unit_price_cents, coalesce(line.price_quantity, 1),
      line.net_cents, line.tax_category, line.tax_rate_basis_points
    from jsonb_array_elements(p_values -> 'lines') with ordinality given
    cross join lateral jsonb_populate_record(null::public.supplier_invoice_lines, given.value) line;
  end if;

  select coalesce(array_agg(found.supplier_invoice_id), '{}') into v_found
  from app_private.match_supplier_invoices(p_organization_id, p_content_hash, v_after.supplier_id,
    v_after.invoice_number, null, null, p_supplier_invoice_id) found
  where found.same_file or (v_before.supplier_id, lower(regexp_replace(v_before.invoice_number, '\s', '', 'g')))
    is distinct from (v_after.supplier_id, lower(regexp_replace(v_after.invoice_number, '\s', '', 'g')));
  if not v_found <@ coalesce(p_duplicate_of_ids, '{}') then
    raise exception 'supplier_invoice_duplicate' using detail = to_jsonb(v_found)::text;
  end if;
  if v_found <> '{}' and coalesce(p_duplicate_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;

  insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, reason,
    duplicate_of_ids, actor_id, attempt_key, reading)
  select p_organization_id, i.id, case p_expected_version when 0 then 'registered' else 'reviewed' end, i.state,
    v_version, case when v_found <> '{}' then p_duplicate_reason end, v_found, p_actor_id, p_attempt_key,
    p_reading
  from public.supplier_invoices i where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  update public.supplier_invoices i set version = v_version
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;

  -- A person assigned this supplier, or gave the VAT id of the assigned one: the others of that seller follow.
  if v_after.supplier_id is not null and v_after.seller_vat_id is not null and not v_after.supplier_proposed
    and (v_before.supplier_id, app_private.stated_number_key(v_before.seller_vat_id))
      is distinct from (v_after.supplier_id, app_private.stated_number_key(v_after.seller_vat_id)) then
    if app_private.supplier_of_vat_id(p_organization_id, v_after.seller_vat_id, null) = v_after.supplier_id then
      perform app_private.propose_supplier_to_unchecked_invoices(p_actor_id, p_organization_id, v_after.supplier_id,
        v_after.seller_vat_id);
    end if;
  end if;
  return v_version;
exception
  when foreign_key_violation then raise exception 'supplier_not_found';
  when data_exception or check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;

-- Saves the last day for Skonto alone, or takes it away with null. Every other value stays as the version before had
-- it, and so does its source: a day in values that were read was typed, because the reader never takes one from a
-- file, and the history names who gave it. Answers the new version. Refusals: not_authorized, attempt_changed,
-- supplier_invoice_not_found, stale_version, supplier_invoice_decided, invalid_input (also for an invoice without
-- values).
create function app_private.set_supplier_invoice_skonto_day(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_skonto_until date
)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_given public.supplier_invoice_revisions;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'set_supplier_invoice_skonto_day',
    jsonb_build_array(p_supplier_invoice_id, p_expected_version, p_skonto_until)) then
    return p_expected_version + 1;
  end if;
  -- Version 0 is the registration's.
  if p_expected_version = 0 then raise exception 'stale_version'; end if;
  -- The write refuses another version than the expected one, so these are that version's values.
  v_given := app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id);
  return app_private.write_supplier_invoice_version(p_actor_id, p_organization_id, p_supplier_invoice_id,
    p_expected_version, p_attempt_key, v_given.value_source,
    app_private.supplier_invoice_values(p_organization_id, v_given.id) || jsonb_build_object('skonto_until', p_skonto_until));
end $$;
revoke all on function app_private.set_supplier_invoice_skonto_day(uuid, uuid, uuid, integer, uuid, date)
  from public, anon, authenticated;
grant execute on function app_private.set_supplier_invoice_skonto_day(uuid, uuid, uuid, integer, uuid, date) to service_role;

-- As 20271222120035_read_supplier_invoices_for_their_pages.sql, with p_upload: a file that is no document yet. Its
-- document is created here, in the library's root, before the registration files it. Every refusal undoes both, so a
-- refused duplicate leaves no document, and one that was in the library before stays as it was. Further refusals:
-- those of finalize_document_upload. The added parameter needs a new function; a call without it works as before.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
drop function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text, jsonb);
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
create function public.register_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_document_id uuid, p_storage_path text,
  p_content_hash text, p_value_source text default null, p_values jsonb default null,
  p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null, p_reading jsonb default null,
  p_upload jsonb default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid := gen_random_uuid();
  v_document public.documents;
  v_date date;
  v_is_read constant boolean := coalesce(p_value_source = 'structured', false);
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Before the claim: a second try of a registered upload is told so, and then sends the document's own key.
  if p_upload is not null then
    perform public.finalize_document_upload(p_actor_id, p_organization_id, p_document_id, null, p_storage_path,
      p_upload ->> 'original_file_name', p_upload ->> 'original_file_name', 'invoice', p_upload ->> 'mime_type',
      (p_upload ->> 'size_bytes')::bigint, null, null);
  end if;
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'register_supplier_invoice',
    jsonb_build_array(p_document_id, p_storage_path, p_content_hash, case when not v_is_read then p_value_source end,
      case when not v_is_read then p_values
        when p_values ? 'supplier_id' then jsonb_build_object('supplier_id', p_values -> 'supplier_id') end,
      p_duplicate_of_ids, p_duplicate_reason));
  if not v_first then
    select e.supplier_invoice_id into strict v_id from public.supplier_invoice_events e
    where e.organization_id = p_organization_id and e.attempt_key = p_attempt_key;
    return v_id;
  end if;
  if p_content_hash is null or p_content_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_input'; end if;
  select * into v_document from public.documents d
  where d.id = p_document_id and d.organization_id = p_organization_id and d.deleted_at is null for update;
  if not found then raise exception 'document_not_found'; end if;
  if v_document.storage_path is distinct from p_storage_path then raise exception 'document_changed'; end if;
  if v_document.filed_at is null then
    v_date := (jsonb_populate_record(null::public.supplier_invoice_revisions, p_values)).issue_date;
    if v_date is null or v_date not between date '1900-01-01'
      and ((clock_timestamp() at time zone 'Europe/Berlin')::date + interval '1 year')::date then
      v_date := v_document.document_date;
    end if;
    perform public.update_document_retention(p_actor_id, p_organization_id, p_document_id, v_date, 'ten_years');
    perform public.file_document(p_actor_id, p_organization_id, p_document_id);
  end if;
  perform app_private.write_supplier_invoice_version(p_actor_id, p_organization_id, v_id, 0, p_attempt_key,
    p_value_source, p_values, p_duplicate_of_ids, p_duplicate_reason, p_document_id, p_content_hash,
    p_reading);
  return v_id;
exception when data_exception then raise exception 'invalid_input';
end $$;
revoke all on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text,
  jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text,
  jsonb, jsonb) to service_role;

-- What a person needs to recognize the invoices that a refused duplicate names in its detail, the oldest first.
create function public.get_known_supplier_invoices(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_ids uuid[]
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'state', i.state, 'registered_at', i.created_at,
      'supplier_name', supplier.name, 'invoice_number', r.invoice_number, 'gross_cents', r.gross_cents)
      order by i.created_at, i.id), '[]')
    from public.supplier_invoices i
    left join lateral app_private.current_supplier_invoice_revision(p_organization_id, i.id) r on true
    left join public.inventory_suppliers supplier
      on supplier.id = r.supplier_id and supplier.organization_id = p_organization_id
    where i.organization_id = p_organization_id and i.id = any (p_supplier_invoice_ids));
end $$;
revoke all on function public.get_known_supplier_invoices(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.get_known_supplier_invoices(uuid, uuid, uuid[]) to service_role;

-- As 20271222120035_read_supplier_invoices_for_their_pages.sql; the two findings per tax rate compare the sum of the
-- document with the sum of its tax rows, as the reader does: no row counts as zero. The total of the lines is answered by
-- another sum, or by fewer lines without an amount than the document had.
create or replace function app_private.open_supplier_invoice_findings(p_organization_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(finding.value order by finding.ordinality), '[]')
  from public.supplier_invoice_events entry
  cross join lateral jsonb_array_elements(entry.reading -> 'findings') with ordinality finding
  left join public.supplier_invoice_revisions stated on stated.organization_id = p_organization_id
    and stated.supplier_invoice_id = p_supplier_invoice_id and stated.version = 1
  left join lateral app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id) given on true
  cross join lateral (
    select coalesce(sum(t.net_cents), 0) as net_cents, coalesce(sum(t.tax_cents), 0) as tax_cents from public.supplier_invoice_taxes t
    where t.organization_id = p_organization_id and t.revision_id = stated.id
  ) stated_taxes
  cross join lateral (
    select coalesce(sum(t.net_cents), 0) as net_cents, coalesce(sum(t.tax_cents), 0) as tax_cents from public.supplier_invoice_taxes t
    where t.organization_id = p_organization_id and t.revision_id = given.id
  ) given_taxes
  where entry.organization_id = p_organization_id and entry.supplier_invoice_id = p_supplier_invoice_id
    and entry.version = 1
    and case
      when finding.value ->> 'kind' = 'format' then given.id is null
      when finding.value ->> 'code' = 'gross_total' then (given.net_cents, given.tax_cents, given.gross_cents)
        is not distinct from (stated.net_cents, stated.tax_cents, stated.gross_cents)
      when finding.value ->> 'code' = 'net_by_tax_rate' then
        (given.net_cents, given_taxes.net_cents) is not distinct from (stated.net_cents, stated_taxes.net_cents)
      when finding.value ->> 'code' = 'tax_by_tax_rate' then
        (given.tax_cents, given_taxes.tax_cents) is not distinct from (stated.tax_cents, stated_taxes.tax_cents)
      when finding.value ->> 'code' = 'net_total' then given.net_cents is not distinct from stated.net_cents
      -- With all three stated, the total of the lines is the missing one.
      when finding.value ->> 'code' = 'total_missing' then given.net_cents + given.tax_cents + given.gross_cents is null
        or stated.net_cents + stated.tax_cents + stated.gross_cents is not null
      when finding.value ->> 'code' = 'line_total' then (
        select coalesce(sum(line.net_cents) filter (where line.revision_id = given.id), 0)
            = coalesce(sum(line.net_cents) filter (where line.revision_id = stated.id), 0)
          and count(*) filter (where line.revision_id = given.id and line.net_cents is null)
            >= count(*) filter (where line.revision_id = stated.id and line.net_cents is null)
        from public.supplier_invoice_lines line
        where line.organization_id = p_organization_id and line.revision_id in (stated.id, given.id))
      when finding.value ->> 'code' = 'skonto_terms' then given.skonto_until is not distinct from stated.skonto_until
      when finding.value ->> 'code' = 'several_due_dates' then given.due_date is not distinct from stated.due_date
      when finding.value ->> 'code' = 'several_delivery_dates' then (given.service_start, given.service_end)
        is not distinct from (stated.service_start, stated.service_end)
      else true end;
$$;

-- As 20271222120035_read_supplier_invoices_for_their_pages.sql, with `supplier_proposed`: whether that version's
-- supplier came from the seller's VAT id.
create or replace function app_private.supplier_invoice_history(p_organization_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('event_type', entry.event_type, 'state', entry.state, 'version', entry.version,
    'reason', entry.reason, 'duplicate_of_ids', entry.duplicate_of_ids, 'created_at', entry.created_at,
    'actor_name', nullif(btrim(concat_ws(' ', actor.first_name, actor.last_name)), ''),
    'value_source', given.value_source, 'supplier_proposed', given.supplier_proposed,
    'changed', case when before.id is not null and given.id is not null then (
      select coalesce(jsonb_object_agg(field.key, field.value), '{}')
      from jsonb_each(to_jsonb(given) - array['id', 'version', 'value_source', 'supplier_proposed', 'created_by',
        'created_at']) field
      where to_jsonb(before) -> field.key is distinct from field.value) end)
    order by entry.version)
  from public.supplier_invoice_events entry
  left join public.profiles actor on actor.id = entry.actor_id
  left join public.supplier_invoice_revisions given on given.organization_id = p_organization_id
    and given.supplier_invoice_id = p_supplier_invoice_id and given.version = entry.version
  left join lateral (
    select r.* from public.supplier_invoice_revisions r
    where r.organization_id = p_organization_id and r.supplier_invoice_id = p_supplier_invoice_id
      and r.version < entry.version
    order by r.version desc limit 1
  ) before on true
  where entry.organization_id = p_organization_id and entry.supplier_invoice_id = p_supplier_invoice_id;
$$;
