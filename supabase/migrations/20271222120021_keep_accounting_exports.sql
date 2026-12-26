-- An accounting export is a fixed batch with control totals, and a corrected one replaces it
-- (werk-flow/werkflow-planning#1067).
--
-- 1. The mapping is the accountant's data: chart, numbers, an account and tax key per tax case, and from which day
--    each kind of entry is handed over. A change is a new version and a batch names the version it used, so the
--    same batch gives the same file. No account, tax key or start day has a built-in default.
-- 2. A batch and its items are written once, in one call, by write_accounting_export. The items copy what the
--    documents said. No role holds a write right on them, and the ledger guard refuses a change by any writer.
-- 3. accounting_export_facts is the one place that says in which batch a fact stands. Its primary key keeps each
--    fact in one. A replacement takes the facts over from the rejected batch, so none is ever free in between.
-- 4. A date is never moved. DATEV takes the tax month from a document's day and its year from the fiscal year, so
--    another day would change the tax return. A fact from before the period stops the batch until a further batch
--    of its own period has handed it over.
-- 5. What the database cannot know, it does not guess: an item without account, number, date or form that DATEV
--    takes is listed with its reasons, and the batch does not close.
-- 6. The functions stay in app_private until a screen or the file calls them.

-- Whether DATEV takes a text: at most p_max characters, each one in code page 1252, counted as lib/datev/ writes them.
create function app_private.fits_datev_text(p_text text, p_max integer)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select char_length(normalize(p_text, nfc)) <= p_max
    and normalize(p_text, nfc) ~ '^[\u0020-\u007e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$';
$$;
revoke all on function app_private.fits_datev_text(text, integer) from public, anon, authenticated;
grant execute on function app_private.fits_datev_text(text, integer) to service_role;

create table public.accounting_mapping_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  version integer not null check (version > 0),
  chart text not null check (chart in ('SKR03', 'SKR04')),
  adviser_number integer not null check (adviser_number between 1001 and 9999999),
  client_number integer not null check (client_number between 1 and 99999),
  -- Digits of a G/L account. A customer's or supplier's account has one more.
  account_length integer not null check (account_length between 4 and 8),
  fiscal_year_start_month integer not null check (fiscal_year_start_month between 1 and 12),
  reversal_style text not null check (reversal_style in ('general_reversal', 'reversed_booking')),
  -- The first day whose entries WerkFlow hands over, per kind; null leaves the kind out.
  customer_invoices_from date check (isfinite(customer_invoices_from)),
  customer_payments_from date check (isfinite(customer_payments_from)),
  supplier_invoices_from date check (isfinite(supplier_invoices_from)),
  supplier_payments_from date check (isfinite(supplier_payments_from)),
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (num_nonnulls(customer_invoices_from, customer_payments_from, supplier_invoices_from, supplier_payments_from) > 0),
  unique (id, organization_id),
  unique (organization_id, version)
);

-- One account per purpose and tax case. Money moves without a tax case.
create table public.accounting_mapping_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  mapping_id uuid not null,
  -- deposit is an Anzahlungsrechnung, progress an Abschlagsrechnung; a Schlussrechnung clears both.
  purpose text not null check (purpose in ('revenue', 'deposit', 'progress', 'customer_skonto', 'customer_reduction',
    'expense', 'supplier_skonto', 'supplier_reduction', 'money')),
  tax_category text check (tax_category ~ '^[A-Z]{1,2}$'),
  tax_rate_basis_points integer check (tax_rate_basis_points between 0 and 10000),
  account_number text not null check (account_number ~ '^\d{1,8}$' and account_number ~ '[1-9]'),
  tax_key text check (tax_key ~ '^\d{1,4}$'),
  check ((purpose = 'money') = (tax_category is null) and (tax_category is not null or tax_rate_basis_points is null)),
  unique nulls not distinct (mapping_id, organization_id, purpose, tax_category, tax_rate_basis_points),
  foreign key (mapping_id, organization_id) references public.accounting_mapping_versions (id, organization_id)
);
create index accounting_mapping_accounts_organization_idx on public.accounting_mapping_accounts (organization_id);

-- A customer's or supplier's account number, and the short form the office chose where a name or address does not
-- fit DATEV. A company without a name here goes by the name on its newest document, or a supplier by the
-- one in WerkFlow where the document names none; a person's name is always
-- given, because no record splits it. The address is given whole or taken whole from the document.
create table public.accounting_partner_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid,
  supplier_id uuid,
  account_number text not null check (account_number ~ '^[1-9]\d{4,8}$'),
  holder_kind text not null check (holder_kind in ('company', 'person')),
  name text check (name ~ '[^[:space:]]'
    and app_private.fits_datev_text(name, case holder_kind when 'person' then 30 else 50 end)),
  first_name text check (app_private.fits_datev_text(first_name, 30)),
  street text check (app_private.fits_datev_text(street, 36)),
  address_addition text check (app_private.fits_datev_text(address_addition, 36)),
  postal_code text check (postal_code ~ '^\d{0,10}$'),
  city text check (app_private.fits_datev_text(city, 30)),
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  vat_id text check (vat_id ~ '^(?!GR)[A-Z]{2}[!-~]{1,13}$'),
  version integer not null default 1,
  updated_by uuid not null,
  updated_at timestamptz not null default clock_timestamp(),
  check (num_nonnulls(client_id, supplier_id) = 1),
  check (case holder_kind when 'person' then name is not null else first_name is null end),
  check (num_nonnulls(street, address_addition, postal_code, city, country_code) in (0, 5)),
  unique (organization_id, account_number),
  unique (client_id, organization_id),
  unique (supplier_id, organization_id),
  foreign key (client_id, organization_id) references public.clients (id, organization_id) on delete cascade,
  foreign key (supplier_id, organization_id) references public.inventory_suppliers (id, organization_id) on delete cascade
);

create table public.accounting_exports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number integer not null check (number > 0),
  period_from date not null check (period_from >= '2000-01-01'),
  period_to date not null check (period_to < '2100-01-01'),
  fiscal_year_start date not null,
  covered_kinds text[] not null check (cardinality(covered_kinds) > 0
    and covered_kinds <@ array['customer_invoice', 'customer_payment', 'supplier_invoice', 'supplier_payment']),
  mapping_id uuid not null,
  replaces_export_id uuid,
  created_by uuid not null,
  -- The time in the file's header, to the millisecond that DATEV reads.
  created_at timestamptz(3) not null default clock_timestamp(),
  attempt_key uuid not null,
  check (period_from between fiscal_year_start and period_to and period_to < fiscal_year_start + interval '1 year'),
  unique (id, organization_id),
  unique (organization_id, number),
  unique (organization_id, attempt_key),
  unique (replaces_export_id, organization_id),
  foreign key (mapping_id, organization_id) references public.accounting_mapping_versions (id, organization_id),
  foreign key (replaces_export_id, organization_id) references public.accounting_exports (id, organization_id)
);
create index accounting_exports_mapping_idx on public.accounting_exports (mapping_id, organization_id);

