-- What the page for accounts and account numbers reads, and several account numbers saved in one call
-- (werk-flow/werkflow-planning#1337).
--
-- 1. The readers propose nothing but the next free customer number. An account, a tax key and a start day stay empty
--    until the office saves the accountant's.
-- 2. A proposal reserves nothing: two offices that ask at once get the same number, and saving decides.
-- 3. A customer's number moves without its DATEV name and address, which only save_accounting_partner_account changes.
-- 4. The functions stay in app_private until a screen calls them, and recheck the actor.
-- Safe for the previous release: no released code calls the replaced function.

-- The countries of ISO 3166-1, by their two letters. The check of an address and of a batch both read this list.
create function app_private.country_codes()
returns text[] language sql immutable security invoker set search_path = '' as $$
  select string_to_array('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BL BJ BM BN BO BQ BR '
    || 'BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES '
    || 'ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN '
    || 'IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG '
    || 'MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL '
    || 'PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF '
    || 'TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW', ' ');
$$;
revoke all on function app_private.country_codes() from public, anon, authenticated;
grant execute on function app_private.country_codes() to service_role;

-- Both functions that save account numbers run as their caller, so the caller may take this lock. It checks the actor
-- itself and writes nothing.
grant execute on function app_private.lock_accounting(uuid, uuid) to service_role;

-- As 20271222120021_keep_accounting_exports.sql, with the lock, so save_accounting_numbers never meets a number that
-- another session is about to take, and with the check of the country.
-- Refusals: not_authorized, attempt_changed, stale_version, account_number_taken, invalid_country_code, invalid_input.
create or replace function app_private.save_accounting_partner_account(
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
  perform app_private.lock_accounting(p_organization_id, p_actor_id);
  if num_nonnulls(p_client_id, p_supplier_id) <> 1 or p_expected_version is null or jsonb_typeof(p_values) is distinct from 'object'
    or p_values - array['account_number', 'holder_kind', 'name', 'first_name', 'street', 'address_addition',
      'postal_code', 'city', 'country_code', 'vat_id'] <> '{}' then
    raise exception 'invalid_input';
  end if;
  if p_values ->> 'country_code' <> all (app_private.country_codes()) then raise exception 'invalid_country_code'; end if;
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

-- The customers' numbers that DATEV divides off: one digit more than an account of the newest mapping, the first digit
-- 1 to 6. Suppliers have 7 to 9. No row without a mapping, because then the length is not known.
create function app_private.accounting_number_range(p_organization_id uuid)
returns table (first_number integer, last_number integer)
language sql stable security invoker set search_path = '' as $$
  select power(10, m.account_length)::integer, 7 * power(10, m.account_length)::integer - 1
  from public.accounting_mapping_versions m
  where m.organization_id = p_organization_id order by m.version desc limit 1;
$$;
revoke all on function app_private.accounting_number_range(uuid) from public, anon, authenticated;
grant execute on function app_private.accounting_number_range(uuid) to service_role;

-- The newest mapping, with settings and accounts as save_accounting_mapping takes them, who saved it and when, and the
-- range of the customers' numbers. Without a mapping the version is 0, settings is null and accounts is empty.
-- invoice_cases names each kind of invoice and VAT rate that an issued invoice had, by the purpose of its account.
-- Refusal: not_authorized.
create function app_private.get_accounting_mapping(p_actor_id uuid, p_organization_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return (
    select jsonb_build_object('version', coalesce(newest.version, 0),
      'settings', to_jsonb(newest) - array['id', 'organization_id', 'version', 'created_by', 'created_at'],
      'saved_at', newest.created_at,
      'saved_by_name', nullif(btrim(concat_ws(' ', author.first_name, author.last_name)), ''),
      'number_range', (select jsonb_build_object('first', given.first_number::text, 'last', given.last_number::text)
        from app_private.accounting_number_range(p_organization_id) given),
      'accounts', (
        select coalesce(jsonb_agg(to_jsonb(account) - array['id', 'organization_id', 'mapping_id']
          order by account.purpose, account.tax_rate_basis_points desc, account.tax_category), '[]')
        from public.accounting_mapping_accounts account
        where account.mapping_id = newest.id and account.organization_id = p_organization_id),
      'invoice_cases', (
        select coalesce(jsonb_agg(to_jsonb(used) order by used.purpose, used.tax_rate_basis_points desc), '[]')
        from (
          -- The purposes are those of accounting_export_lines.
          select distinct case i.kind when 'anzahlungsrechnung' then 'deposit' when 'abschlagsrechnung' then 'progress'
            else 'revenue' end as purpose, line.tax_category, line.tax_rate_basis_points
          from public.invoices i join public.invoice_lines line on line.invoice_id = i.id
          where i.organization_id = p_organization_id and i.status <> 'entwurf'
        ) used))
    from (values (1)) one
    left join lateral (
      select m.* from public.accounting_mapping_versions m
      where m.organization_id = p_organization_id order by m.version desc limit 1
    ) newest on true
    left join public.profiles author on author.id = newest.created_by);
end $$;
revoke all on function app_private.get_accounting_mapping(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.get_accounting_mapping(uuid, uuid) to service_role;

-- One row per given customer of the organization. account is null without a number, else as
-- save_accounting_partner_account takes it, with its version. documents counts what a batch holds on that number and a
-- new number leaves there: a replacement books the documents of a rejected batch on the new one, so they do not count.
create function app_private.accounting_customers(p_organization_id uuid, p_client_ids uuid[])
returns table (client_id uuid, detail jsonb)
language sql stable security invoker set search_path = '' as $$
  with held as materialized (
    select partner.holder_id, partner.account_number, count(distinct (item.source_id, item.is_reversal)) as documents
    from public.accounting_export_partners partner
    join public.accounting_export_items item on item.export_id = partner.export_id
      and item.organization_id = p_organization_id and item.account_number = partner.account_number
    where partner.organization_id = p_organization_id and partner.holder_id = any (p_client_ids)
      and app_private.accounting_export_state(p_organization_id, partner.export_id) not in ('rejected', 'replaced')
    group by partner.holder_id, partner.account_number
  )
  select c.id, jsonb_build_object('client_id', c.id, 'name', c.name, 'documents', coalesce(held.documents, 0),
    'account', to_jsonb(own) - array['id', 'organization_id', 'client_id', 'supplier_id', 'updated_by', 'updated_at'])
  from public.clients c
  left join public.accounting_partner_accounts own on own.client_id = c.id and own.organization_id = p_organization_id
  left join held on held.holder_id = c.id and held.account_number = own.account_number
  where c.organization_id = p_organization_id and c.id = any (p_client_ids);
$$;
revoke all on function app_private.accounting_customers(uuid, uuid[]) from public, anon, authenticated;
grant execute on function app_private.accounting_customers(uuid, uuid[]) to service_role;

-- The customers whose name or account number holds p_search, those without a number too: an exact name or number first,
-- then by name. total counts every match, numbered_count every customer with a number. A blank search finds nobody.
-- Refusals: not_authorized, invalid_input.
create function app_private.search_accounting_customers(
  p_actor_id uuid, p_organization_id uuid, p_search text default '', p_limit integer default 20
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_search constant text := lower(btrim(coalesce(p_search, '')));
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if coalesce(p_limit, 0) not between 1 and 100 then raise exception 'invalid_input'; end if;
  return (
    with matching as materialized (
      select c.id, row_number() over (order by lower(c.name) = v_search or own.account_number is not distinct from v_search
        desc, lower(c.name), c.id) as place
      from public.clients c
      left join public.accounting_partner_accounts own
        on own.client_id = c.id and own.organization_id = p_organization_id
      where c.organization_id = p_organization_id and v_search <> ''
        and (strpos(lower(c.name), v_search) > 0 or strpos(own.account_number, v_search) > 0)
    )
    select jsonb_build_object('total', (select count(*) from matching),
      'numbered_count', (select count(*) from public.accounting_partner_accounts numbered
        where numbered.organization_id = p_organization_id and numbered.client_id is not null),
      'rows', (select coalesce(jsonb_agg(found.detail order by matching.place), '[]')
        from app_private.accounting_customers(p_organization_id,
          array(select id from matching where place <= p_limit)) found
        join matching on matching.id = found.client_id)));
end $$;
revoke all on function app_private.search_accounting_customers(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function app_private.search_accounting_customers(uuid, uuid, text, integer) to service_role;

-- The given customers in the given order, each one without a number with the next free one as proposed_number. That is
-- null for a customer who has a number, and for all without a mapping. The numbers go on after the highest one, and
-- from the start of the range through the gaps once its end is reached. A number that any batch used is not free,
-- because the accountant has it under that customer. Refusals: not_authorized, invalid_input, account_numbers_used_up.
create function app_private.propose_accounting_numbers(p_actor_id uuid, p_organization_id uuid, p_client_ids uuid[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_first integer;
  v_last integer;
  v_missing boolean;
  v_rows jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Each given customer once, and each one of this organization.
  if p_client_ids is null or cardinality(p_client_ids) is distinct from (select count(*) from public.clients c
      where c.organization_id = p_organization_id and c.id = any (p_client_ids)) then
    raise exception 'invalid_input';
  end if;
  select given.first_number, given.last_number into v_first, v_last
  from app_private.accounting_number_range(p_organization_id) given;
  -- One statement, so a number saved meanwhile is never both a customer's and another one's proposal.
  with asked as materialized (
    select customer.detail, given.place, state.is_open,
      count(*) filter (where state.is_open) over (order by given.place)::integer as turn
    from unnest(p_client_ids) with ordinality given (id, place)
    join app_private.accounting_customers(p_organization_id, p_client_ids) customer on customer.client_id = given.id
    cross join lateral (select customer.detail -> 'account' = 'null' as is_open) state
  ), taken as materialized (
    select distinct used.account_number::integer as number from (
      select own.account_number from public.accounting_partner_accounts own where own.organization_id = p_organization_id
      union all select partner.account_number from public.accounting_export_partners partner
      where partner.organization_id = p_organization_id
    ) used where used.account_number::integer between v_first and v_last
  ), known as materialized (
    select coalesce(max(taken.number), v_first - 1) as highest, count(*)::integer as amount,
      (select count(*)::integer from asked where asked.is_open) as wanted
    from taken
  ), candidate as (
    select generate_series(known.highest + 1, least(v_last, known.highest + known.wanted)) as number from known
    union
    -- As many as are taken and wanted together always hold as many free ones as are wanted.
    select generate_series(v_first, least(v_last, v_first + known.amount + known.wanted - 1)) from known
  ), free as (
    select candidate.number, row_number() over (order by candidate.number < known.highest, candidate.number) as turn
    from candidate cross join known
    where not exists (select 1 from taken where taken.number = candidate.number)
  )
  select coalesce(bool_or(asked.is_open and free.number is null), false),
    coalesce(jsonb_agg(asked.detail || jsonb_build_object('proposed_number', free.number::text) order by asked.place), '[]')
  into v_missing, v_rows
  from asked left join free on asked.is_open and free.turn = asked.turn;
  if v_first is not null and v_missing then raise exception 'account_numbers_used_up'; end if;
  return v_rows;
end $$;
revoke all on function app_private.propose_accounting_numbers(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function app_private.propose_accounting_numbers(uuid, uuid, uuid[]) to service_role;

-- Saves the account numbers of several customers, all or none: p_numbers is [{client_id, expected_version,
-- account_number}] with version 0 for a customer without one, and the answer [{client_id, account_number, version}] in
-- its order. A new customer goes to DATEV under its whole name, as a company does: WerkFlow keeps one name, and no rule
-- tells a last name from a first one. A number that another customer or supplier has, or that the call gives twice, is
-- taken; the error's detail lists each as a JSON array.
-- Refusals: not_authorized, attempt_changed, stale_version, account_number_taken, invalid_input.
create function app_private.save_accounting_numbers(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_numbers jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_taken jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'save_accounting_numbers',
    jsonb_build_array(p_numbers));
  if v_first then
    perform app_private.lock_accounting(p_organization_id, p_actor_id);
    if jsonb_typeof(p_numbers) is distinct from 'array' or p_numbers = '[]'
      or exists (select 1 from jsonb_array_elements(p_numbers) given
        where given - array['client_id', 'expected_version', 'account_number'] <> '{}')
      or exists (select 1
        from jsonb_to_recordset(p_numbers) given (client_id uuid, expected_version integer, account_number text)
        group by given.client_id having count(*) > 1
          or num_nulls(given.client_id, min(given.expected_version), min(given.account_number)) > 0) then
      raise exception 'invalid_input';
    end if;
    perform 1 from public.accounting_partner_accounts own where own.organization_id = p_organization_id
      and own.client_id in (select given.client_id from jsonb_to_recordset(p_numbers) given (client_id uuid)) for update;
    if exists (select 1 from jsonb_to_recordset(p_numbers) given (client_id uuid, expected_version integer)
        left join public.accounting_partner_accounts own
          on own.client_id = given.client_id and own.organization_id = p_organization_id
        where coalesce(own.version, 0) <> given.expected_version) then
      raise exception 'stale_version';
    end if;
    select jsonb_agg(distinct given.account_number) into v_taken
    from (
      select asked.*, count(*) over (partition by asked.account_number) as uses
      from jsonb_to_recordset(p_numbers) asked (client_id uuid, account_number text)
    ) given
    where given.uses > 1 or exists (select 1 from public.accounting_partner_accounts other
      where other.organization_id = p_organization_id and other.account_number = given.account_number
        and other.client_id is distinct from given.client_id);
    if v_taken is not null then raise exception 'account_number_taken' using detail = v_taken::text; end if;
    update public.accounting_partner_accounts own set account_number = given.account_number, version = own.version + 1,
      updated_by = p_actor_id, updated_at = clock_timestamp()
    from jsonb_to_recordset(p_numbers) given (client_id uuid, account_number text)
    where own.organization_id = p_organization_id and own.client_id = given.client_id;
    insert into public.accounting_partner_accounts (organization_id, client_id, account_number, holder_kind, updated_by)
    select p_organization_id, given.client_id, given.account_number, 'company', p_actor_id
    from jsonb_to_recordset(p_numbers) given (client_id uuid, expected_version integer, account_number text)
    where given.expected_version = 0;
  end if;
  return (
    select jsonb_agg(jsonb_build_object('client_id', given.value -> 'client_id',
      'account_number', given.value ->> 'account_number',
      'version', (given.value ->> 'expected_version')::integer + 1) order by given.ordinality)
    from jsonb_array_elements(p_numbers) with ordinality given);
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then
  raise exception 'invalid_input';
end $$;
revoke all on function app_private.save_accounting_numbers(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app_private.save_accounting_numbers(uuid, uuid, uuid, jsonb) to service_role;
