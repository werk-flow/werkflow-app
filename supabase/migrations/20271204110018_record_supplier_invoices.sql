-- Supplier invoices (werk-flow/werkflow-planning#1063): what a seller bills the company, once, with its
-- filed original.
--
-- 1. supplier_invoices is the record: its original, its state and its version. Each set of values is a
--    revision of its own under the version that wrote it, with its tax amounts and lines. The highest
--    version is current and the lowest holds what the document stated, so a correction never replaces it.
-- 2. register_supplier_invoice, review_supplier_invoice and decide_supplier_invoice claim the retry key as
--    their caller, then call one of two security definer steps. Only the steps can write these tables. The
--    triggers hold the allowed state changes and the history for the steps too.
-- 3. Signs. Every amount keeps the sign the document states. An invoice's positive gross is money the
--    company owes, its negative gross a credit to the company. A credit note is the reverse: its positive
--    gross is a credit to the company, its negative gross money the company owes.
-- 4. The functions stay in app_private until a screen adds the public caller. No client role gets a row,
--    a column or a function.

create table public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  original_document_id uuid not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'to_check' check (state in ('to_check', 'approved', 'disputed', 'rejected')),
  -- 0 only inside the registration, which writes version 1 before it ends.
  version integer not null default 0,
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (id, organization_id),
  foreign key (original_document_id, organization_id) references public.documents (id, organization_id)
);
create index supplier_invoices_original_idx on public.supplier_invoices (original_document_id, organization_id);
create index supplier_invoices_file_idx on public.supplier_invoices (organization_id, content_hash);

create table public.supplier_invoice_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_invoice_id uuid not null,
  version integer not null check (version > 0),
  -- Read from structured data, typed by a person, or proposed and accepted by one.
  value_source text not null check (value_source in ('structured', 'typed', 'proposed')),
  kind text not null check (kind in ('invoice', 'credit_note')),
  supplier_id uuid,
  -- Whether the seller's VAT id proposed the supplier, rather than a person who chose it.
  supplier_proposed boolean not null default false,
  seller_name text check (seller_name ~ '[^[:space:]]'),
  seller_vat_id text check (seller_vat_id ~ '[^[:space:]]'),
  seller_tax_number text check (seller_tax_number ~ '[^[:space:]]'),
  invoice_number text check (invoice_number ~ '[^[:space:]]'),
  issue_date date check (isfinite(issue_date)),
  due_date date check (isfinite(due_date)),
  service_start date check (isfinite(service_start)),
  service_end date check (isfinite(service_end)),
  order_number text check (order_number ~ '[^[:space:]]'),
  net_cents bigint check (net_cents between -9007199254740991 and 9007199254740991),
  tax_cents bigint check (tax_cents between -9007199254740991 and 9007199254740991),
  gross_cents bigint check (gross_cents between -9007199254740991 and 9007199254740991),
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (service_start <= service_end),
  unique (id, organization_id),
  unique (supplier_invoice_id, organization_id, version),
  foreign key (supplier_invoice_id, organization_id) references public.supplier_invoices (id, organization_id),
  foreign key (supplier_id, organization_id) references public.inventory_suppliers (id, organization_id)
);
create index supplier_invoice_revisions_organization_idx on public.supplier_invoice_revisions (organization_id);
create index supplier_invoice_revisions_supplier_idx on public.supplier_invoice_revisions (supplier_id, organization_id);

-- One amount per tax category and rate. A category outside the tax has no rate.
create table public.supplier_invoice_taxes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  revision_id uuid not null,
  tax_category text not null check (tax_category ~ '^[A-Z]{1,2}$'),
  tax_rate_basis_points integer check (tax_rate_basis_points between 0 and 10000),
  net_cents bigint not null check (net_cents between -9007199254740991 and 9007199254740991),
  tax_cents bigint not null check (tax_cents between -9007199254740991 and 9007199254740991),
  unique nulls not distinct (revision_id, organization_id, tax_category, tax_rate_basis_points),
  foreign key (revision_id, organization_id) references public.supplier_invoice_revisions (id, organization_id)
);
create index supplier_invoice_taxes_organization_idx on public.supplier_invoice_taxes (organization_id);