-- Each state a batch reached, once. The furthest one is its state.
create table public.accounting_export_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  export_id uuid not null,
  state text not null check (state in ('draft', 'handed_over', 'accepted', 'rejected', 'replaced')),
  reason text check (reason ~ '[^[:space:]]'),
  actor_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (state <> 'rejected' or reason is not null),
  unique (export_id, organization_id, state),
  foreign key (export_id, organization_id) references public.accounting_exports (id, organization_id)
);
create index accounting_export_events_organization_idx on public.accounting_export_events (organization_id);

-- The facts that stand in a batch. An issued invoice, a Stornorechnung and a payment entry are one fact each. A
-- supplier invoice can be reopened, corrected and approved again, so there each approval is a fact, and taking it
-- back is a second one. source_id is the invoice, the payment entry or the approval's history entry.
create table public.accounting_export_facts (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  source_id uuid not null,
  is_reversal boolean not null,
  export_id uuid not null,
  invoice_id uuid,
  payment_id uuid,
  supplier_invoice_id uuid,
  approved_version integer,
  primary key (source_id, is_reversal, organization_id),
  check (num_nonnulls(invoice_id, payment_id, supplier_invoice_id) = 1
    and coalesce(invoice_id, payment_id, source_id) = source_id
    and (supplier_invoice_id is null) = (approved_version is null)),
  unique (invoice_id, organization_id),
  unique (payment_id, organization_id),
  unique (supplier_invoice_id, organization_id, approved_version, is_reversal),
  foreign key (export_id, organization_id) references public.accounting_exports (id, organization_id),
  foreign key (invoice_id, organization_id) references public.invoices (id, organization_id),
  foreign key (payment_id, organization_id) references public.invoice_payments (id, organization_id),
  foreign key (supplier_invoice_id, organization_id, approved_version)
    references public.supplier_invoice_events (supplier_invoice_id, organization_id, version)
);
create index accounting_export_facts_export_idx on public.accounting_export_facts (export_id, organization_id);
create index accounting_export_facts_organization_idx on public.accounting_export_facts (organization_id);

-- One booking: one tax case of one document, as lib/datev/ writes it. side is the side of account_number, which is
-- the customer's or supplier's account.
create table public.accounting_export_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  export_id uuid not null,
  position integer not null check (position between 1 and 99999),
  kind text not null check (kind in ('customer_invoice', 'customer_payment', 'supplier_invoice', 'supplier_payment')),
  source_id uuid not null,
  is_reversal boolean not null,
  -- A payment carries the number of its invoice.
  document_number text not null check (document_number ~ '^[A-Za-z0-9_$&%*+/-]{1,36}$'),
  document_date date not null,
  purpose text not null,
  tax_category text,
  tax_rate_basis_points integer,
  account_number text not null,
  contra_account_number text not null,
  tax_key text,
  side text not null check (side in ('debit', 'credit')),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  unique (export_id, organization_id, position),
  foreign key (export_id, organization_id) references public.accounting_exports (id, organization_id),
  foreign key (source_id, is_reversal, organization_id)
    references public.accounting_export_facts (source_id, is_reversal, organization_id)
);
create index accounting_export_items_fact_idx on public.accounting_export_items (source_id, is_reversal, organization_id);
create index accounting_export_items_organization_idx on public.accounting_export_items (organization_id);

-- The customers and suppliers of a batch as they were handed over.
create table public.accounting_export_partners (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  export_id uuid not null,
  account_number text not null,
  -- The customer or supplier, kept without a reference like the rest of the copy.
  holder_id uuid not null,
  holder_kind text not null,
  name text not null,
  first_name text,
  -- All null when neither the document nor the office states an address.
  street text,
  address_addition text,
  postal_code text,
  city text,
  country_code text,
  vat_id text,
  unique (export_id, organization_id, account_number),
  foreign key (export_id, organization_id) references public.accounting_exports (id, organization_id)
);
create index accounting_export_partners_organization_idx on public.accounting_export_partners (organization_id);

alter table public.accounting_mapping_versions enable row level security;
alter table public.accounting_mapping_accounts enable row level security;
alter table public.accounting_partner_accounts enable row level security;
alter table public.accounting_exports enable row level security;
alter table public.accounting_export_events enable row level security;
alter table public.accounting_export_facts enable row level security;
alter table public.accounting_export_items enable row level security;
alter table public.accounting_export_partners enable row level security;
revoke all on public.accounting_mapping_versions, public.accounting_mapping_accounts, public.accounting_partner_accounts,
  public.accounting_exports, public.accounting_export_events, public.accounting_export_facts,
  public.accounting_export_items, public.accounting_export_partners from public, anon, authenticated, service_role;
grant select on public.accounting_mapping_versions, public.accounting_mapping_accounts, public.accounting_partner_accounts,
  public.accounting_exports, public.accounting_export_events, public.accounting_export_facts,
  public.accounting_export_items, public.accounting_export_partners to service_role;
grant insert, update on public.accounting_partner_accounts to service_role;

create trigger guard_event_ledger_history before update or delete on public.accounting_mapping_versions
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.accounting_mapping_accounts
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.accounting_exports
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.accounting_export_events
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.accounting_export_items
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.accounting_export_partners
  for each row execute function app_private.guard_event_ledger_history();

-- The first step of each write below. Holds the actor's membership and access until the transaction ends, and lets
-- one session at a time change the mapping or the batches of an organization.
create function app_private.lock_accounting(p_organization_id uuid, p_actor_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- Else a wait for another session would end with the old snapshot and miss the batch that session closed.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('accounting_exports:' || p_organization_id::text, 0));
end $$;
revoke all on function app_private.lock_accounting(uuid, uuid) from public, anon, authenticated, service_role;

