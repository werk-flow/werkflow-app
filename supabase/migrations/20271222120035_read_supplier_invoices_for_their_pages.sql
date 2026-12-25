-- What the pages for incoming invoices read (werk-flow/werkflow-planning#1328): one page of the list, and one
-- invoice with everything its page shows.
--
-- 1. The history entry of a registration keeps what the reader found in the file. The reader answers no version of
--    the values for a file it cannot read, so the entry is the only row that every version has.
-- 2. What is open is computed: a finding the office answered, a possible duplicate, the deadline and whether an
--    invoice can be approved. The approval itself asks the same function.
-- 3. Both readers are for the server alone and recheck the actor. They stay in app_private until a screen calls them.
-- Safe for the previous release: it has no supplier invoices. A call without the new last argument still resolves.

alter table public.supplier_invoice_events add column reading jsonb;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
alter table public.supplier_invoice_events add constraint supplier_invoice_events_reading_check check (
  reading is null or (event_type = 'registered' and jsonb_typeof(reading -> 'rule_check') = 'string'
    and jsonb_typeof(reading -> 'findings') = 'array') is true) not valid;
comment on column public.supplier_invoice_events.reading is
  'What the server found when it read the file at the registration: rule_check and findings, both fixed codes.';

-- As 20271222120015_record_supplier_invoice_payments.sql, with p_reading for the history entry.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
drop function app_private.write_supplier_invoice_version(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[], text, uuid, text);
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
create function app_private.write_supplier_invoice_version(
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
  v_version := p_expected_version + 1;
  v_before := app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id);
  if (p_values is null) <> (p_value_source is null) or (p_values is null and p_expected_version > 0)
    or p_values - array['kind', 'supplier_id', 'seller_name', 'seller_vat_id', 'seller_tax_number', 'invoice_number',
      'issue_date', 'due_date', 'skonto_until', 'service_start', 'service_end', 'order_number', 'net_cents', 'tax_cents',
      'gross_cents', 'prepaid_cents', 'taxes', 'lines'] <> '{}'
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
    if not p_values ? 'supplier_id' and v_after.seller_vat_id is not null then
      select case when count(distinct r.supplier_id) = 1 then (array_agg(r.supplier_id))[1] end into v_after.supplier_id
      from public.supplier_invoices i
      cross join lateral app_private.current_supplier_invoice_revision(i.organization_id, i.id) r
      where i.organization_id = p_organization_id and i.id <> p_supplier_invoice_id and i.state <> 'rejected'
        and r.supplier_id is not null
        and lower(regexp_replace(r.seller_vat_id, '\s', '', 'g'))
          = lower(regexp_replace(v_after.seller_vat_id, '\s', '', 'g'));
    end if;
    insert into public.supplier_invoice_revisions (organization_id, supplier_invoice_id, version, value_source, kind,
      supplier_id, supplier_proposed, seller_name, seller_vat_id, seller_tax_number, invoice_number, issue_date, due_date,
      skonto_until, service_start, service_end, order_number, net_cents, tax_cents, gross_cents, prepaid_cents, created_by)
    values (p_organization_id, p_supplier_invoice_id, v_version, p_value_source, v_after.kind, v_after.supplier_id,
      not p_values ? 'supplier_id' and v_after.supplier_id is not null, v_after.seller_name, v_after.seller_vat_id,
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

  -- One check at a time in an organization, so two sessions never both miss the other's invoice.
  perform pg_advisory_xact_lock(hashtextextended('supplier_invoices:' || p_organization_id::text, 0));
  select coalesce(array_agg(found.supplier_invoice_id), '{}') into v_found
  from app_private.match_supplier_invoices(p_organization_id, p_content_hash, v_after.supplier_id,
    v_after.invoice_number, null, null, p_supplier_invoice_id) found
  where found.same_file or (v_before.supplier_id, lower(regexp_replace(v_before.invoice_number, '\s', '', 'g')))
    is distinct from (v_after.supplier_id, lower(regexp_replace(v_after.invoice_number, '\s', '', 'g')));
  if not v_found <@ coalesce(p_duplicate_of_ids, '{}') then raise exception 'supplier_invoice_duplicate'; end if;
  if v_found <> '{}' and coalesce(p_duplicate_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;

  insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, reason,
    duplicate_of_ids, actor_id, attempt_key, reading)
  select p_organization_id, i.id, case p_expected_version when 0 then 'registered' else 'reviewed' end, i.state,
    v_version, case when v_found <> '{}' then p_duplicate_reason end, v_found, p_actor_id, p_attempt_key,
    p_reading
  from public.supplier_invoices i where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  update public.supplier_invoices i set version = v_version
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  return v_version;
exception
  when foreign_key_violation then raise exception 'supplier_not_found';
  when data_exception or check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_supplier_invoice_version(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[],
  text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app_private.write_supplier_invoice_version(uuid, uuid, uuid, integer, uuid, text, jsonb,
  uuid[], text, uuid, text, jsonb) to service_role;

-- As 20271222120033_repeat_a_supplier_invoice_registration.sql, with p_reading. It follows from the file, so the
-- compared request leaves it out: a repeat keeps the first reading.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
drop function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text);
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
create function public.register_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_document_id uuid, p_storage_path text,
  p_content_hash text, p_value_source text default null, p_values jsonb default null,
  p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null, p_reading jsonb default null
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
revoke all on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text, jsonb)
  from public, anon, authenticated;
grant execute on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text, jsonb)
  to service_role;

