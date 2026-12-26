-- The accounting export finds each row by its own key, whatever the statistics say (werk-flow/werkflow-planning#1376).
--
-- A lookup that asked for a key and for the organization fits two indexes: the key's, and one of the organization
-- alone. While the statistics do not know the organization yet, because its rows came after the last analyze, the
-- planner expects one row from either and may take the second. Then each document read all rows of its organization.
-- Each lookup below that runs once per document, line or batch asks for the key inside a subquery, whose offset 0 keeps
-- the organization out of the choice of the index, and checks the organization on the row it found. Nothing else
-- changes: same signatures, results, rights and organization checks.
-- Safe for the previous release: every function keeps its signature and its answer.

-- The work of an issued invoice per tax case, as 20271222120021 explains it.
create or replace function app_private.invoice_tax_cases(p_organization_id uuid, p_invoice_id uuid)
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
    from (select own.* from public.invoices own where own.id = p_invoice_id offset 0) i
    join public.invoice_lines l on l.invoice_id = i.id
    where i.organization_id = p_organization_id
    group by i.id, i.cancels_invoice_id, l.tax_category, l.tax_rate_basis_points
  ) work;
$$;

-- The state a batch has reached; runs for each document that stands in another batch.
create or replace function app_private.accounting_export_state(p_organization_id uuid, p_export_id uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select e.state from (
    select own.* from public.accounting_export_events own where own.export_id = p_export_id offset 0
  ) e where e.organization_id = p_organization_id
  order by array_position(array['replaced', 'rejected', 'accepted', 'handed_over', 'draft'], e.state) limit 1;
$$;

-- The items of a closed batch as lines; runs once per batch of a page of months.
create or replace function app_private.accounting_export_item_lines(p_organization_id uuid, p_export_id uuid)
returns setof app_private.accounting_export_line language sql stable security invoker set search_path = '' as $$
  select line.* from (select own.* from public.accounting_export_items own where own.export_id = p_export_id offset 0) i
  cross join lateral jsonb_populate_record(null::app_private.accounting_export_line, to_jsonb(i)) line
  where i.organization_id = p_organization_id order by i.position;
$$;

-- The rule of the lines, explained at accounting_export_lines in 20271222120021.
create or replace function app_private.accounting_export_entries(p_plan public.accounting_exports, p_tax_splits jsonb)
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
    join lateral (select own.* from public.supplier_invoices own where own.id = e.supplier_invoice_id offset 0) i
      on i.organization_id = e.organization_id
    cross join lateral (
      select max(r.version) as version from public.supplier_invoice_revisions r where r.supplier_invoice_id = i.id
    ) newest
    cross join lateral (
      select r.* from public.supplier_invoice_revisions r
      where r.supplier_invoice_id = i.id and r.version <= e.version
      order by r.version desc limit 1
    ) stated
    left join lateral (
      select own.* from public.accounting_export_facts own where own.source_id = e.id and not own.is_reversal offset 0
    ) booked on booked.organization_id = e.organization_id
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
    left join lateral (
      select own.* from public.accounting_export_facts own
      where own.source_id = f.source_id and own.is_reversal = f.is_reversal offset 0
    ) held on held.organization_id = p_plan.organization_id
    left join lateral (
      select own.* from public.accounting_export_facts own where own.source_id = f.corrects and not own.is_reversal offset 0
    ) corrected on corrected.organization_id = p_plan.organization_id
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
    left join lateral (select own.* from public.invoices own where own.id = about.id offset 0) i
      on i.organization_id = p_plan.organization_id
    left join lateral (select own.* from public.supplier_invoices own where own.id = about.id offset 0) bill
      on bill.organization_id = p_plan.organization_id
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
    left join lateral (select own.* from public.invoices own where own.id = c.about_invoice offset 0) i
      on i.organization_id = p_plan.organization_id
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
  left join lateral (
    select own.* from public.accounting_mapping_accounts own where own.mapping_id = mapping.id and own.purpose = p.purpose
      and own.tax_category is not distinct from p.tax_category
      and own.tax_rate_basis_points is not distinct from p.tax_rate_basis_points offset 0
  ) account on account.organization_id = p_plan.organization_id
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
    left join lateral (select named.* from public.inventory_suppliers named where named.id = own.supplier_id offset 0) supplier
      on supplier.organization_id = p_plan.organization_id
  ) card on true
  -- A tax case of 0 books nothing, and neither does a document of 0 without one. A sum that is wrong always shows.
  where (p.cents is distinct from 0 or p.booked is distinct from p.expected)
    and (p.purpose is not null or p.change is distinct from 0)
  order by p.kind, p.document_date, stated.number, p.is_reversal, p.source_id, p.purpose, p.tax_category,
    p.tax_rate_basis_points;
end $$;

-- What a batch would hold and what stops it, explained in 20271222120056.
create or replace function app_private.accounting_export_review(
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
    left join lateral (select own.* from public.clients own where own.id = holder.id offset 0) client
      on client.organization_id = p_plan.organization_id
    left join lateral (select own.* from public.inventory_suppliers own where own.id = holder.id offset 0) supplier
      on supplier.organization_id = p_plan.organization_id
  ), documents as (
    select min(n.ordinality) as place, n.document || jsonb_build_object('invoice_kind', i.kind, 'partner', n.card,
      'sum_cents', sum(app_private.accounting_change_cents(n.kind, n.side, n.amount_cents)),
      'bookings', jsonb_agg(jsonb_build_object('purpose', n.purpose, 'tax_category', n.tax_category,
        'tax_rate_basis_points', n.tax_rate_basis_points, 'contra_account_number', n.contra_account_number,
        'tax_key', n.tax_key, 'side', n.side, 'amount_cents', n.amount_cents, 'problems', n.problems)
        order by n.ordinality)) as detail
    from named n
    left join lateral (select own.* from public.invoices own where own.id = n.invoice_id offset 0) i
      on i.organization_id = p_plan.organization_id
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