-- The lines as stated. A unit price may carry fractions of a cent and count for more than one unit.
create table public.supplier_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  revision_id uuid not null,
  position integer not null check (position between 1 and 10000),
  article_number text check (article_number ~ '[^[:space:]]'),
  name text not null check (name ~ '[^[:space:]]'),
  description text,
  order_number text check (order_number ~ '[^[:space:]]'),
  -- NaN sorts above every number, so the bounds refuse it.
  quantity numeric check (quantity between -1000000000000 and 1000000000000),
  unit text check (unit ~ '[^[:space:]]'),
  unit_price_cents numeric check (unit_price_cents between -9007199254740991 and 9007199254740991),
  price_quantity numeric not null default 1 check (price_quantity > 0 and price_quantity <= 1000000000000),
  net_cents bigint check (net_cents between -9007199254740991 and 9007199254740991),
  tax_category text check (tax_category ~ '^[A-Z]{1,2}$'),
  tax_rate_basis_points integer check (tax_rate_basis_points between 0 and 10000),
  unique (revision_id, organization_id, position),
  foreign key (revision_id, organization_id) references public.supplier_invoice_revisions (id, organization_id)
);
create index supplier_invoice_lines_organization_idx on public.supplier_invoice_lines (organization_id);

create table public.supplier_invoice_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_invoice_id uuid not null,
  event_type text not null check (event_type in ('registered', 'reviewed', 'approved', 'disputed', 'rejected', 'reopened')),
  -- The invoice's state and version after the event.
  state text not null,
  version integer not null,
  reason text check (reason ~ '[^[:space:]]'),
  -- The invoices with the same file or number that the caller named, with the reason, to go on.
  duplicate_of_ids uuid[] not null default '{}',
  actor_id uuid not null,
  attempt_key uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (reason is not null or (event_type not in ('disputed', 'rejected', 'reopened') and duplicate_of_ids = '{}')),
  unique (organization_id, attempt_key),
  unique (supplier_invoice_id, organization_id, version),
  foreign key (supplier_invoice_id, organization_id) references public.supplier_invoices (id, organization_id)
);

alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_revisions enable row level security;
alter table public.supplier_invoice_taxes enable row level security;
alter table public.supplier_invoice_lines enable row level security;
alter table public.supplier_invoice_events enable row level security;
revoke all on public.supplier_invoices, public.supplier_invoice_revisions, public.supplier_invoice_taxes,
  public.supplier_invoice_lines, public.supplier_invoice_events from public, anon, authenticated, service_role;
grant select on public.supplier_invoices, public.supplier_invoice_revisions, public.supplier_invoice_taxes,
  public.supplier_invoice_lines, public.supplier_invoice_events to service_role;
-- No role writes a row: write_supplier_invoice_version and write_supplier_invoice_decision are the only
-- writers, security definer, and each checks the actor itself.

create trigger guard_event_ledger_history before update or delete on public.supplier_invoice_revisions
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.supplier_invoice_taxes
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.supplier_invoice_lines
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.supplier_invoice_events
  for each row execute function app_private.guard_event_ledger_history();

create function app_private.current_supplier_invoice_revision(p_organization_id uuid, p_supplier_invoice_id uuid)
returns public.supplier_invoice_revisions language sql stable security invoker set search_path = '' as $$
  select * from public.supplier_invoice_revisions revision
  where revision.organization_id = p_organization_id and revision.supplier_invoice_id = p_supplier_invoice_id
  order by revision.version desc limit 1;