-- Why an invoice in p_state cannot be approved, or null when it can: a decided one, one without a supplier, and one
-- whose net, tax and gross do not add up over its tax amounts. The approval and the invoice's page both ask here.
create function app_private.supplier_invoice_approval_refusal(
  p_organization_id uuid, p_supplier_invoice_id uuid, p_state text
)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when p_state not in ('to_check', 'disputed') then 'decision_not_allowed'
    when given.supplier_id is null then 'supplier_missing'
    when (given.net_cents + given.tax_cents = given.gross_cents and (
      select sum(t.net_cents) = given.net_cents and sum(t.tax_cents) = given.tax_cents
      from public.supplier_invoice_taxes t
      where t.organization_id = p_organization_id and t.revision_id = given.id
    )) is not true then 'amounts_do_not_add_up' end
  from app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id) given;
$$;
revoke all on function app_private.supplier_invoice_approval_refusal(uuid, uuid, text) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_approval_refusal(uuid, uuid, text) to service_role;

-- As 20271222120004_record_supplier_invoices.sql; what an approval needs moved to the function above.
create or replace function app_private.guard_supplier_invoice()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_refusal text;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then return old; end if;
    raise exception 'supplier_invoice_immutable';
  end if;
  if to_jsonb(new) - array['state', 'version'] is distinct from to_jsonb(old) - array['state', 'version']
    or new.version is distinct from old.version + 1
    or not exists (select 1 from public.supplier_invoice_events e where e.organization_id = new.organization_id
      and e.supplier_invoice_id = new.id and e.version = new.version and e.state = new.state
      and e.event_type = case when new.version = 1 then case new.state when 'to_check' then 'registered' end
        when new.state = old.state then 'reviewed'
        when new.state = 'to_check' then 'reopened' else new.state end)
  then
    raise exception 'supplier_invoice_immutable';
  end if;
  v_refusal := case
    when new.state = 'approved' then app_private.supplier_invoice_approval_refusal(new.organization_id, new.id, old.state)
    when new.state <> old.state and not (new.state = 'to_check' or old.state = 'to_check'
      or (old.state = 'disputed' and new.state = 'rejected')) then 'decision_not_allowed' end;
  if v_refusal is not null then raise exception '%', v_refusal; end if;
  return new;
end $$;

