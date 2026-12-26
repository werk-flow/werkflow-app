-- What the pages for the months and one handover to the accountant read, and a close that names what its page showed
-- (werk-flow/werkflow-planning#1337).
--
-- 1. The totals of a preview, of a close and of a closed batch come from accounting_export_totals, and their lines from
--    accounting_export_lines, so they are the same before and after closing.
-- 2. The rule of the lines stays as it is. It gets another name, and accounting_export_lines adds two findings to it, so
--    a preview and a close both see them: a country outside ISO 3166-1, and a number outside the range of its side.
-- 3. A close names the fingerprint of the preview its page showed, and compares it under the lock that every close and
--    every change of the accounts takes. A changed account moves neither the number of documents nor the sum.
-- 4. Each reader works in one stable function, whose queries all see the same moment.
-- 5. The functions stay in app_private until a screen calls them, and those a page will call recheck the actor.
-- Safe for the previous release: it has no accounting export, and no code since calls a dropped or renamed function.

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no accounting export, and only database functions called this one
alter function app_private.accounting_export_lines(public.accounting_exports, jsonb) rename to accounting_export_entries;

-- The lines of accounting_export_entries in the same order, with what stops a batch beside the reasons given there.
-- DATEV reads the kind of partner from the number: a customer on 70005 would arrive as a supplier. A number of a wrong
-- length has its own reason already.
create function app_private.accounting_export_lines(p_plan public.accounting_exports, p_tax_splits jsonb)
returns setof app_private.accounting_export_line language plpgsql stable security invoker set search_path = '' as $$
declare
  v_line app_private.accounting_export_line;
  v_last_customer constant integer := (
    select given.last_number from app_private.accounting_number_range(p_plan.organization_id) given);
begin
  for v_line in select * from app_private.accounting_export_entries(p_plan, p_tax_splits) loop
    if v_line.partner ->> 'country_code' <> all (app_private.country_codes())
      and 'partner_address_not_allowed' <> all (v_line.problems) then
      v_line.problems := array_append(v_line.problems, 'partner_address_not_allowed');
    end if;
    if 'partner_account_not_allowed' <> all (v_line.problems)
      and (v_line.account_number::integer <= v_last_customer) <> (v_line.kind like 'customer%') then
      v_line.problems := array_append(v_line.problems, 'partner_account_outside_range');
    end if;
    return next v_line;
  end loop;
end $$;
revoke all on function app_private.accounting_export_lines(public.accounting_exports, jsonb) from public, anon, authenticated;
grant execute on function app_private.accounting_export_lines(public.accounting_exports, jsonb) to service_role;

-- The items of a closed batch as lines, so one rule adds up and compares both.
create function app_private.accounting_export_item_lines(p_organization_id uuid, p_export_id uuid)
returns setof app_private.accounting_export_line language sql stable security invoker set search_path = '' as $$
  select line.* from public.accounting_export_items i
  cross join lateral jsonb_populate_record(null::app_private.accounting_export_line, to_jsonb(i)) line
  where i.export_id = p_export_id and i.organization_id = p_organization_id order by i.position;
$$;
revoke all on function app_private.accounting_export_item_lines(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.accounting_export_item_lines(uuid, uuid) to service_role;

-- What an amount on one side of a kind adds to the claims on customers or to the debts to suppliers.
create function app_private.accounting_change_cents(p_kind text, p_side text, p_amount_cents bigint)
returns bigint language sql immutable security invoker set search_path = '' as $$
  select case when (p_side = 'debit') = (p_kind like 'customer%') then p_amount_cents else -p_amount_cents end;
$$;
revoke all on function app_private.accounting_change_cents(text, text, bigint) from public, anon, authenticated;
grant execute on function app_private.accounting_change_cents(text, text, bigint) to service_role;

-- The control totals per kind, moved here from get_accounting_export. A covered kind without a document counts 0.
create function app_private.accounting_export_totals(p_kinds text[], p_lines app_private.accounting_export_line[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_object_agg(total.kind, (to_jsonb(total) - 'kind') || jsonb_build_object('open_change_cents',
    app_private.accounting_change_cents(total.kind, 'debit', total.debit_cents)
      + app_private.accounting_change_cents(total.kind, 'credit', total.credit_cents)))
  from (
    select covered.kind,
      count(distinct (line.source_id, line.is_reversal)) filter (where line.source_id is not null) as documents,
      count(line.source_id) as bookings,
      coalesce(sum(line.amount_cents) filter (where line.side = 'debit'), 0)::bigint as debit_cents,
      coalesce(sum(line.amount_cents) filter (where line.side = 'credit'), 0)::bigint as credit_cents
    from unnest(p_kinds) covered (kind) left join unnest(p_lines) line on line.kind = covered.kind
    group by covered.kind
  ) total;
$$;
revoke all on function app_private.accounting_export_totals(text[], app_private.accounting_export_line[])
  from public, anon, authenticated;
grant execute on function app_private.accounting_export_totals(text[], app_private.accounting_export_line[]) to service_role;

-- The number of documents and the sum over every kind, for the list and the preview.
create function app_private.accounting_export_sum(p_totals jsonb, out document_count integer, out sum_cents bigint)
language sql immutable security invoker set search_path = '' as $$
  select sum((total.value ->> 'documents')::integer)::integer, sum((total.value ->> 'open_change_cents')::bigint)::bigint
  from jsonb_each(p_totals) total;
$$;
revoke all on function app_private.accounting_export_sum(jsonb) from public, anon, authenticated;
grant execute on function app_private.accounting_export_sum(jsonb) to service_role;

-- One value for all that a batch would hold: the plan with the version of its mapping, and every line with its accounts
-- and its partner's name and address.
create function app_private.accounting_export_fingerprint(
  p_plan public.accounting_exports, p_lines app_private.accounting_export_line[]
)
returns text language sql stable security invoker set search_path = '' as $$
  select encode(extensions.digest(jsonb_build_array(p_plan, p_lines)::text, 'sha256'), 'hex');
$$;
revoke all on function app_private.accounting_export_fingerprint(public.accounting_exports, app_private.accounting_export_line[])
  from public, anon, authenticated;
grant execute on function app_private.accounting_export_fingerprint(public.accounting_exports, app_private.accounting_export_line[])
  to service_role;

-- The customers and suppliers of a batch, one per account number as its newest document names it. Moved here from
-- write_accounting_export.
create function app_private.accounting_export_line_partners(
  p_organization_id uuid, p_lines app_private.accounting_export_line[]
)
returns setof public.accounting_export_partners language sql stable security invoker set search_path = '' as $$
  select distinct on (card.account_number) card.*
  from unnest(p_lines) line
  cross join lateral jsonb_populate_record(null::public.accounting_export_partners, line.partner
    || jsonb_build_object('organization_id', p_organization_id)
    || case when line.partner ->> 'street' is null then '{"address_addition":null}'::jsonb else '{}' end) card
  where line.account_number is not null
  order by card.account_number, line.document_date desc, line.document_number desc;
$$;
revoke all on function app_private.accounting_export_line_partners(uuid, app_private.accounting_export_line[])
  from public, anon, authenticated;
grant execute on function app_private.accounting_export_line_partners(uuid, app_private.accounting_export_line[]) to service_role;

-- Why DATEV does not take a text: its length against the limit, and each character it does not know.
create function app_private.datev_text_fault(p_text text, p_max integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('value', p_text, 'length', coalesce(char_length(normalize(p_text, nfc)), 0), 'max_length', p_max,
    'characters', (select coalesce(jsonb_agg(distinct given.letter), '[]')
      from string_to_table(normalize(p_text, nfc), null) given (letter)
      where not app_private.fits_datev_text(given.letter, 1)));
$$;
revoke all on function app_private.datev_text_fault(text, integer) from public, anon, authenticated;
grant execute on function app_private.datev_text_fault(text, integer) to service_role;

-- Each part of an address that DATEV does not take, by the limits of accounting_export_entries. A document's address of
-- more than two lines has none of these faults, so it is named where nothing else is wrong.
create function app_private.datev_address_faults(p_partner jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(fault.detail order by fault.place), '[{"field":"address_lines"}]')
  from (
    select given.place, jsonb_build_object('field', given.field)
      || app_private.datev_text_fault(p_partner ->> given.field, given.most) as detail
    from (values (1, 'street', 36), (2, 'address_addition', 36), (4, 'city', 30)) given (place, field, most)
    where p_partner ->> 'street' is not null
      and app_private.fits_datev_text(p_partner ->> given.field, given.most) is not true
    union all
    select 3, jsonb_build_object('field', 'postal_code', 'value', p_partner -> 'postal_code')
    where p_partner ->> 'street' is not null and (p_partner ->> 'postal_code' ~ '^\d{0,10}$') is not true
    union all
    select 5, jsonb_build_object('field', 'country_code', 'value', p_partner -> 'country_code')
    where coalesce(p_partner ->> 'street', p_partner ->> 'country_code') is not null
      and (p_partner ->> 'country_code' = any (app_private.country_codes())) is not true
  ) fault;
$$;
revoke all on function app_private.datev_address_faults(jsonb) from public, anon, authenticated;
grant execute on function app_private.datev_address_faults(jsonb) to service_role;

-- The documents of a planned batch with their customer or supplier and bookings, and one finding per cause: its reason,
-- its details, and the partners and documents it concerns. Customers without a number are one cause, because one step
-- gives all of them a number; a document number is one cause per set of refused characters, because the number series
-- writes it. A document from before the period is only named in the finding of its month, which is closed first.
create function app_private.accounting_export_review(
  p_plan public.accounting_exports, p_lines app_private.accounting_export_line[]
)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with setting as materialized (
    select m.account_length, given.first_number, given.last_number
    from public.accounting_mapping_versions m
    cross join app_private.accounting_number_range(p_plan.organization_id) given
    where m.id = p_plan.mapping_id and m.organization_id = p_plan.organization_id
  ), named as materialized (
    select line.*, coalesce(line.document_date < p_plan.period_from, false) as is_earlier, holder.id as holder_id,
      jsonb_build_object('client_id', client.id, 'supplier_id', supplier.id,
        'name', coalesce(client.name, supplier.name, line.partner ->> 'name'), 'account_number', line.account_number) as card,
      jsonb_build_object('kind', line.kind, 'source_id', line.source_id, 'is_reversal', line.is_reversal,
        'invoice_id', line.invoice_id, 'document_number', line.document_number, 'document_date', line.document_date) as document
    from unnest(p_lines) with ordinality line
    cross join lateral (
      select coalesce((line.partner ->> 'holder_id')::uuid, line.client_id, line.supplier_id) as id
    ) holder
    left join public.clients client on client.id = holder.id and client.organization_id = p_plan.organization_id
    left join public.inventory_suppliers supplier
      on supplier.id = holder.id and supplier.organization_id = p_plan.organization_id
  ), documents as (
    select min(n.ordinality) as place, n.document || jsonb_build_object('invoice_kind', i.kind, 'partner', n.card,
      'sum_cents', sum(app_private.accounting_change_cents(n.kind, n.side, n.amount_cents)),
      'bookings', jsonb_agg(jsonb_build_object('purpose', n.purpose, 'tax_category', n.tax_category,
        'tax_rate_basis_points', n.tax_rate_basis_points, 'contra_account_number', n.contra_account_number,
        'tax_key', n.tax_key, 'side', n.side, 'amount_cents', n.amount_cents, 'problems', n.problems)
        order by n.ordinality)) as detail
    from named n left join public.invoices i on i.id = n.invoice_id and i.organization_id = p_plan.organization_id
    where not n.is_earlier
    group by n.document, n.card, i.kind
  -- One row per cause and document.
  ), causes as (
    select distinct on (problem.reason, cause.key, n.source_id, n.is_reversal) problem.reason, cause.key, given.detail,
      n.ordinality, n.document_date, n.document, n.card
    from named n cross join setting cross join lateral unnest(n.problems) problem (reason)
    cross join lateral (select case problem.reason
      when 'partner_account_not_allowed' then jsonb_build_object('required_length', setting.account_length + 1)
      when 'partner_account_outside_range' then case when n.kind like 'customer%'
        then jsonb_build_object('first_number', setting.first_number::text, 'last_number', setting.last_number::text)
        else jsonb_build_object('first_number', (setting.last_number + 1)::text,
          'last_number', (10 * setting.first_number::bigint - 1)::text) end
      when 'account_missing' then jsonb_build_object('purpose', n.purpose, 'tax_category', n.tax_category,
        'tax_rate_basis_points', n.tax_rate_basis_points)
      when 'account_not_allowed' then jsonb_build_object('purpose', n.purpose, 'tax_category', n.tax_category,
        'tax_rate_basis_points', n.tax_rate_basis_points, 'account_number', n.contra_account_number,
        'max_length', setting.account_length)
      when 'partner_name_not_allowed' then app_private.datev_text_fault(n.partner ->> 'name',
        case n.partner ->> 'holder_kind' when 'person' then 30 else 50 end)
      when 'partner_address_not_allowed' then jsonb_build_object('fields', app_private.datev_address_faults(n.partner))
      when 'document_number_not_allowed' then jsonb_build_object('max_length', 36,
        'is_too_long', char_length(n.document_number) > 36, 'characters', (
          select coalesce(jsonb_agg(distinct used.letter), '[]') from string_to_table(n.document_number, null) used (letter)
          where used.letter !~ '^[A-Za-z0-9_$&%*+/-]$'))
      when 'earlier_period' then jsonb_build_object('month', date_trunc('month', n.document_date)::date)
      else '{}' end as detail) given
    cross join lateral (select case
      when problem.reason = 'partner_account_missing' then split_part(n.kind, '_', 1)
      when problem.reason in ('partner_account_not_allowed', 'partner_account_outside_range', 'partner_name_not_allowed',
        'partner_address_not_allowed') then n.holder_id::text
      when problem.reason = 'account_used_twice' then n.account_number
      when problem.reason in ('account_missing', 'account_not_allowed', 'document_number_not_allowed', 'earlier_period')
        then given.detail::text
      -- Two entries of one invoice carry its number.
      else coalesce(n.holder_id::text || ' ' || n.document_number, n.source_id::text) end as key) cause
    where (not n.is_earlier or problem.reason = 'earlier_period')
      -- A document without any tax case lacks no account: its amounts do not add up.
      and (problem.reason <> 'account_missing' or n.purpose is not null)
    order by problem.reason, cause.key, n.source_id, n.is_reversal, n.ordinality
  ), findings as (
    select c.reason, min(c.ordinality) as place, jsonb_build_object('reason', c.reason,
      'partners', jsonb_agg(distinct c.card), 'documents', jsonb_agg(c.document order by c.ordinality))
      || (array_agg(c.detail order by c.document_date desc, c.ordinality desc))[1] as detail
    from causes c group by c.reason, c.key
  )
  select jsonb_build_object(
    'documents', (select coalesce(jsonb_agg(d.detail order by d.place), '[]') from documents d),
    -- The order in which the office clears them.
    'findings', (select coalesce(jsonb_agg(f.detail order by array_position(array['partner_account_missing',
        'partner_account_not_allowed', 'partner_account_outside_range', 'account_used_twice', 'account_missing',
        'account_not_allowed', 'partner_name_not_allowed', 'partner_address_not_allowed', 'document_number_missing',
        'document_number_not_allowed', 'date_missing', 'earlier_period'], f.reason), f.reason, f.place), '[]')
      from findings f));
$$;
revoke all on function app_private.accounting_export_review(public.accounting_exports, app_private.accounting_export_line[])
  from public, anon, authenticated;
grant execute on function app_private.accounting_export_review(public.accounting_exports, app_private.accounting_export_line[])
  to service_role;

-- What a planned replacement changes against the batch it replaces: per document each booking that differs, before and
-- after; the name and address of a customer or supplier; and the settings that the file carries. A side is null where
-- its batch has none. is_changed is false when the accountant would get the same file again.
create function app_private.accounting_export_changes(
  p_plan public.accounting_exports, p_lines app_private.accounting_export_line[]
)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with bookings as (
    select line.source_id, line.is_reversal, line.purpose, line.tax_category, line.tax_rate_basis_points,
      coalesce(min(line.document_number) filter (where line.is_new), min(line.document_number)) as document_number,
      min(line.document_date) as document_date,
      (jsonb_agg(booked) filter (where not line.is_new)) -> 0 as before,
      (jsonb_agg(booked) filter (where line.is_new)) -> 0 as after
    from (
      select false as is_new, item.*
      from app_private.accounting_export_item_lines(p_plan.organization_id, p_plan.replaces_export_id) item
      union all select true, given.* from unnest(p_lines) given
    ) line
    -- A payment takes the number of its supplier invoice, which a correction can change.
    cross join lateral jsonb_build_object('document_number', line.document_number, 'document_date', line.document_date,
      'account_number', line.account_number, 'contra_account_number', line.contra_account_number, 'tax_key', line.tax_key,
      'side', line.side, 'amount_cents', line.amount_cents) booked
    group by line.source_id, line.is_reversal, line.purpose, line.tax_category, line.tax_rate_basis_points
  ), documents as (
    select min(b.document_date) as document_date, min(b.document_number) as document_number,
      bool_or(b.before is distinct from b.after) as is_changed,
      jsonb_build_object('source_id', b.source_id, 'is_reversal', b.is_reversal, 'document_number', min(b.document_number),
        'bookings', jsonb_agg(jsonb_build_object('purpose', b.purpose, 'tax_category', b.tax_category,
          'tax_rate_basis_points', b.tax_rate_basis_points, 'before', b.before, 'after', b.after)
          order by b.purpose, b.tax_category, b.tax_rate_basis_points) filter (where b.before is distinct from b.after)) as detail
    from bookings b group by b.source_id, b.is_reversal
  -- A customer can stand on two numbers in one batch, so each side is the set of what the file says about it.
  ), partners as (
    select card.holder_id, jsonb_agg(distinct card.stated) filter (where not card.is_new) as before,
      jsonb_agg(distinct card.stated) filter (where card.is_new) as after
    from (
      select given.is_new, given.holder_id, to_jsonb(given)
        - array['is_new', 'id', 'organization_id', 'export_id', 'holder_id', 'account_number'] as stated
      from (
        select false as is_new, stood.* from public.accounting_export_partners stood
        where stood.export_id = p_plan.replaces_export_id and stood.organization_id = p_plan.organization_id
        union all select true, planned.*
        from app_private.accounting_export_line_partners(p_plan.organization_id, p_lines) planned
      ) given
    ) card
    group by card.holder_id
  ), settings as (
    select setting.key, min(setting.value::text) filter (where mapping.id = replaced.mapping_id)::jsonb as before,
      min(setting.value::text) filter (where mapping.id = p_plan.mapping_id)::jsonb as after
    from public.accounting_exports replaced
    join public.accounting_mapping_versions mapping
      on mapping.id in (replaced.mapping_id, p_plan.mapping_id) and mapping.organization_id = p_plan.organization_id
    cross join lateral jsonb_each(to_jsonb(mapping)) setting
    where replaced.id = p_plan.replaces_export_id and replaced.organization_id = p_plan.organization_id
      and setting.key in ('chart', 'adviser_number', 'client_number', 'account_length', 'fiscal_year_start_month',
        'reversal_style')
    group by setting.key
  ), found as (
    select (select coalesce(jsonb_agg(d.detail order by d.document_date, d.document_number), '[]')
        from documents d where d.is_changed) as documents,
      (select coalesce(jsonb_agg(jsonb_build_object('holder_id', p.holder_id, 'before', p.before, 'after', p.after)
          order by p.holder_id), '[]')
        from partners p where p.before is distinct from p.after) as partners,
      (select coalesce(jsonb_object_agg(s.key, jsonb_build_object('before', s.before, 'after', s.after)), '{}')
        from settings s where s.before is distinct from s.after) as settings
  )
  select to_jsonb(found) || jsonb_build_object('unchanged_count', (select count(*) from documents d where not d.is_changed),
    'is_changed', found.documents <> '[]' or found.partners <> '[]' or found.settings <> '{}')
  from found;
$$;
revoke all on function app_private.accounting_export_changes(public.accounting_exports, app_private.accounting_export_line[])
  from public, anon, authenticated;
grant execute on function app_private.accounting_export_changes(public.accounting_exports, app_private.accounting_export_line[])
  to service_role;

-- The answer of preview_accounting_export. The totals leave out documents from before the period, which the batch will
-- not hold.
create function app_private.accounting_export_preview(p_plan public.accounting_exports, p_tax_splits jsonb)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_lines constant app_private.accounting_export_line[] := array(
    select line from app_private.accounting_export_lines(p_plan, p_tax_splits) line);
  v_totals constant jsonb := app_private.accounting_export_totals(p_plan.covered_kinds, array(
    select line from unnest(v_lines) line where line.document_date is null or line.document_date >= p_plan.period_from));
begin
  return jsonb_build_object('period_from', p_plan.period_from, 'period_to', p_plan.period_to,
      'covered_kinds', p_plan.covered_kinds, 'replaces_export_id', p_plan.replaces_export_id, 'totals', v_totals,
      'fingerprint', app_private.accounting_export_fingerprint(p_plan, v_lines))
    || (select to_jsonb(given) from app_private.accounting_export_sum(v_totals) given)
    || app_private.accounting_export_review(p_plan, v_lines)
    || jsonb_build_object('changes', case when p_plan.replaces_export_id is not null
      then app_private.accounting_export_changes(p_plan, v_lines) end);
end $$;
revoke all on function app_private.accounting_export_preview(public.accounting_exports, jsonb) from public, anon, authenticated;
grant execute on function app_private.accounting_export_preview(public.accounting_exports, jsonb) to service_role;

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no accounting export, and only SQL tests called this function
drop function app_private.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb);

-- What a batch would hold: its totals as get_accounting_export answers them, the fingerprint that
-- close_accounting_export takes, its documents and the findings that stop it. Without a finding and with a document
-- it closes. For a replacement, changes says what differs from the batch it replaces; else it is null.
-- Refusals: not_authorized and those of plan_accounting_export.
create function app_private.preview_accounting_export(
  p_actor_id uuid, p_organization_id uuid, p_period_from date, p_period_to date,
  p_replaces_export_id uuid default null, p_tax_splits jsonb default '[]'
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return app_private.accounting_export_preview(app_private.plan_accounting_export(
    p_organization_id, p_period_from, p_period_to, p_replaces_export_id), p_tax_splits);
end $$;
revoke all on function app_private.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb) to service_role;

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no accounting export, and a close without the shown fingerprint must not stay
drop function app_private.close_accounting_export(uuid, uuid, uuid, date, date, uuid, jsonb);
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no accounting export, and only the close dropped above called this function
drop function app_private.write_accounting_export(uuid, uuid, uuid, date, date, uuid, jsonb);

-- As 20271222120021_keep_accounting_exports.sql, but for two places: the check that raises accounting_export_changed,
-- with its parameter p_shown_fingerprint, and the partners, which accounting_export_line_partners names.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no accounting export, so nothing calls the signature dropped above
create function app_private.write_accounting_export(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_period_from date, p_period_to date,
  p_shown_fingerprint text, p_replaces_export_id uuid, p_tax_splits jsonb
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
  if app_private.accounting_export_fingerprint(v_plan, v_lines) is distinct from p_shown_fingerprint then
    raise exception 'accounting_export_changed';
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
  select p_organization_id, v_id, card.account_number, card.holder_id, card.holder_kind, card.name, card.first_name,
    card.street, card.address_addition, card.postal_code, card.city, card.country_code, card.vat_id
  from app_private.accounting_export_line_partners(p_organization_id, v_lines) card;
  insert into public.accounting_export_events (organization_id, export_id, state, actor_id)
  select p_organization_id, reached.id, reached.state, p_actor_id
  from (values (v_id, 'draft'), (p_replaces_export_id, 'replaced')) reached (id, state) where reached.id is not null;
  return v_id;
exception when data_exception then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.write_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb)
  to service_role;

-- Closes a period into a batch, or replaces a rejected one, and answers its id. p_shown_fingerprint is
-- that of the preview that the page showed. preview_accounting_export names the causes behind
-- accounting_export_blocked. Refusals: not_authorized, attempt_changed, accounting_export_blocked,
-- accounting_export_changed, accounting_export_empty, accounting_export_too_large, invalid_input and those of
-- plan_accounting_export.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no accounting export, so nothing calls the signature dropped above
create function app_private.close_accounting_export(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_period_from date, p_period_to date,
  p_shown_fingerprint text, p_replaces_export_id uuid default null, p_tax_splits jsonb default '[]'
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'close_accounting_export',
    jsonb_build_array(p_period_from, p_period_to, p_shown_fingerprint, p_replaces_export_id, p_tax_splits));
  if not v_first then
    select e.id into strict v_id from public.accounting_exports e
    where e.organization_id = p_organization_id and e.attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_accounting_export(p_actor_id, p_organization_id, p_attempt_key, p_period_from, p_period_to,
    p_shown_fingerprint, p_replaces_export_id, p_tax_splits);
end $$;
revoke all on function app_private.close_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.close_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb)
  to service_role;

-- As 20271222120021_keep_accounting_exports.sql, but for two places: accounting_export_totals gives the totals, and each
-- entry of events has actor_name, null once the person is deleted. Refusals: not_authorized, accounting_export_not_found.
create or replace function public.get_accounting_export(p_actor_id uuid, p_organization_id uuid, p_export_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select to_jsonb(e) || jsonb_build_object(
    'state', app_private.accounting_export_state(p_organization_id, e.id),
    'mapping', (select to_jsonb(m) from public.accounting_mapping_versions m
      where m.id = e.mapping_id and m.organization_id = p_organization_id),
    'totals', app_private.accounting_export_totals(e.covered_kinds, array(
      select line from app_private.accounting_export_item_lines(p_organization_id, e.id) line)),
    'items', (select jsonb_agg(i order by i.position) from public.accounting_export_items i
      where i.export_id = e.id and i.organization_id = p_organization_id),
    'partners', (select jsonb_agg(p order by p.account_number) from public.accounting_export_partners p
      where p.export_id = e.id and p.organization_id = p_organization_id),
    'events', (select jsonb_agg(to_jsonb(event) || jsonb_build_object('actor_name',
        app_private.person_name(event.actor_id)) order by event.created_at)
      from public.accounting_export_events event
      where event.export_id = e.id and event.organization_id = p_organization_id)
  ) into v_detail
  from public.accounting_exports e where e.id = p_export_id and e.organization_id = p_organization_id;
  if not found then raise exception 'accounting_export_not_found'; end if;
  return v_detail;
end $$;

-- The answer of list_accounting_months. One run of accounting_export_lines from the first day to the last ended month
-- finds every document without a batch, so an open month is one that a close would fill, and a document of 0 € opens
-- none. Only the newest three open months get a preview of their own, which counts what is to be cleared. A document
-- without a date belongs to no month and has no row, but it stands in the preview of each month and stops it.
create function app_private.accounting_months(p_organization_id uuid, p_before date, p_limit integer)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_last_day constant date := least(
    date_trunc('month', clock_timestamp() at time zone 'Europe/Berlin')::date, p_before) - 1;
  v_since constant date := (
    select least(m.customer_invoices_from, m.customer_payments_from, m.supplier_invoices_from, m.supplier_payments_from)
    from public.accounting_mapping_versions m where m.organization_id = p_organization_id order by m.version desc limit 1);
  v_plan public.accounting_exports;
  v_open app_private.accounting_export_line[] := '{}';
begin
  if v_since <= v_last_day then
    v_plan := app_private.plan_accounting_export(p_organization_id, date_trunc('month', v_last_day)::date, v_last_day, null);
    v_plan.period_from := v_since;
    v_open := array(select line from app_private.accounting_export_lines(v_plan, '[]') line
      where line.document_date is not null);
  end if;
  return (
    with open_months as materialized (
      select grouped.month, grouped.place, given.document_count, given.sum_cents
      from (
        select dated.month, array_agg(dated.line) as lines, row_number() over (order by dated.month desc) as place
        from (select date_trunc('month', line.document_date)::date as month, line from unnest(v_open) line) dated
        group by dated.month
      ) grouped
      cross join lateral app_private.accounting_export_sum(
        app_private.accounting_export_totals(v_plan.covered_kinds, grouped.lines)) given
    ), known as materialized (
      select o.month from open_months o
      union select date_trunc('month', e.period_from)::date from public.accounting_exports e
      where e.organization_id = p_organization_id and (p_before is null or e.period_from < p_before)
    ), page as materialized (
      select k.month from known k order by k.month desc limit p_limit
    ), closed as materialized (
      select page.month, e.* from public.accounting_exports e
      join page on page.month = date_trunc('month', e.period_from)::date
      where e.organization_id = p_organization_id
    )
    select jsonb_build_object(
      'rows', (select coalesce(jsonb_agg(entry.detail order by entry.month desc, entry.number desc nulls first), '[]') from (
        select o.month, null::integer as number, jsonb_build_object('month', o.month, 'state', 'open',
          'document_count', o.document_count, 'sum_cents', o.sum_cents,
          'finding_count', case when p_before is null and o.place <= 3 then jsonb_array_length(
            app_private.accounting_export_preview(app_private.plan_accounting_export(p_organization_id, o.month,
              (o.month + interval '1 month - 1 day')::date, null), '[]') -> 'findings') end) as detail
        from open_months o join page on page.month = o.month
        union all
        select c.month, c.number, jsonb_build_object('month', c.month, 'state', reached.state, 'state_at', reached.created_at,
          'export_id', c.id, 'number', c.number, 'period_from', c.period_from, 'period_to', c.period_to,
          'replaces_export_id', c.replaces_export_id, 'replaces_number', replaced.number,
          'document_count', given.document_count, 'sum_cents', given.sum_cents)
        from closed c
        join public.accounting_export_events reached on reached.export_id = c.id and reached.organization_id = p_organization_id
          and reached.state = app_private.accounting_export_state(p_organization_id, c.id)
        left join public.accounting_exports replaced
          on replaced.id = c.replaces_export_id and replaced.organization_id = p_organization_id
        cross join lateral app_private.accounting_export_sum(app_private.accounting_export_totals(c.covered_kinds, array(
          select line from app_private.accounting_export_item_lines(p_organization_id, c.id) line))) given
      ) entry),
      'next_before', (select min(page.month) from page
        having min(page.month) > (select min(k.month) from known k))));
end $$;
revoke all on function app_private.accounting_months(uuid, date, integer) from public, anon, authenticated;
grant execute on function app_private.accounting_months(uuid, date, integer) to service_role;

-- The months of the handover to the accountant, the newest first: rows of state open for an ended month with a document
-- in no batch, and one row per batch, a replaced one too, with its state and since when. document_count and sum_cents
-- are those of the batch, or of the preview without documents that have no date. finding_count is how many causes stop
-- an open month, null where it is not counted. A page holds p_limit months whole; p_before is the next_before of the
-- page before it, which is null at the end. Refusals: not_authorized, invalid_input.
create function app_private.list_accounting_months(
  p_actor_id uuid, p_organization_id uuid, p_before date default null, p_limit integer default 24
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_before <> date_trunc('month', p_before)::date or coalesce(p_limit, 0) not between 1 and 60 then
    raise exception 'invalid_input';
  end if;
  return app_private.accounting_months(p_organization_id, p_before, p_limit);
end $$;
revoke all on function app_private.list_accounting_months(uuid, uuid, date, integer) from public, anon, authenticated;
grant execute on function app_private.list_accounting_months(uuid, uuid, date, integer) to service_role;