$$;
revoke all on function app_private.current_supplier_invoice_revision(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.current_supplier_invoice_revision(uuid, uuid) to service_role;

-- The record changes only by the next version, whose history entry came first. This is the one home of the
-- allowed state changes and of what an approval needs: a supplier, and net, tax and gross that add up over
-- the tax amounts. The lines are not summed, because the net also holds the document's own discounts and
-- charges, and no tax is recomputed.
create function app_private.guard_supplier_invoice()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_values public.supplier_invoice_revisions;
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
  if new.state <> old.state and not (new.state = 'to_check' or old.state = 'to_check'
    or (old.state = 'disputed' and new.state in ('approved', 'rejected'))) then
    raise exception 'decision_not_allowed';
  end if;
  if new.state = 'approved' then
    v_values := app_private.current_supplier_invoice_revision(new.organization_id, new.id);
    if v_values.supplier_id is null then raise exception 'supplier_missing'; end if;
    if (v_values.net_cents + v_values.tax_cents = v_values.gross_cents and (
      select sum(t.net_cents) = v_values.net_cents and sum(t.tax_cents) = v_values.tax_cents
      from public.supplier_invoice_taxes t
      where t.organization_id = new.organization_id and t.revision_id = v_values.id
    )) is not true then
      raise exception 'amounts_do_not_add_up';
    end if;
  end if;
  return new;
end $$;
revoke all on function app_private.guard_supplier_invoice() from public, anon, authenticated, service_role;
create trigger guard_supplier_invoice before update or delete on public.supplier_invoices
  for each row execute function app_private.guard_supplier_invoice();

-- New values belong to the version being written, on an invoice nobody has decided.
create function app_private.guard_supplier_invoice_values()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_invoice public.supplier_invoices;
begin
  if tg_table_name = 'supplier_invoice_revisions' then
    select * into v_invoice from public.supplier_invoices i
    where i.id = new.supplier_invoice_id and i.organization_id = new.organization_id for update;
    if v_invoice.state in ('approved', 'rejected') then raise exception 'supplier_invoice_decided'; end if;
    if new.version is distinct from v_invoice.version + 1 then raise exception 'supplier_invoice_immutable'; end if;
  elsif not exists (
    select 1 from public.supplier_invoice_revisions r
    join public.supplier_invoices i on i.id = r.supplier_invoice_id and i.organization_id = r.organization_id
    where r.id = new.revision_id and r.organization_id = new.organization_id and r.version = i.version + 1
  ) then
    raise exception 'supplier_invoice_immutable';
  end if;
  return new;
end $$;
revoke all on function app_private.guard_supplier_invoice_values() from public, anon, authenticated, service_role;
create trigger guard_supplier_invoice_values before insert on public.supplier_invoice_revisions
  for each row execute function app_private.guard_supplier_invoice_values();
create trigger guard_supplier_invoice_values before insert on public.supplier_invoice_taxes
  for each row execute function app_private.guard_supplier_invoice_values();
create trigger guard_supplier_invoice_values before insert on public.supplier_invoice_lines
  for each row execute function app_private.guard_supplier_invoice_values();

-- A supplier invoice's original stays with the office. The three tables through which an employee can read a
-- document (app_private.can_access_document) refuse it: a link, evidence of an Arbeitsnachweis and a
-- personnel document. The lock makes a row that meets a running registration wait for it. Security definer
-- as guard_invoice_original_links: no role executes it.
create function app_private.guard_supplier_invoice_original_links()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Else the wait below would end with the old snapshot and miss the registration.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  perform 1 from public.documents d where d.id = new.document_id for key share;
  if exists (select 1 from public.supplier_invoices i
    where i.original_document_id = new.document_id and i.organization_id = new.organization_id) then
    raise exception 'document_is_supplier_invoice';
  end if;
  return new;
end $$;
revoke all on function app_private.guard_supplier_invoice_original_links() from public, anon, authenticated, service_role;
create trigger guard_supplier_invoice_original_links before insert or update on public.document_links
  for each row execute function app_private.guard_supplier_invoice_original_links();
create trigger guard_supplier_invoice_original_links before insert on public.work_artifact_revision_documents
  for each row execute function app_private.guard_supplier_invoice_original_links();
create trigger guard_supplier_invoice_original_links before insert or update of document_id on public.personnel_documents
  for each row execute function app_private.guard_supplier_invoice_original_links();

-- The organization's invoices with the same file, or of the same supplier with the same number (case and
-- spaces aside), or with the same amount on the same day. The first two block, the last is a hint.
create function app_private.match_supplier_invoices(
  p_organization_id uuid, p_content_hash text, p_supplier_id uuid, p_invoice_number text, p_issue_date date,
  p_gross_cents bigint, p_except_id uuid
)
returns table (supplier_invoice_id uuid, state text, same_file boolean, same_number boolean, same_amount boolean)
language sql stable security invoker set search_path = '' as $$
  select * from (
    select i.id, i.state, coalesce(i.content_hash = p_content_hash, false) as same_file,
      coalesce(r.supplier_id = p_supplier_id and lower(regexp_replace(r.invoice_number, '\s', '', 'g'))
        = lower(regexp_replace(p_invoice_number, '\s', '', 'g')), false) as same_number,
      coalesce(r.supplier_id = p_supplier_id and r.issue_date = p_issue_date
        and r.gross_cents = p_gross_cents, false) as same_amount
    from public.supplier_invoices i
    left join lateral app_private.current_supplier_invoice_revision(i.organization_id, i.id) r on true
    where i.organization_id = p_organization_id and i.id is distinct from p_except_id
      and (i.content_hash = p_content_hash or i.id in (
        select named.supplier_invoice_id from public.supplier_invoice_revisions named
        where named.organization_id = p_organization_id and named.supplier_id = p_supplier_id))
  ) found
  where found.same_file or found.same_number or found.same_amount;