-- As 20271222120004_record_supplier_invoices.sql, for a list that asks it once per row: three indexes name the
-- candidates, and only their current versions are read, not those of every invoice of the supplier. An index row has
-- a largest size and a stated number has none, so the index holds its first 200 characters.
create index supplier_invoice_revisions_number_idx on public.supplier_invoice_revisions
  (organization_id, supplier_id, left(app_private.stated_number_key(invoice_number), 200));
create index supplier_invoice_revisions_amount_idx on public.supplier_invoice_revisions
  (organization_id, supplier_id, issue_date, gross_cents);
create or replace function app_private.match_supplier_invoices(
  p_organization_id uuid, p_content_hash text, p_supplier_id uuid, p_invoice_number text, p_issue_date date,
  p_gross_cents bigint, p_except_id uuid
)
returns table (supplier_invoice_id uuid, state text, same_file boolean, same_number boolean, same_amount boolean)
language sql stable security invoker set search_path = '' as $$
  with candidate as materialized (
    select i.id, i.state, i.content_hash from public.supplier_invoices i
    where i.organization_id = p_organization_id and i.id is distinct from p_except_id and i.id in (
      select file.id from public.supplier_invoices file
      where file.organization_id = p_organization_id and file.content_hash = p_content_hash
      union all
      select named.supplier_invoice_id from public.supplier_invoice_revisions named
      where named.organization_id = p_organization_id and named.supplier_id = p_supplier_id
        and left(app_private.stated_number_key(named.invoice_number), 200)
          = left(app_private.stated_number_key(p_invoice_number), 200)
      union all
      select billed.supplier_invoice_id from public.supplier_invoice_revisions billed
      where billed.organization_id = p_organization_id and billed.supplier_id = p_supplier_id
        and billed.issue_date = p_issue_date and billed.gross_cents = p_gross_cents)
  )
  select * from (
    select c.id, c.state, coalesce(c.content_hash = p_content_hash, false) as same_file,
      coalesce(r.supplier_id = p_supplier_id
        and app_private.stated_number_key(r.invoice_number) = app_private.stated_number_key(p_invoice_number), false) as same_number,
      coalesce(r.supplier_id = p_supplier_id and r.issue_date = p_issue_date
        and r.gross_cents = p_gross_cents, false) as same_amount
    from candidate c
    left join lateral app_private.current_supplier_invoice_revision(p_organization_id, c.id) r on true
  ) found
  where found.same_file or found.same_number or found.same_amount;
$$;

-- The invoices an invoice may repeat, the oldest first, with what tells them apart for a person.
create function app_private.supplier_invoice_duplicates(p_organization_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', other.id, 'state', other.state, 'registered_at', other.created_at,
    'supplier_name', supplier.name, 'invoice_number', r.invoice_number, 'gross_cents', r.gross_cents,
    'same_file', match.same_file, 'same_number', match.same_number, 'same_amount', match.same_amount)
    order by other.created_at, other.id), '[]')
  from public.supplier_invoices own
  left join lateral app_private.current_supplier_invoice_revision(p_organization_id, own.id) given on true
  cross join lateral app_private.match_supplier_invoices(p_organization_id, own.content_hash, given.supplier_id,
    given.invoice_number, given.issue_date, given.gross_cents, own.id) match
  join public.supplier_invoices other on other.id = match.supplier_invoice_id and other.organization_id = p_organization_id
  left join lateral app_private.current_supplier_invoice_revision(p_organization_id, other.id) r on true
  left join public.inventory_suppliers supplier
    on supplier.id = r.supplier_id and supplier.organization_id = p_organization_id
  where own.id = p_supplier_invoice_id and own.organization_id = p_organization_id;
$$;
revoke all on function app_private.supplier_invoice_duplicates(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_duplicates(uuid, uuid) to service_role;

create function app_private.supplier_invoice_tax_rows(p_organization_id uuid, p_revision_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) - array['id', 'organization_id', 'revision_id']
    order by t.tax_rate_basis_points desc nulls last, t.tax_category), '[]')
  from public.supplier_invoice_taxes t
  where t.organization_id = p_organization_id and t.revision_id = p_revision_id;