create function app_private.write_accounting_mapping(
  p_actor_id uuid, p_organization_id uuid, p_expected_version integer, p_settings jsonb, p_accounts jsonb
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_accounting(p_organization_id, p_actor_id);
  if p_expected_version is distinct from (select coalesce(max(m.version), 0) from public.accounting_mapping_versions m
      where m.organization_id = p_organization_id) then
    raise exception 'stale_version';
  end if;
  -- A misspelled key would leave a tax key or a kind out without a word.
  if jsonb_typeof(p_settings) is distinct from 'object' or jsonb_typeof(p_accounts) is distinct from 'array'
    or p_settings - array['chart', 'adviser_number', 'client_number', 'account_length', 'fiscal_year_start_month',
      'reversal_style', 'customer_invoices_from', 'customer_payments_from', 'supplier_invoices_from',
      'supplier_payments_from'] <> '{}'
    or exists (select 1 from jsonb_array_elements(p_accounts) account
      where account - array['purpose', 'tax_category', 'tax_rate_basis_points', 'account_number', 'tax_key'] <> '{}') then
    raise exception 'invalid_input';
  end if;
  insert into public.accounting_mapping_versions (organization_id, version, chart, adviser_number, client_number,
    account_length, fiscal_year_start_month, reversal_style, customer_invoices_from,
    customer_payments_from, supplier_invoices_from, supplier_payments_from, created_by)
  select p_organization_id, p_expected_version + 1, given.chart, given.adviser_number, given.client_number,
    given.account_length, given.fiscal_year_start_month, given.reversal_style,
    given.customer_invoices_from, given.customer_payments_from, given.supplier_invoices_from,
    given.supplier_payments_from, p_actor_id
  from jsonb_populate_record(null::public.accounting_mapping_versions, p_settings) given
  returning id into v_id;
  insert into public.accounting_mapping_accounts (organization_id, mapping_id, purpose, tax_category,
    tax_rate_basis_points, account_number, tax_key)
  select p_organization_id, v_id, given.purpose, given.tax_category, given.tax_rate_basis_points, given.account_number,
    given.tax_key
  from jsonb_populate_recordset(null::public.accounting_mapping_accounts, p_accounts) given;
  return p_expected_version + 1;
exception when data_exception or check_violation or not_null_violation or unique_violation then
  raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_accounting_mapping(uuid, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function app_private.write_accounting_mapping(uuid, uuid, integer, jsonb, jsonb) to service_role;

-- Saves the whole mapping as its next version and answers its number.
-- Refusals: not_authorized, attempt_changed, stale_version, invalid_input.
create function app_private.save_accounting_mapping(
  p_actor_id uuid, p_organization_id uuid, p_expected_version integer, p_attempt_key uuid, p_settings jsonb, p_accounts jsonb
)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'save_accounting_mapping',
    jsonb_build_array(p_expected_version, p_settings, p_accounts));
  if not v_first then return p_expected_version + 1; end if;
  return app_private.write_accounting_mapping(p_actor_id, p_organization_id, p_expected_version, p_settings, p_accounts);
end $$;
revoke all on function app_private.save_accounting_mapping(uuid, uuid, integer, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.save_accounting_mapping(uuid, uuid, integer, uuid, jsonb, jsonb) to service_role;

-- Saves the account of one customer or supplier, version 0 for a new one, and answers its version. Batches keep
-- their own copy. Refusals: not_authorized, attempt_changed, stale_version, account_number_taken, invalid_input.
create function app_private.save_accounting_partner_account(
  p_actor_id uuid, p_organization_id uuid, p_client_id uuid, p_supplier_id uuid, p_expected_version integer,
  p_attempt_key uuid, p_values jsonb
)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'save_accounting_partner_account', jsonb_build_array(p_client_id, p_supplier_id, p_expected_version, p_values));
  if not v_first then return p_expected_version + 1; end if;
  if num_nonnulls(p_client_id, p_supplier_id) <> 1 or p_expected_version is null or jsonb_typeof(p_values) is distinct from 'object'
    or p_values - array['account_number', 'holder_kind', 'name', 'first_name', 'street', 'address_addition',
      'postal_code', 'city', 'country_code', 'vat_id'] <> '{}' then
    raise exception 'invalid_input';
  end if;
  if p_expected_version = 0 then
    insert into public.accounting_partner_accounts (organization_id, client_id, supplier_id, account_number, holder_kind,
      name, first_name, street, address_addition, postal_code, city, country_code, vat_id, updated_by)
    select p_organization_id, p_client_id, p_supplier_id, given.account_number, given.holder_kind, given.name,
      given.first_name, given.street, given.address_addition, given.postal_code, given.city, given.country_code,
      given.vat_id, p_actor_id
    from jsonb_populate_record(null::public.accounting_partner_accounts, p_values) given;
  else
    update public.accounting_partner_accounts p set account_number = given.account_number,
      holder_kind = given.holder_kind, name = given.name, first_name = given.first_name, street = given.street,
      address_addition = given.address_addition, postal_code = given.postal_code, city = given.city,
      country_code = given.country_code, vat_id = given.vat_id, version = p.version + 1, updated_by = p_actor_id,
      updated_at = clock_timestamp()
    from jsonb_populate_record(null::public.accounting_partner_accounts, p_values) given
    where p.organization_id = p_organization_id and p.version = p_expected_version
      and (p.client_id = p_client_id or p.supplier_id = p_supplier_id);
    if not found then raise exception 'stale_version'; end if;
  end if;
  return p_expected_version + 1;
exception
  when unique_violation then
    if exists (select 1 from public.accounting_partner_accounts p where p.organization_id = p_organization_id
        and (p.client_id = p_client_id or p.supplier_id = p_supplier_id)) and p_expected_version = 0 then
      raise exception 'stale_version';
    end if;
    raise exception 'account_number_taken';
  when data_exception or check_violation or not_null_violation or foreign_key_violation then
    raise exception 'invalid_input';
end $$;
revoke all on function app_private.save_accounting_partner_account(uuid, uuid, uuid, uuid, integer, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.save_accounting_partner_account(uuid, uuid, uuid, uuid, integer, uuid, jsonb)
  to service_role;

create function app_private.accounting_export_state(p_organization_id uuid, p_export_id uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select e.state from public.accounting_export_events e
  where e.export_id = p_export_id and e.organization_id = p_organization_id
  order by array_position(array['replaced', 'rejected', 'accepted', 'handed_over', 'draft'], e.state) limit 1;
$$;
revoke all on function app_private.accounting_export_state(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.accounting_export_state(uuid, uuid) to service_role;

-- The work of an issued invoice per tax case with its sign and VAT, before a Schlussrechnung deducts its instalments.
-- PostgreSQL round(numeric) rounds half away from zero, like the core's taxCentsOf; final-invoice.property.test.ts
-- pins it. A Stornorechnung negates its original's allowances and deductions.
-- Here and in accounting_export_lines a row is found by its document alone: the foreign key ties both to one
-- organization, and asking for it again would let the planner read all the organization's rows for every document.
create function app_private.invoice_tax_cases(p_organization_id uuid, p_invoice_id uuid)
returns table (tax_category text, tax_rate_basis_points integer, gross_cents bigint)
language sql stable security invoker set search_path = '' as $$
  select work.tax_category, work.tax_rate_basis_points,
    (work.net + round(work.net * work.tax_rate_basis_points / 10000))::bigint
  from (
    select l.tax_category, l.tax_rate_basis_points, sum(l.net_cents)::numeric
      - case when i.cancels_invoice_id is null then 1 else -1 end * coalesce((
        select a.amount_cents from public.invoice_allowances a
        where a.invoice_id = coalesce(i.cancels_invoice_id, i.id) and a.tax_category = l.tax_category
          and a.tax_rate_basis_points = l.tax_rate_basis_points), 0) as net
    from public.invoices i join public.invoice_lines l on l.invoice_id = i.id
    where i.id = p_invoice_id and i.organization_id = p_organization_id
    group by i.id, l.tax_category, l.tax_rate_basis_points
  ) work;
$$;
revoke all on function app_private.invoice_tax_cases(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.invoice_tax_cases(uuid, uuid) to service_role;

-- The head of a batch that is not written yet: its mapping, fiscal year and kinds. A replacement keeps the period
-- and the kinds of the batch it replaces. Refusals: invalid_input, accounting_mapping_missing, outside_fiscal_year,
-- accounting_export_empty, accounting_export_not_found, accounting_export_not_rejected.
create function app_private.plan_accounting_export(
  p_organization_id uuid, p_period_from date, p_period_to date, p_replaces_export_id uuid
)
returns public.accounting_exports language plpgsql stable security invoker set search_path = '' as $$
declare
  v_plan public.accounting_exports;
  v_mapping public.accounting_mapping_versions;
  v_replaced public.accounting_exports;
begin
  if p_period_from is null or p_period_to is null or p_period_from not between '2000-01-01' and p_period_to
    or p_period_to >= '2100-01-01' then
    raise exception 'invalid_input';
  end if;
  select * into v_mapping from public.accounting_mapping_versions m
  where m.organization_id = p_organization_id order by m.version desc limit 1;
  if not found then raise exception 'accounting_mapping_missing'; end if;
  v_plan.organization_id := p_organization_id;
  v_plan.mapping_id := v_mapping.id;
  v_plan.period_from := p_period_from;
  v_plan.period_to := p_period_to;
  v_plan.replaces_export_id := p_replaces_export_id;
  v_plan.fiscal_year_start := make_date(extract(year from p_period_from)::integer
    - case when extract(month from p_period_from) < v_mapping.fiscal_year_start_month then 1 else 0 end,
    v_mapping.fiscal_year_start_month, 1);
  if p_period_to >= v_plan.fiscal_year_start + interval '1 year' then raise exception 'outside_fiscal_year'; end if;
  if p_replaces_export_id is null then
    v_plan.covered_kinds := array_remove(array[
      case when v_mapping.customer_invoices_from <= p_period_to then 'customer_invoice' end,
      case when v_mapping.customer_payments_from <= p_period_to then 'customer_payment' end,
      case when v_mapping.supplier_invoices_from <= p_period_to then 'supplier_invoice' end,
      case when v_mapping.supplier_payments_from <= p_period_to then 'supplier_payment' end], null);
    if v_plan.covered_kinds = '{}' then raise exception 'accounting_export_empty'; end if;
    return v_plan;
  end if;
  select * into v_replaced from public.accounting_exports e
  where e.id = p_replaces_export_id and e.organization_id = p_organization_id;
  if not found then raise exception 'accounting_export_not_found'; end if;
  if app_private.accounting_export_state(p_organization_id, v_replaced.id) is distinct from 'rejected' then
    raise exception 'accounting_export_not_rejected';
  end if;
  if (v_replaced.period_from, v_replaced.period_to) is distinct from (p_period_from, p_period_to) then
    raise exception 'invalid_input';
  end if;
  v_plan.covered_kinds := v_replaced.covered_kinds;
  return v_plan;
end $$;
revoke all on function app_private.plan_accounting_export(uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function app_private.plan_accounting_export(uuid, date, date, uuid) to service_role;

-- One line of a batch before it closes. problems names every reason that stops it; is_held says that the replaced
-- batch holds the fact already.
create type app_private.accounting_export_line as (
  kind text, source_id uuid, is_reversal boolean, is_held boolean, invoice_id uuid, payment_id uuid,
  supplier_invoice_id uuid, approved_version integer, client_id uuid, supplier_id uuid, document_number text,
  document_date date, purpose text, tax_category text, tax_rate_basis_points integer,
  account_number text, contra_account_number text, tax_key text, side text, amount_cents bigint, partner jsonb,
  problems text[]
);

-- Every line of the planned batch, in the order of the file. A new batch takes each fact of its kinds that stands in
-- no batch. A replacement takes the facts of the batch it replaces and what corrects them inside the period.
--
-- A fact and what takes it back meet on the same booking, whatever changed since: when one of the two stands in
-- another batch, the other repeats its bookings there with the opposite sign and its own date.
--
-- Skonto and reductions bring an invoice's amount towards zero, never past it, as its balance does; an entry past it
-- stops the batch until the office reverses it. They correct the VAT of the invoice as it was booked, so they need
-- its approval in the books, and what takes the invoice back stops while another batch holds one.
--
-- p_tax_splits names, for a Skonto or reduction on an invoice with several tax cases, the gross amount per tax case
-- as the server computed it: [{source_id, tax_category, tax_rate_basis_points, amount_cents}]. The sum must equal
-- the entry.
create function app_private.accounting_export_lines(p_plan public.accounting_exports, p_tax_splits jsonb)
returns setof app_private.accounting_export_line language plpgsql stable security invoker set search_path = '' as $$
begin
  return query
  with recursive mapping as (
    select m.* from public.accounting_mapping_versions m
    where m.id = p_plan.mapping_id and m.organization_id = p_plan.organization_id
  -- Materialized here and below: a query read once would run again for every line.
  ), splits as materialized (
    select jsonb_object_agg(concat_ws(' ', s.source_id, s.tax_category, s.tax_rate_basis_points), s.amount_cents) as given
    from jsonb_to_recordset(p_tax_splits)
      s (source_id uuid, tax_category text, tax_rate_basis_points integer, amount_cents bigint)
  -- The replaced batch's facts with every Storno and corrected invoice that followed one of them.
  ), corrections (id) as (
    select f.source_id from public.accounting_export_facts f where f.export_id = p_plan.replaces_export_id
    union
    select next.id from corrections cross join lateral (
      select i.id from public.invoices i where i.cancels_invoice_id = corrections.id
      union all select i.id from public.invoices i where i.corrects_invoice_id = corrections.id
    ) next
  -- change is what the fact adds to the open items: to a claim on a customer, or to a debt to a supplier.
  ), facts as (
    select 'customer_invoice' as kind, i.id as source_id, i.cancels_invoice_id is not null as is_reversal,
      i.id as invoice_id, null::uuid as payment_id, null::uuid as supplier_invoice_id, null::integer as approved_version,
      i.issue_date as document_date, i.gross_cents::numeric as change, 1 as sign, null as payment_kind,
      i.id as about_invoice, null::uuid as about_supplier_invoice, true as is_due, i.cancels_invoice_id as corrects,
      mapping.customer_invoices_from as since
    from public.invoices i cross join mapping
    where i.organization_id = p_plan.organization_id and i.status <> 'entwurf'
    union all
    select case when f.invoice_id is null then 'supplier_payment' else 'customer_payment' end, f.id,
      f.reverses_payment_id is not null, null, f.id, null, null, f.payment_date, entry.sign * f.amount_cents::numeric,
      entry.sign, f.kind, f.invoice_id, f.supplier_invoice_id, true, f.reverses_payment_id,
      case when f.invoice_id is null then mapping.supplier_payments_from else mapping.customer_payments_from end
    from public.invoice_payments f cross join mapping
    cross join lateral (
      select case when (f.kind = 'refund') = (f.reverses_payment_id is null) then 1 else -1 end as sign
    ) entry
    where f.organization_id = p_plan.organization_id
    union all
    -- An approval is booked once. It is taken back when its invoice was rejected, or approved with other values,
    -- since. An invoice that is being checked again or disputed changes nothing yet. In a replacement a new approval
    -- waits while another batch holds one: only the next batch can take that one back.
    select 'supplier_invoice', e.id, turn.is_reversal, null, null, i.id, e.version, stated.issue_date,
      turn.sign * stated.gross_cents::numeric, turn.sign, null, null, i.id,
      case when turn.is_reversal then booked.source_id is not null and (i.state = 'rejected'
          or (i.state = 'approved' and stated.version < newest.version))
        else i.state = 'approved' and i.version = e.version and not exists (
          select 1 from public.accounting_export_facts standing
          where standing.supplier_invoice_id = i.id and not standing.is_reversal
            and (standing.approved_version > newest.version or standing.export_id <> p_plan.replaces_export_id)
            and not exists (select 1 from public.accounting_export_facts undone where undone.is_reversal
              and undone.supplier_invoice_id = i.id and undone.approved_version = standing.approved_version)) end,
      case when turn.is_reversal then e.id else (
        -- offset 0 as below: otherwise every approval would read the replaced batch.
        select earlier.source_id from (
          select own.* from public.accounting_export_facts own
          where own.supplier_invoice_id = i.id and not own.is_reversal offset 0
        ) earlier where earlier.export_id = p_plan.replaces_export_id limit 1) end,
      mapping.supplier_invoices_from
    from public.supplier_invoice_events e cross join mapping
    join public.supplier_invoices i on i.id = e.supplier_invoice_id and i.organization_id = e.organization_id
    cross join lateral (
      select max(r.version) as version from public.supplier_invoice_revisions r where r.supplier_invoice_id = i.id
    ) newest
    cross join lateral (
      select r.* from public.supplier_invoice_revisions r
      where r.supplier_invoice_id = i.id and r.version <= e.version
      order by r.version desc limit 1
    ) stated
    left join public.accounting_export_facts booked
      on booked.source_id = e.id and not booked.is_reversal and booked.organization_id = e.organization_id
    cross join lateral (
      select given.is_reversal, case when (stated.kind = 'credit_note') = given.is_reversal then 1 else -1 end as sign
      from (values (false), (true)) given (is_reversal)
    ) turn
    where e.organization_id = p_plan.organization_id and e.event_type = 'approved'
  ), chosen as (
    select f.*, held.source_id is not null as is_held,
      -- The invoice whose Skonto and reductions can stop this fact: for a Storno, the one it cancels.
      case when f.kind = 'customer_invoice' then f.corrects
        else coalesce(f.about_invoice, f.about_supplier_invoice) end as deducted_from
    from facts f
    left join public.accounting_export_facts held on held.source_id = f.source_id and held.is_reversal = f.is_reversal
      and held.organization_id = p_plan.organization_id
    left join public.accounting_export_facts corrected on corrected.source_id = f.corrects and not corrected.is_reversal
      and corrected.organization_id = p_plan.organization_id
    where f.kind = any (p_plan.covered_kinds) and case
      when held.source_id is not null then held.export_id = p_plan.replaces_export_id
      when not f.is_due then false
      when p_plan.replaces_export_id is null then
        f.document_date is null or f.document_date between f.since and p_plan.period_to
      else (corrected.export_id = p_plan.replaces_export_id or f.source_id in (select id from corrections))
        and (f.document_date is null or f.document_date between p_plan.period_from and p_plan.period_to) end
  -- The other half of each pair that stands in another batch. What was taken back does not follow a rejected batch,
  -- whose replacement will follow it.
  ), paired as (
    select c.*, other.source_id as mirrored_source_id, other.export_id as mirrored_export_id
    from chosen c
    left join lateral (
      select half.source_id, half.export_id from (
        select case when c.is_reversal then c.corrects else c.source_id end as id
        union all select i.id from public.invoices i where i.cancels_invoice_id = c.source_id
        union all select undo.id from public.invoice_payments undo where undo.reverses_payment_id = c.source_id
      ) related
      join public.accounting_export_facts half on half.source_id = related.id and half.is_reversal <> c.is_reversal
      where half.export_id is distinct from p_plan.replaces_export_id and (c.is_reversal
        or app_private.accounting_export_state(p_plan.organization_id, half.export_id) <> 'rejected')
    ) other on true
  ), mirrored_partners as materialized (
    select jsonb_object_agg(concat_ws(' ', c.export_id, c.account_number), to_jsonb(c)) as given
    from public.accounting_export_partners c
    where c.export_id = any (array(select distinct paired.mirrored_export_id from paired))
  -- What a payment entry says about a supplier invoice comes from the approval that stands in the books once this
  -- batch is closed: one in this batch (place 2), else one in another (1), and neither taken back. Where none stands
  -- (0), from the last approval, and from the newest values where nobody approved any. Read once per invoice.
  ), bills as materialized (
    select jsonb_object_agg(bill.id, to_jsonb(approval)) as given
    from (
      select c.about_supplier_invoice as id,
        array_agg(c.approved_version) filter (where c.approved_version is not null and not c.is_reversal) as added,
        array_agg(c.approved_version) filter (where c.approved_version is not null and c.is_reversal) as undone
      from chosen c where c.about_supplier_invoice is not null group by c.about_supplier_invoice
    ) bill
    cross join lateral (
      select e.version, case
          when array_position(bill.undone, e.version) is not null or elsewhere.is_undone then 0
          when array_position(bill.added, e.version) is not null then 2
          when elsewhere.is_undone is not null then 1 else 0 end as place
      from public.supplier_invoice_events e
      cross join lateral (
        select bool_or(f.is_reversal) as is_undone from public.accounting_export_facts f
        where f.supplier_invoice_id = bill.id and f.approved_version = e.version
          and f.export_id is distinct from p_plan.replaces_export_id
      ) elsewhere
      where e.supplier_invoice_id = bill.id and e.event_type = 'approved'
      order by place desc, e.version desc limit 1
    ) approval
  -- Per invoice with Skonto or reductions that nobody reversed, read once: whether they exceed what it asks for,
  -- whether another batch holds one, and whether its approval stands in no batch. An invoice dated before the first
  -- day is in the books without WerkFlow, and so is every one while supplier invoices are not handed over at all.
  ), deductions as materialized (
    select jsonb_object_agg(about.id, jsonb_build_object('exceed', taken.cents > case
        when i.status = 'ausgestellt' then greatest(i.gross_cents, 0)
        when bill.state <> 'rejected' then abs(r.gross_cents) else 0 end,
      'elsewhere', taken.elsewhere,
      'unbooked', bill.state <> 'rejected' and 'supplier_invoice' = any (p_plan.covered_kinds)
        and coalesce(approval.place, 0) = 0
        and (approval.version is not null and r.issue_date < mapping.supplier_invoices_from) is not true)) as given
    from (select distinct c.deducted_from as id from chosen c where c.deducted_from is not null) about
    cross join mapping
    cross join bills
    cross join lateral (select (bills.given -> about.id::text ->> 'version')::integer as version,
      (bills.given -> about.id::text ->> 'place')::integer as place) approval
    cross join lateral (
      select sum(case when f.reverses_payment_id is null then f.amount_cents else -f.amount_cents end) as cents,
        bool_or(f.reverses_payment_id is null and standing.source_id is not null and not exists (
          select 1 from public.invoice_payments undo where undo.reverses_payment_id = f.id)) as elsewhere
      from (
        select own.* from public.invoice_payments own where own.invoice_id = about.id
        union all select own.* from public.invoice_payments own where own.supplier_invoice_id = about.id
      ) f
      left join public.accounting_export_facts standing on standing.source_id = f.id and not standing.is_reversal
        and standing.export_id is distinct from p_plan.replaces_export_id
      where f.kind in ('skonto', 'reduction')
    ) taken
    left join public.invoices i on i.id = about.id and i.organization_id = p_plan.organization_id
    left join public.supplier_invoices bill on bill.id = about.id and bill.organization_id = p_plan.organization_id
    left join lateral (
      select revision.* from public.supplier_invoice_revisions revision
      where revision.supplier_invoice_id = about.id
        and (approval.version is null or revision.version <= approval.version)
      order by revision.version desc limit 1
    ) r on true
    where taken.cents > 0
  ), documents as (
    select c.*, i.recipient_client_id as client_id, r.supplier_id, coalesce(i.invoice_number, r.invoice_number) as number,
      i.issue_snapshot -> 'buyer' as buyer, i.kind as invoice_kind, coalesce(i.cancels_invoice_id, i.id) as stated_by,
      r.id as revision_id, r.seller_name,
      -- A credit from a supplier is a negative debt, so Skonto on it adds to the open items.
      case when c.payment_kind in ('skonto', 'reduction')
          and case r.kind when 'credit_note' then r.gross_cents > 0 else r.gross_cents < 0 end
        then -1 else 1 end as direction,
      -- Skonto and reductions that stand, and what takes back an invoice, ask what is still deducted from it.
      case when case when c.payment_kind is null then c.is_reversal and not c.is_held
          else c.payment_kind in ('skonto', 'reduction') and not c.is_reversal and not exists (
            select 1 from public.invoice_payments undo where undo.reverses_payment_id = c.source_id) end
        then deductions.given -> c.deducted_from::text end as deducted
    from paired c cross join deductions cross join bills
    cross join lateral (select coalesce(c.approved_version,
      (bills.given -> c.about_supplier_invoice::text ->> 'version')::integer) as version) approval
    left join public.invoices i on i.id = c.about_invoice and i.organization_id = p_plan.organization_id
    left join lateral (
      select revision.* from public.supplier_invoice_revisions revision
      where revision.supplier_invoice_id = c.about_supplier_invoice
        and (approval.version is null or revision.version <= approval.version)
      order by revision.version desc limit 1
    ) r on true
  ), parts as (
    select d.*, part.purpose, part.tax_category, part.tax_rate_basis_points, part.cents,
      part.mirrored_partner, part.mirrored_account, part.mirrored_tax_key, part.mirrored_number,
      sum(part.cents) over (partition by d.source_id, d.is_reversal) as booked,
      case when d.mirrored_export_id is null then d.change * d.direction
        else sum(part.cents) over (partition by d.source_id, d.is_reversal) end as expected
    from documents d
    left join lateral (
      select live.*, null::text as mirrored_partner, null::text as mirrored_account, null::text as mirrored_tax_key,
        null::text as mirrored_number
      from (
        select case d.invoice_kind when 'anzahlungsrechnung' then 'deposit' when 'abschlagsrechnung' then 'progress'
            else 'revenue' end as purpose, t.tax_category, t.tax_rate_basis_points, t.gross_cents::numeric as cents
        from app_private.invoice_tax_cases(p_plan.organization_id, d.invoice_id) t
        where d.kind = 'customer_invoice'
        union all
        select case deduction.kind when 'anzahlungsrechnung' then 'deposit' else 'progress' end, deduction.tax_category,
          deduction.tax_rate_basis_points,
          case when d.is_reversal then 1 else -1 end * sum(deduction.net_cents + deduction.tax_cents)
        from public.invoice_deductions deduction
        where d.kind = 'customer_invoice' and deduction.invoice_id = d.stated_by
        group by deduction.kind, deduction.tax_category, deduction.tax_rate_basis_points
        union all
        select 'expense', t.tax_category, t.tax_rate_basis_points, d.sign * (t.net_cents + t.tax_cents)::numeric
        from public.supplier_invoice_taxes t
        where d.kind = 'supplier_invoice' and t.revision_id = d.revision_id
        union all
        select 'money', null, null, d.change where d.payment_kind in ('payment', 'refund')
        union all
        -- Skonto and a reduction change the tax of the invoice's own tax cases, without those of 0. Where all are 0,
        -- the first one takes Skonto that was reversed; Skonto that stands there exceeds the invoice.
        select case when d.kind = 'customer_payment' then 'customer_' else 'supplier_' end || d.payment_kind,
          t.tax_category, t.tax_rate_basis_points, d.direction
            * case when t.cases > 1 then d.sign * s.amount_cents else d.change end
        from (
          select given.*, count(*) filter (where given.cents <> 0) over () as cases,
            row_number() over (order by (given.cents = 0), given.tax_category, given.tax_rate_basis_points) as position
          from (
            select own.tax_category, own.tax_rate_basis_points, own.gross_cents as cents
            from app_private.invoice_tax_cases(p_plan.organization_id, d.about_invoice) own
            union all
            select stated.tax_category, stated.tax_rate_basis_points, stated.net_cents + stated.tax_cents
            from public.supplier_invoice_taxes stated
            where d.kind = 'supplier_payment' and stated.revision_id = d.revision_id
          ) given
        ) t
        cross join lateral (select (splits.given ->> concat_ws(' ', d.source_id, t.tax_category,
          t.tax_rate_basis_points))::bigint as amount_cents from splits) s
        where d.payment_kind in ('skonto', 'reduction') and t.position <= greatest(t.cases, 1)
      ) live where d.mirrored_export_id is null
      union all
      select item.purpose, item.tax_category, item.tax_rate_basis_points,
        case when (item.side = 'debit') = (item.kind like 'customer%') then -1 else 1 end
          * item.amount_cents::numeric,
        item.account_number, item.contra_account_number, item.tax_key, item.document_number
      from (
        -- offset 0 keeps the batch out of the lookup, which would read the whole batch for every document.
        select i.* from public.accounting_export_items i
        where i.source_id = d.mirrored_source_id and i.is_reversal <> d.is_reversal offset 0
      ) item where item.export_id = d.mirrored_export_id
    ) part on true
  )
  select p.kind, p.source_id, p.is_reversal, p.is_held, p.invoice_id, p.payment_id, p.supplier_invoice_id,
    p.approved_version, p.client_id, p.supplier_id, stated.number, p.document_date, p.purpose, p.tax_category,
    p.tax_rate_basis_points, card.account_number, contra.account_number, contra.tax_key,
    case when (p.cents > 0) = (p.kind like 'customer%') then 'debit' else 'credit' end, abs(p.cents)::bigint,
    to_jsonb(card) - 'has_more_lines',
    array_remove(array[
      case when p.document_date is null then 'date_missing'
        when p.document_date < p_plan.period_from then 'earlier_period' end,
      case when stated.number is null then 'document_number_missing'
        when stated.number !~ '^[A-Za-z0-9_$&%*+/-]{1,36}$' then 'document_number_not_allowed' end,
      case when contra.account_number is null then 'account_missing'
        when char_length(contra.account_number) > mapping.account_length then 'account_not_allowed' end,
      case when card.account_number is null then 'partner_account_missing'
        when char_length(card.account_number) <> mapping.account_length + 1 then 'partner_account_not_allowed' end,
      case when card.account_number is not null and (coalesce(card.name, '') !~ '[^[:space:]]'
          or not app_private.fits_datev_text(card.name, case card.holder_kind when 'person' then 30 else 50 end))
        then 'partner_name_not_allowed' end,
      case when card.street is not null and (not card.has_more_lines and app_private.fits_datev_text(card.street, 36)
          and app_private.fits_datev_text(card.address_addition, 36) and app_private.fits_datev_text(card.city, 30)
          and card.postal_code ~ '^\d{0,10}$' and card.country_code ~ '^[A-Z]{2}$') is not true
        then 'partner_address_not_allowed' end,
      case when p.cents is null and p.purpose is not null then 'tax_split_missing'
        when p.booked is distinct from p.expected then 'amounts_do_not_add_up' end,
      case when p.payment_kind is not null and (p.deducted ->> 'exceed')::boolean then 'reduction_exceeds_invoice' end,
      case when p.payment_kind is not null and (p.deducted ->> 'unbooked')::boolean then 'invoice_not_handed_over' end,
      case when p.payment_kind is null and (p.deducted ->> 'elsewhere')::boolean then 'reduction_not_reversed' end,
      case when min(card.holder_id::text) over (partition by card.account_number)
        <> max(card.holder_id::text) over (partition by card.account_number) then 'account_used_twice' end,
      case when abs(p.cents) > 999999999999 then 'amount_out_of_range' end
    ], null)
  from parts p cross join mapping
  left join public.accounting_mapping_accounts account on account.mapping_id = mapping.id
    and account.organization_id = p_plan.organization_id and account.purpose = p.purpose
    and account.tax_category is not distinct from p.tax_category
    and account.tax_rate_basis_points is not distinct from p.tax_rate_basis_points
  cross join lateral (select coalesce(p.mirrored_account, account.account_number) as account_number,
    case when p.mirrored_account is null then account.tax_key else p.mirrored_tax_key end as tax_key) contra
  -- A Stornorechnung has a number of its own; a payment and an approval taken back keep theirs.
  cross join lateral (select case when p.kind = 'customer_invoice' then p.number
    else coalesce(p.mirrored_number, p.number) end as number) stated
  left join lateral (
    select own.account_number, own.holder_id, own.holder_kind, coalesce(own.name, p.buyer ->> 'name', p.seller_name, supplier.name) as name,
      own.first_name, coalesce(own.street, p.buyer #>> '{address,lines,0}') as street,
      case when own.street is null then coalesce(p.buyer #>> '{address,lines,1}', '') else own.address_addition end
        as address_addition,
      coalesce(own.postal_code, p.buyer #>> '{address,postalCode}') as postal_code,
      coalesce(own.city, p.buyer #>> '{address,city}') as city,
      coalesce(own.country_code, p.buyer #>> '{address,countryCode}') as country_code, own.vat_id,
      own.street is null and p.buyer #>> '{address,lines,2}' is not null as has_more_lines
    from (
      select c.supplier_id, c.client_id as holder_id, c.account_number, c.holder_kind, c.name, c.first_name, c.street,
        c.address_addition, c.postal_code, c.city, c.country_code, c.vat_id
      from public.accounting_partner_accounts c where p.mirrored_export_id is null
        and c.client_id = p.client_id
      union all
      select c.supplier_id, c.supplier_id, c.account_number, c.holder_kind, c.name, c.first_name, c.street,
        c.address_addition, c.postal_code, c.city, c.country_code, c.vat_id
      from public.accounting_partner_accounts c where p.mirrored_export_id is null
        and c.supplier_id = p.supplier_id
      union all
      select null, c.holder_id, c.account_number, c.holder_kind, c.name, c.first_name, c.street, c.address_addition,
        c.postal_code, c.city, c.country_code, c.vat_id
      from mirrored_partners cross join lateral jsonb_populate_record(null::public.accounting_export_partners,
        mirrored_partners.given -> concat_ws(' ', p.mirrored_export_id, p.mirrored_partner)) c
      where p.mirrored_export_id is not null
    ) own
    left join public.inventory_suppliers supplier
      on supplier.id = own.supplier_id and supplier.organization_id = p_plan.organization_id
  ) card on true
  -- A tax case of 0 books nothing, and neither does a document of 0 without one. A sum that is wrong always shows.
  where (p.cents is distinct from 0 or p.booked is distinct from p.expected)
    and (p.purpose is not null or p.change is distinct from 0)
  order by p.kind, p.document_date, stated.number, p.is_reversal, p.source_id, p.purpose, p.tax_category,
    p.tax_rate_basis_points;
end $$;
revoke all on function app_private.accounting_export_lines(public.accounting_exports, jsonb) from public, anon, authenticated;
grant execute on function app_private.accounting_export_lines(public.accounting_exports, jsonb) to service_role;

-- What a batch would hold, with the reasons that stop a line. Refusals: not_authorized and those of
-- plan_accounting_export.
create function app_private.preview_accounting_export(
  p_actor_id uuid, p_organization_id uuid, p_period_from date, p_period_to date,
  p_replaces_export_id uuid default null, p_tax_splits jsonb default '[]'
)
returns setof app_private.accounting_export_line language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return query select line.* from app_private.accounting_export_lines(app_private.plan_accounting_export(
    p_organization_id, p_period_from, p_period_to, p_replaces_export_id), p_tax_splits) line;
end $$;
revoke all on function app_private.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb) to service_role;

create function app_private.write_accounting_export(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_period_from date, p_period_to date,
  p_replaces_export_id uuid, p_tax_splits jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan public.accounting_exports;
  v_lines app_private.accounting_export_line[];
  v_id uuid;
begin
  perform app_private.lock_accounting(p_organization_id, p_actor_id);
  v_plan := app_private.plan_accounting_export(p_organization_id, p_period_from, p_period_to, p_replaces_export_id);
  v_lines := array(select line from app_private.accounting_export_lines(v_plan, p_tax_splits) line);
  if cardinality(v_lines) = 0 then raise exception 'accounting_export_empty'; end if;
  if exists (select 1 from unnest(v_lines) line where line.problems is distinct from '{}') then
    raise exception 'accounting_export_blocked';
  end if;
  -- DATEV takes no more in one file; the office closes shorter periods then.
  if cardinality(v_lines) > 99999 then raise exception 'accounting_export_too_large'; end if;
  insert into public.accounting_exports (organization_id, number, period_from, period_to, fiscal_year_start,
    covered_kinds, mapping_id, replaces_export_id, created_by, attempt_key)
  select p_organization_id, coalesce(max(e.number), 0) + 1, v_plan.period_from, v_plan.period_to,
    v_plan.fiscal_year_start, v_plan.covered_kinds, v_plan.mapping_id, p_replaces_export_id, p_actor_id, p_attempt_key
  from public.accounting_exports e where e.organization_id = p_organization_id
  returning id into v_id;
  update public.accounting_export_facts f set export_id = v_id
  where f.export_id = p_replaces_export_id and f.organization_id = p_organization_id;
  insert into public.accounting_export_facts (organization_id, source_id, is_reversal, export_id, invoice_id, payment_id,
    supplier_invoice_id, approved_version)
  select distinct p_organization_id, line.source_id, line.is_reversal, v_id, line.invoice_id, line.payment_id,
    line.supplier_invoice_id, line.approved_version
  from unnest(v_lines) line where not line.is_held;
  insert into public.accounting_export_items (organization_id, export_id, position, kind, source_id, is_reversal,
    document_number, document_date, purpose, tax_category, tax_rate_basis_points, account_number,
    contra_account_number, tax_key, side, amount_cents)
  select p_organization_id, v_id, line.ordinality, line.kind, line.source_id, line.is_reversal,
    line.document_number, line.document_date, line.purpose, line.tax_category,
    line.tax_rate_basis_points, line.account_number, line.contra_account_number, line.tax_key, line.side,
    line.amount_cents
  from unnest(v_lines) with ordinality line;
  insert into public.accounting_export_partners (organization_id, export_id, account_number, holder_id, holder_kind, name,
    first_name, street, address_addition, postal_code, city, country_code, vat_id)
  select distinct on (card.account_number) p_organization_id, v_id, card.account_number, card.holder_id, card.holder_kind, card.name,
    card.first_name, card.street, case when card.street is not null then card.address_addition end, card.postal_code,
    card.city, card.country_code, card.vat_id
  from unnest(v_lines) line
  cross join lateral jsonb_populate_record(null::public.accounting_export_partners, line.partner) card
  order by card.account_number, line.document_date desc, line.document_number desc;
  insert into public.accounting_export_events (organization_id, export_id, state, actor_id)
  select p_organization_id, reached.id, reached.state, p_actor_id
  from (values (v_id, 'draft'), (p_replaces_export_id, 'replaced')) reached (id, state) where reached.id is not null;
  return v_id;
exception when data_exception then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_accounting_export(uuid, uuid, uuid, date, date, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.write_accounting_export(uuid, uuid, uuid, date, date, uuid, jsonb) to service_role;

-- Closes a period into a batch, or replaces a rejected one, and answers its id. preview_accounting_export names the
-- lines behind accounting_export_blocked. Refusals: not_authorized, attempt_changed, accounting_export_blocked,
-- accounting_export_empty, accounting_export_too_large and those of plan_accounting_export.
create function app_private.close_accounting_export(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_period_from date, p_period_to date,
  p_replaces_export_id uuid default null, p_tax_splits jsonb default '[]'
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'close_accounting_export',
    jsonb_build_array(p_period_from, p_period_to, p_replaces_export_id, p_tax_splits));
  if not v_first then
    select e.id into strict v_id from public.accounting_exports e
    where e.organization_id = p_organization_id and e.attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_accounting_export(p_actor_id, p_organization_id, p_attempt_key, p_period_from, p_period_to,
    p_replaces_export_id, p_tax_splits);
end $$;
revoke all on function app_private.close_accounting_export(uuid, uuid, uuid, date, date, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.close_accounting_export(uuid, uuid, uuid, date, date, uuid, jsonb) to service_role;

create function app_private.write_accounting_export_state(
  p_actor_id uuid, p_organization_id uuid, p_export_id uuid, p_state text, p_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_state text;
begin
  perform app_private.lock_accounting(p_organization_id, p_actor_id);
  v_state := app_private.accounting_export_state(p_organization_id, p_export_id);
  if v_state is null then raise exception 'accounting_export_not_found'; end if;
  if (case p_state when 'handed_over' then v_state = 'draft' when 'accepted' then v_state = 'handed_over'
    when 'rejected' then v_state in ('draft', 'handed_over', 'accepted') end) is not true then
    raise exception 'state_not_allowed';
  end if;
  if p_state = 'rejected' and coalesce(p_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;
  insert into public.accounting_export_events (organization_id, export_id, state, reason, actor_id)
  values (p_organization_id, p_export_id, p_state, case when p_reason ~ '[^[:space:]]' then p_reason end, p_actor_id);
end $$;
revoke all on function app_private.write_accounting_export_state(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function app_private.write_accounting_export_state(uuid, uuid, uuid, text, text) to service_role;

-- Records that a batch was handed over, accepted or rejected. The accountant can find a mistake after accepting, so
-- an accepted batch can still be rejected; only a rejected one is replaced. Refusals: not_authorized,
-- attempt_changed, accounting_export_not_found, state_not_allowed, reason_required.
create function app_private.record_accounting_export_state(
  p_actor_id uuid, p_organization_id uuid, p_export_id uuid, p_attempt_key uuid, p_state text, p_reason text default null
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'record_accounting_export_state', jsonb_build_array(p_export_id, p_state, p_reason));
  if not v_first then return; end if;
  perform app_private.write_accounting_export_state(p_actor_id, p_organization_id, p_export_id, p_state, p_reason);
end $$;
revoke all on function app_private.record_accounting_export_state(uuid, uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function app_private.record_accounting_export_state(uuid, uuid, uuid, uuid, text, text) to service_role;

-- One batch with its mapping, control totals, items, customers and suppliers, and history. The totals are read from
-- the items, which never change. A covered kind without a document counts 0; a kind that is not covered is missing.
-- open_change_cents is what the kind adds to the claims on customers or to the debts to suppliers.
-- Refusals: not_authorized, accounting_export_not_found.
create function app_private.get_accounting_export(p_actor_id uuid, p_organization_id uuid, p_export_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select to_jsonb(e) || jsonb_build_object(
    'state', app_private.accounting_export_state(p_organization_id, e.id),
    'mapping', (select to_jsonb(m) from public.accounting_mapping_versions m
      where m.id = e.mapping_id and m.organization_id = p_organization_id),
    'totals', (select jsonb_object_agg(total.kind, to_jsonb(total) - 'kind') from (
      select covered.kind, count(distinct (i.source_id, i.is_reversal)) filter (where i.id is not null) as documents,
        count(i.id) as bookings, coalesce(sum(i.amount_cents) filter (where i.side = 'debit'), 0) as debit_cents,
        coalesce(sum(i.amount_cents) filter (where i.side = 'credit'), 0) as credit_cents,
        coalesce(sum(case when (i.side = 'debit') = (i.kind like 'customer%') then i.amount_cents
          else -i.amount_cents end), 0) as open_change_cents
      from unnest(e.covered_kinds) covered (kind)
      left join public.accounting_export_items i
        on i.export_id = e.id and i.organization_id = p_organization_id and i.kind = covered.kind
      group by covered.kind
    ) total),
    'items', (select jsonb_agg(i order by i.position) from public.accounting_export_items i
      where i.export_id = e.id and i.organization_id = p_organization_id),
    'partners', (select jsonb_agg(p order by p.account_number) from public.accounting_export_partners p
      where p.export_id = e.id and p.organization_id = p_organization_id),
    'events', (select jsonb_agg(event order by event.created_at) from public.accounting_export_events event
      where event.export_id = e.id and event.organization_id = p_organization_id)
  ) into v_detail
  from public.accounting_exports e where e.id = p_export_id and e.organization_id = p_organization_id;
  if not found then raise exception 'accounting_export_not_found'; end if;
  return v_detail;
end $$;
revoke all on function app_private.get_accounting_export(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.get_accounting_export(uuid, uuid, uuid) to service_role;