$$;
revoke all on function app_private.match_supplier_invoices(uuid, text, uuid, text, date, bigint, uuid)
  from public, anon, authenticated;
grant execute on function app_private.match_supplier_invoices(uuid, text, uuid, text, date, bigint, uuid) to service_role;

create function app_private.find_supplier_invoice_duplicates(
  p_actor_id uuid, p_organization_id uuid, p_content_hash text, p_supplier_id uuid, p_invoice_number text,
  p_issue_date date, p_gross_cents bigint, p_except_id uuid default null
)
returns table (supplier_invoice_id uuid, state text, same_file boolean, same_number boolean, same_amount boolean)
language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return query select * from app_private.match_supplier_invoices(p_organization_id, p_content_hash, p_supplier_id,
    p_invoice_number, p_issue_date, p_gross_cents, p_except_id);
end $$;
revoke all on function app_private.find_supplier_invoice_duplicates(uuid, uuid, text, uuid, text, date, bigint, uuid)
  from public, anon, authenticated;
grant execute on function app_private.find_supplier_invoice_duplicates(uuid, uuid, text, uuid, text, date, bigint, uuid)
  to service_role;

-- Locks an invoice at the version the caller saw and answers its state. Refusals: read_committed_required,
-- supplier_invoice_not_found, stale_version.
create function app_private.lock_supplier_invoice(
  p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer
)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_version integer;
  v_state text;
begin
  -- Both writing steps pass here. Else a wait for another session would end with the old snapshot, and the
  -- duplicate and link checks would miss what that session left.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  select i.version, i.state into v_version, v_state from public.supplier_invoices i
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id for update;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  if v_version is distinct from p_expected_version then raise exception 'stale_version'; end if;
  return v_state;
end $$;
revoke all on function app_private.lock_supplier_invoice(uuid, uuid, integer) from public, anon, authenticated, service_role;

-- Locks the invoice at the version the caller saw and writes its next one: the complete set of values with
-- its tax amounts and lines, the history entry, then the version itself. Expected version 0 registers the
-- invoice first, on p_document_id with the file p_content_hash: a filed document without any link. p_values
-- names its keys as the columns; `taxes` and `lines` are arrays. An absent key means the document does not
-- state it. An absent supplier_id is proposed from earlier invoices with the same VAT id when they name one
-- supplier; an explicit null stays empty. p_values null (a registration without values) writes no revision.
-- Refuses an unnamed duplicate of the file (at registration) or of a changed supplier and number.
create function app_private.write_supplier_invoice_version(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_value_source text, p_values jsonb, p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null,
  p_document_id uuid default null, p_content_hash text default null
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
      'issue_date', 'due_date', 'service_start', 'service_end', 'order_number', 'net_cents', 'tax_cents', 'gross_cents',
      'taxes', 'lines'] <> '{}'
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
        or (field.key in ('issue_date', 'due_date', 'service_start', 'service_end')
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
      service_start, service_end, order_number, net_cents, tax_cents, gross_cents, created_by)
    values (p_organization_id, p_supplier_invoice_id, v_version, p_value_source, v_after.kind, v_after.supplier_id,
      not p_values ? 'supplier_id' and v_after.supplier_id is not null, v_after.seller_name, v_after.seller_vat_id,
      v_after.seller_tax_number, v_after.invoice_number, v_after.issue_date, v_after.due_date, v_after.service_start,
      v_after.service_end, v_after.order_number, v_after.net_cents, v_after.tax_cents, v_after.gross_cents, p_actor_id)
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
    duplicate_of_ids, actor_id, attempt_key)
  select p_organization_id, i.id, case p_expected_version when 0 then 'registered' else 'reviewed' end, i.state,
    v_version, case when v_found <> '{}' then p_duplicate_reason end, v_found, p_actor_id, p_attempt_key
  from public.supplier_invoices i where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  update public.supplier_invoices i set version = v_version
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  return v_version;
exception
  when foreign_key_violation then raise exception 'supplier_not_found';
  when data_exception or check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_supplier_invoice_version(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[],
  text, uuid, text) from public, anon, authenticated;
grant execute on function app_private.write_supplier_invoice_version(uuid, uuid, uuid, integer, uuid, text, jsonb,
  uuid[], text, uuid, text) to service_role;