$$;
revoke all on function app_private.supplier_invoice_tax_rows(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_tax_rows(uuid, uuid) to service_role;

-- What the reading found and nobody has answered. An answer is another value where the finding points: any values
-- for a file that gave none, the amounts a sum is made of, and the day for Skonto terms or for several due or
-- delivery days. A finding about something WerkFlow keeps no value for stays, as a fact about the file: a broken
-- rule, a rounding amount, the document's totals of its lines, discounts and charges.
create function app_private.open_supplier_invoice_findings(p_organization_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(finding.value order by finding.ordinality), '[]')
  from public.supplier_invoice_events entry
  cross join lateral jsonb_array_elements(entry.reading -> 'findings') with ordinality finding
  left join public.supplier_invoice_revisions stated on stated.organization_id = p_organization_id
    and stated.supplier_invoice_id = p_supplier_invoice_id and stated.version = 1
  left join lateral app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id) given on true
  where entry.organization_id = p_organization_id and entry.supplier_invoice_id = p_supplier_invoice_id
    and entry.version = 1
    and case
      when finding.value ->> 'kind' = 'format' then given.id is null
      when finding.value ->> 'code' = 'gross_total' then (given.net_cents, given.tax_cents, given.gross_cents)
        is not distinct from (stated.net_cents, stated.tax_cents, stated.gross_cents)
      when finding.value ->> 'code' = 'net_by_tax_rate' then given.net_cents is not distinct from stated.net_cents
        and jsonb_path_query_array(app_private.supplier_invoice_tax_rows(p_organization_id, given.id), '$[*].net_cents')
          = jsonb_path_query_array(app_private.supplier_invoice_tax_rows(p_organization_id, stated.id), '$[*].net_cents')
      when finding.value ->> 'code' = 'tax_by_tax_rate' then given.tax_cents is not distinct from stated.tax_cents
        and jsonb_path_query_array(app_private.supplier_invoice_tax_rows(p_organization_id, given.id), '$[*].tax_cents')
          = jsonb_path_query_array(app_private.supplier_invoice_tax_rows(p_organization_id, stated.id), '$[*].tax_cents')
      when finding.value ->> 'code' = 'net_total' then given.net_cents is not distinct from stated.net_cents
      -- With all three stated, the total of the lines is the missing one.
      when finding.value ->> 'code' = 'total_missing' then given.net_cents + given.tax_cents + given.gross_cents is null
        or stated.net_cents + stated.tax_cents + stated.gross_cents is not null
      when finding.value ->> 'code' = 'line_total' then
        array(select line.net_cents from public.supplier_invoice_lines line
          where line.organization_id = p_organization_id and line.revision_id = given.id order by line.position)
        = array(select line.net_cents from public.supplier_invoice_lines line
          where line.organization_id = p_organization_id and line.revision_id = stated.id order by line.position)
      when finding.value ->> 'code' = 'skonto_terms' then given.skonto_until is not distinct from stated.skonto_until
      when finding.value ->> 'code' = 'several_due_dates' then given.due_date is not distinct from stated.due_date
      when finding.value ->> 'code' = 'several_delivery_dates' then (given.service_start, given.service_end)
        is not distinct from (stated.service_start, stated.service_end)
      else true end;