-- Registers a document of the library as a supplier invoice and files it, in one transaction: ten-year
-- class, dated the invoice date where the library accepts that date. p_storage_path and p_content_hash name
-- the file whose bytes the server read; a version uploaded since is refused. A document the office filed
-- before stays as it is and needs the class. Two invoices on one scan share the document: the second names
-- the first as its duplicate. Answers the invoice's id. Refusals: not_authorized, attempt_changed,
-- invalid_input, document_not_found, document_changed, document_linked, document_filed,
-- protected_document_boundary, supplier_not_found, supplier_invoice_duplicate, reason_required.
create function app_private.register_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_document_id uuid, p_storage_path text,
  p_content_hash text, p_value_source text default null, p_values jsonb default null,
  p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid := gen_random_uuid();
  v_document public.documents;
  v_date date;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'register_supplier_invoice',
    jsonb_build_array(p_document_id, p_storage_path, p_content_hash, p_value_source, p_values, p_duplicate_of_ids,
      p_duplicate_reason));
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
    p_value_source, p_values, p_duplicate_of_ids, p_duplicate_reason, p_document_id, p_content_hash);
  return v_id;
exception when data_exception then raise exception 'invalid_input';
end $$;
revoke all on function app_private.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  from public, anon, authenticated;
grant execute on function app_private.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  to service_role;

-- The one step that gives an undecided invoice other values: a correction, the values typed for a plain
-- PDF, or values proposed and accepted. The earlier values stay under their version. The state stays.
-- Answers the new version. Refusals: not_authorized, attempt_changed, invalid_input,
-- supplier_invoice_not_found, stale_version, supplier_invoice_decided, supplier_not_found,
-- supplier_invoice_duplicate, reason_required.
create function app_private.review_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_value_source text, p_values jsonb, p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null
)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'review_supplier_invoice',
    jsonb_build_array(p_supplier_invoice_id, p_expected_version, p_value_source, p_values, p_duplicate_of_ids,
      p_duplicate_reason));
  if not v_first then return p_expected_version + 1; end if;
  -- Version 0 is the registration's.
  if p_expected_version = 0 then raise exception 'stale_version'; end if;
  return app_private.write_supplier_invoice_version(p_actor_id, p_organization_id, p_supplier_invoice_id,
    p_expected_version, p_attempt_key, p_value_source, p_values, p_duplicate_of_ids, p_duplicate_reason);
end $$;
revoke all on function app_private.review_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[], text)
  from public, anon, authenticated;
grant execute on function app_private.review_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[], text)
  to service_role;

-- approve, dispute, reject or reopen; all but approve need a reason. Each state has its way out here: an
-- invoice to check is approved, disputed or rejected; a disputed one is approved, rejected or reopened; an
-- approved or rejected one is reopened. Answers the new version.
create function app_private.write_supplier_invoice_decision(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_decision text, p_reason text
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_version integer;
  v_event constant text := case p_decision when 'approve' then 'approved' when 'dispute' then 'disputed'
    when 'reject' then 'rejected' when 'reopen' then 'reopened' end;
  v_state constant text := case v_event when 'reopened' then 'to_check' else v_event end;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  if v_event is null then raise exception 'invalid_input'; end if;
  if v_event <> 'approved' and coalesce(p_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;
  if app_private.lock_supplier_invoice(p_organization_id, p_supplier_invoice_id, p_expected_version) = v_state then
    raise exception 'decision_not_allowed';
  end if;
  v_version := p_expected_version + 1;
  insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, reason,
    actor_id, attempt_key)
  values (p_organization_id, p_supplier_invoice_id, v_event, v_state, v_version,
    case when p_reason ~ '[^[:space:]]' then p_reason end, p_actor_id, p_attempt_key);
  update public.supplier_invoices i set state = v_state, version = v_version
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  return v_version;
exception
  when not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_supplier_invoice_decision(uuid, uuid, uuid, integer, uuid, text, text)
  from public, anon, authenticated;
grant execute on function app_private.write_supplier_invoice_decision(uuid, uuid, uuid, integer, uuid, text, text)
  to service_role;

-- Refusals: not_authorized, attempt_changed, invalid_input, reason_required, supplier_invoice_not_found,
-- stale_version, decision_not_allowed, supplier_missing, amounts_do_not_add_up.
create function app_private.decide_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_decision text, p_reason text default null
)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'decide_supplier_invoice',
    jsonb_build_array(p_supplier_invoice_id, p_expected_version, p_decision, p_reason));
  if not v_first then return p_expected_version + 1; end if;
  return app_private.write_supplier_invoice_decision(p_actor_id, p_organization_id, p_supplier_invoice_id,
    p_expected_version, p_attempt_key, p_decision, p_reason);
end $$;
revoke all on function app_private.decide_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, text)
  from public, anon, authenticated;
grant execute on function app_private.decide_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, text) to service_role;