$$;
revoke all on function app_private.open_supplier_invoice_findings(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.open_supplier_invoice_findings(uuid, uuid) to service_role;

-- The organization's invoices, all or in one state, in the order the office checks them: the nearest deadline
-- first. The deadline is the last day for Skonto until it has passed, then the due day. An invoice without values
-- stands before all others, and one without a day before those with one, because nobody knows how soon it is due.
-- A credit note without a day comes last: nothing is due on it. The registration and the id settle a tie, so two
-- pages never share or miss a row.
create function app_private.supplier_invoices_by_deadline(p_organization_id uuid, p_state text, p_today date)
returns table (supplier_invoice_id uuid, place bigint, deadline date, given public.supplier_invoice_revisions)
language sql stable security invoker set search_path = '' as $$
  select i.id, row_number() over (order by (latest.revision).id is not null, coalesce(next.day,
    case when (latest.revision).kind = 'credit_note' then date 'infinity' else date '-infinity' end), i.created_at, i.id),
    next.day, latest.revision
  from public.supplier_invoices i
  left join lateral (
    select r as revision from public.supplier_invoice_revisions r
    where r.supplier_invoice_id = i.id and r.organization_id = p_organization_id
    order by r.version desc limit 1
  ) latest on true
  cross join lateral (select case when (latest.revision).skonto_until >= p_today then (latest.revision).skonto_until
    else (latest.revision).due_date end as day) next
  where i.organization_id = p_organization_id and (p_state is null or i.state = p_state);
$$;
revoke all on function app_private.supplier_invoices_by_deadline(uuid, text, date) from public, anon, authenticated;
grant execute on function app_private.supplier_invoices_by_deadline(uuid, text, date) to service_role;

-- One page of the list: the invoices in p_state (null for all) whose number, supplier, stated seller or file name
-- holds p_search, how many match, and beside them how many of all wait to be checked or are disputed. A row without
-- a `kind` has no values yet. Refusals: not_authorized, invalid_input.
create function app_private.list_supplier_invoice_page(
  p_actor_id uuid, p_organization_id uuid, p_state text default null, p_search text default '',
  p_page integer default 1, p_page_size integer default 50, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_state not in ('to_check', 'approved', 'disputed', 'rejected') or coalesce(p_page, 0) < 1
    or coalesce(p_page_size, 0) not between 1 and 100 then
    raise exception 'invalid_input';
  end if;
  return (
    with matching as materialized (
      select ordered.*, i.state, i.created_at, supplier.name as supplier_name, document.display_name as document_name
      from app_private.supplier_invoices_by_deadline(p_organization_id, p_state,
        coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) ordered
      join public.supplier_invoices i on i.id = ordered.supplier_invoice_id and i.organization_id = p_organization_id
      join public.documents document
        on document.id = i.original_document_id and document.organization_id = p_organization_id
      left join public.inventory_suppliers supplier
        on supplier.id = (ordered.given).supplier_id and supplier.organization_id = p_organization_id
      where coalesce(p_search, '') = '' or strpos(lower(concat_ws(' ', (ordered.given).invoice_number, supplier.name,
        (ordered.given).seller_name, document.display_name)), lower(p_search)) > 0
    ), page as materialized (
      select * from matching order by place limit p_page_size offset (p_page - 1)::bigint * p_page_size
    ), counted as (
      select count(*) as every, count(*) filter (where i.state = 'to_check') as to_check,
        count(*) filter (where i.state = 'disputed') as disputed
      from public.supplier_invoices i where i.organization_id = p_organization_id
    )
    select jsonb_build_object('total', (select count(*) from matching), 'has_any', counted.every > 0,
      'to_check_count', counted.to_check, 'disputed_count', counted.disputed, 'rows', coalesce((
        select jsonb_agg(jsonb_build_object('id', page.supplier_invoice_id, 'state', page.state,
          'registered_at', page.created_at, 'document_name', page.document_name, 'supplier_name', page.supplier_name,
          'seller_name', (page.given).seller_name, 'kind', (page.given).kind,
          'invoice_number', (page.given).invoice_number, 'gross_cents', (page.given).gross_cents,
          'due_date', (page.given).due_date, 'skonto_until', (page.given).skonto_until, 'deadline', page.deadline,
          'skonto_missing', app_private.open_supplier_invoice_findings(p_organization_id, page.supplier_invoice_id)
            @> '[{"code":"skonto_terms"}]',
          'duplicates', app_private.supplier_invoice_duplicates(p_organization_id, page.supplier_invoice_id))
          order by page.place)
        from page), '[]'))
    from counted);
end $$;
revoke all on function app_private.list_supplier_invoice_page(uuid, uuid, text, text, integer, integer, date)
  from public, anon, authenticated;
grant execute on function app_private.list_supplier_invoice_page(uuid, uuid, text, text, integer, integer, date) to service_role;

-- What happened to an invoice, the first entry first. `changed` holds the values a correction gave, by column; its
-- tax amounts and lines are not compared. It is null where no values came before.
create function app_private.supplier_invoice_history(p_organization_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('event_type', entry.event_type, 'state', entry.state, 'version', entry.version,
    'reason', entry.reason, 'duplicate_of_ids', entry.duplicate_of_ids, 'created_at', entry.created_at,
    'actor_name', nullif(btrim(concat_ws(' ', actor.first_name, actor.last_name)), ''),
    'value_source', given.value_source,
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
revoke all on function app_private.supplier_invoice_history(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_history(uuid, uuid) to service_role;

-- One invoice with what its page shows. `values` is null while nobody gave any; a line's quantity and unit price
-- are text, so no digit is lost. `reading` is null for an invoice registered without one. `next_to_check_id` is the
-- first other invoice of the list's order that waits. Refusals: not_authorized, supplier_invoice_not_found.
create function app_private.get_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_invoice jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- One statement keeps the values, the checks and the next invoice in the same snapshot.
  select jsonb_build_object('id', i.id, 'state', i.state, 'version', i.version, 'registered_at', i.created_at,
    'document', jsonb_build_object('id', document.id, 'name', document.display_name, 'mime_type', document.mime_type),
    'values', case when given.id is not null then to_jsonb(given)
      - array['id', 'organization_id', 'supplier_invoice_id', 'version', 'created_by', 'created_at']
      || jsonb_build_object('supplier_name', supplier.name,
        'taxes', app_private.supplier_invoice_tax_rows(p_organization_id, given.id),
        'lines', coalesce((
          select jsonb_agg(to_jsonb(line) - array['id', 'organization_id', 'revision_id'] || jsonb_build_object(
            'quantity', line.quantity::text, 'unit_price_cents', line.unit_price_cents::text,
            'price_quantity', line.price_quantity::text) order by line.position)
          from public.supplier_invoice_lines line
          where line.organization_id = p_organization_id and line.revision_id = given.id), '[]')) end,
    'reading', (
      select jsonb_build_object('rule_check', entry.reading -> 'rule_check',
        'findings', app_private.open_supplier_invoice_findings(p_organization_id, i.id))
      from public.supplier_invoice_events entry
      where entry.organization_id = p_organization_id and entry.supplier_invoice_id = i.id and entry.version = 1
        and entry.reading is not null),
    'duplicates', app_private.supplier_invoice_duplicates(p_organization_id, i.id),
    'approval_refusal', app_private.supplier_invoice_approval_refusal(p_organization_id, i.id, i.state),
    'history', app_private.supplier_invoice_history(p_organization_id, i.id),
    'next_to_check_id', waiting.next_id, 'other_to_check_count', waiting.others)
  into v_invoice
  from public.supplier_invoices i
  join public.documents document on document.id = i.original_document_id and document.organization_id = p_organization_id
  left join lateral app_private.current_supplier_invoice_revision(p_organization_id, i.id) given on true
  left join public.inventory_suppliers supplier
    on supplier.id = given.supplier_id and supplier.organization_id = p_organization_id
  cross join lateral (
    select (array_agg(ordered.supplier_invoice_id order by ordered.place))[1] as next_id, count(*) as others
    from app_private.supplier_invoices_by_deadline(p_organization_id, 'to_check',
      coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) ordered
    where ordered.supplier_invoice_id <> i.id
  ) waiting
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  return v_invoice;
end $$;
revoke all on function app_private.get_supplier_invoice(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function app_private.get_supplier_invoice(uuid, uuid, uuid, date) to service_role;
