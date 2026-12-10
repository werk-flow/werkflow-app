-- The office fetches article data and net prices from a wholesaler's Open
-- Masterdata (OMD) service (werk-flow/werkflow-planning#770). Every answer
-- becomes a draft wholesaler batch, and the existing preview and confirm
-- write the catalog row and the dated price, as a DATANORM delivery does.
--
-- 1. inventory_supplier_catalog_imports.source says where a batch's lines
--    came from: 'datanorm' (a delivery's files, the default for every batch
--    so far) or 'omd' (the server's OMD fetch).
-- 2. inventory_item_prices accepts the source 'omd'. The widened check is
--    added NOT VALID: every existing row passes the narrower old one.
-- 3. public.open_supplier_catalog_batch opens a batch of a named source, as
--    public.open_supplier_catalog_import does, and stages the lines it is
--    given in the same call; that one now opens a 'datanorm' batch through
--    it, so the previous release's call stays. A delivery abandons only the
--    caller's open delivery; an OMD fetch only the caller's OMD drafts opened
--    more than 12 hours ago.
-- 4. public.confirm_supplier_catalog_import, as in
--    20261217090000_carry_imported_prices_to_own_articles.sql, records the own
--    articles' prices with the batch's source instead of always 'datanorm',
--    and an OMD batch dates every catalog row it answered, changed or not.
-- 5. public.adopt_supplier_catalog_article, as there, records the adopted
--    article's first prices with the source of the batch that last wrote its
--    catalog row.
--
-- Division of work, as before: the actions establish identity, the
-- organization and the manager role and pass the server-resolved
-- organization and actor; the public functions are SECURITY DEFINER with
-- search_path '', executable by service_role only, and re-check the manager
-- membership inside (app_private.lock_inventory_manager).

alter table public.inventory_supplier_catalog_imports
  add column source text not null default 'datanorm';
comment on column public.inventory_supplier_catalog_imports.source is
  'Where the batch''s lines came from: datanorm (a delivery''s files) or omd (Open Masterdata).';

-- @destructive: after release cce2b5d1aa23: no earlier build writes the column this checks, and its default passes it
alter table public.inventory_supplier_catalog_imports
  add constraint inventory_supplier_catalog_imports_source_check
  check (source in ('datanorm', 'omd')) not valid;

-- @destructive: after release cce2b5d1aa23: the deployed build writes only sources the new rule keeps
alter table public.inventory_item_prices drop constraint inventory_item_prices_source_check;

-- @destructive: after release cce2b5d1aa23: the deployed build writes only sources the new rule keeps, and every row passes the old one
alter table public.inventory_item_prices
  add constraint inventory_item_prices_source_check
  check (source in ('manual', 'csv_import', 'datanorm', 'carried_over', 'omd')) not valid;

-- 3. Opens a batch of p_source for one supplier of the organization, as in
-- 20261214090001_keep_a_supplier_catalog_beside_the_own_articles.sql, and
-- stages p_lines in it when given: one OMD answer opens and stages in one call.
-- Refusals: not_authorized, supplier_not_found, invalid_input.
create function public.open_supplier_catalog_batch(
  p_organization_id uuid,
  p_actor_id uuid,
  p_supplier_id uuid,
  p_file_names text[],
  p_content_hash text,
  p_header jsonb,
  p_rebate_groups jsonb,
  p_skipped jsonb,
  p_source text,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_import_id uuid;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  perform 1 from public.inventory_suppliers supplier
  where supplier.id = p_supplier_id and supplier.organization_id = p_organization_id
  for key share;
  if not found then
    raise exception 'supplier_not_found';
  end if;
  if p_header is not null and jsonb_typeof(p_header) <> 'object' then
    raise exception 'invalid_input';
  end if;

  -- Two opens by one person run one after the other. A delivery abandons the
  -- person's open delivery instead of keeping a second one. An OMD draft
  -- belongs to the article or refresh that fetched it, whose dialog abandons
  -- it when it fetches again, discards or closes; an OMD open sweeps only the
  -- person's drafts opened more than 12 hours ago, left by a closed tab, so a
  -- refresh that runs past midnight stays. A whole refresh and its review take
  -- far less; a swept draft's next step fails visibly and starts again. So an
  -- article fetch, a bulk refresh in another tab and a delivery preview each
  -- stay open beside the others.
  perform pg_advisory_xact_lock(
    hashtextextended('supplier_catalog_import:' || p_organization_id::text || ':' || p_actor_id::text, 0)
  );

  -- The update locks each open batch first: a batch a concurrent confirm
  -- finished meanwhile is skipped and keeps the lines its report names.
  with abandoned as (
    update public.inventory_supplier_catalog_imports batch set status = 'abandoned'
    where batch.organization_id = p_organization_id and batch.created_by = p_actor_id
      and batch.status in ('staging', 'previewed') and batch.source = p_source
      and (p_source <> 'omd' or batch.created_at < clock_timestamp() - interval '12 hours')
    returning batch.id
  )
  delete from public.inventory_supplier_catalog_import_lines line
  using abandoned
  where line.import_id = abandoned.id;

  begin
    insert into public.inventory_supplier_catalog_imports (
      organization_id, supplier_id, file_names, content_hash, format_version, supplier_text,
      delivery_date, currency, rebate_groups, skipped, source, created_by
    ) values (
      p_organization_id, p_supplier_id, p_file_names, p_content_hash,
      p_header->>'format_version', p_header->>'supplier_text', (p_header->>'date')::date,
      p_header->>'currency', coalesce(p_rebate_groups, '[]'::jsonb), coalesce(p_skipped, '[]'::jsonb),
      p_source, p_actor_id
    )
    returning id into v_import_id;
  exception when check_violation or not_null_violation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'invalid_input';
  end;
  if p_lines is not null then
    perform public.stage_supplier_catalog_import_lines(p_organization_id, p_actor_id, v_import_id, p_lines);
  end if;
  return v_import_id;
end;
$$;


-- The previous release's open: a delivery's files.
create or replace function public.open_supplier_catalog_import(
  p_organization_id uuid,
  p_actor_id uuid,
  p_supplier_id uuid,
  p_file_names text[],
  p_content_hash text,
  p_header jsonb,
  p_rebate_groups jsonb,
  p_skipped jsonb
)
returns uuid
language sql
security invoker
set search_path to ''
as $$
  select public.open_supplier_catalog_batch(
    p_organization_id, p_actor_id, p_supplier_id, p_file_names, p_content_hash, p_header, p_rebate_groups,
    p_skipped, 'datanorm', null
  );
$$;

-- 4. Writes a previewed batch, as in 20261217090000, with the batch's source.
-- An OMD batch's lines already carry unit codes and no rebate groups, so its
-- confirm maps each unit to itself and saves no rebate, whatever it is sent.
-- Refusals: not_authorized, import_not_found, invalid_input, prices_changed.
create or replace function public.confirm_supplier_catalog_import(
  p_organization_id uuid,
  p_actor_id uuid,
  p_import_id uuid,
  p_unit_mapping jsonb,
  p_rebates jsonb,
  p_price_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_import public.inventory_supplier_catalog_imports;
  v_result jsonb;
  v_other record;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_changes jsonb := '[]'::jsonb;
  v_change jsonb;
  v_written integer := 0;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  select batch.* into v_import from public.inventory_supplier_catalog_imports batch
  where batch.id = p_import_id and batch.organization_id = p_organization_id
    and batch.created_by = p_actor_id
  for update;
  if v_import.id is not null and v_import.status = 'confirmed' then
    return v_import.result || jsonb_build_object('already_confirmed', true);
  end if;
  if v_import.id is null or v_import.status <> 'previewed' then
    raise exception 'import_not_found';
  end if;
  if jsonb_typeof(p_unit_mapping) is distinct from 'object' or exists (
    select 1 from jsonb_each(p_unit_mapping) mapped
    where jsonb_typeof(mapped.value) <> 'null'
      and (jsonb_typeof(mapped.value) <> 'string' or not (mapped.value #>> '{}') ~ '^[a-z_]{1,40}$')
  ) then
    raise exception 'invalid_input';
  end if;
  if p_rebates is not null and not app_private.is_supplier_rebate_mapping(p_rebates) then
    raise exception 'invalid_input';
  end if;
  if v_import.source = 'omd' then
    select coalesce(jsonb_object_agg(line.unit_text, line.unit_text), '{}'::jsonb) into p_unit_mapping
    from (
      select distinct staged.unit_text from public.inventory_supplier_catalog_import_lines staged
      where staged.import_id = p_import_id and staged.kind = 'article' and staged.unit_text is not null
    ) line;
    p_rebates := case when p_rebates is null then null else '{}'::jsonb end;
  end if;
  -- One import of a supplier's catalog at a time; an article's FK check still passes.
  perform 1 from public.inventory_suppliers supplier
  where supplier.id = v_import.supplier_id and supplier.organization_id = p_organization_id
  for no key update;

  if p_rebates is not null then
    -- The matched articles keep their unit until their prices are written.
    perform 1 from public.inventory_item_suppliers ref
    join public.inventory_items item on item.id = ref.item_id and item.organization_id = ref.organization_id
    where ref.organization_id = p_organization_id and ref.supplier_id = v_import.supplier_id
      and ref.is_preferred and ref.supplier_article_number is not null
    order by item.id
    for no key update of item;

    -- Read before the catalog and the staged lines change, and only as the
    -- price preview the office sees showed it: a reference or a price another
    -- session changed since then makes the office look again.
    v_changes := app_private.supplier_catalog_import_price_changes(p_organization_id, p_import_id, p_rebates);
    if p_price_fingerprint is distinct from md5(v_changes::text) then
      raise exception 'prices_changed';
    end if;
  end if;

  select * into v_other from app_private.supplier_catalog_import_other_effects(p_organization_id, p_import_id);

  select jsonb_build_object(
    'new', count(*) filter (where effect.unit is not null and effect.is_new),
    -- A mapping to another unit than the stored one changes the article too.
    'changed', count(*) filter (
      where effect.unit is not null and not effect.is_new
        and (effect.is_changed or effect.catalog_unit is distinct from effect.unit)
    ),
    'unchanged', count(*) filter (
      where effect.unit is not null and not effect.is_new and not effect.is_changed
        and effect.catalog_unit = effect.unit
    ),
    'price_changed', count(*) filter (where effect.unit is not null and effect.price_changed),
    'unit_rejected', count(*) filter (where effect.unit is null),
    'price_updates', v_other.price_updates,
    'price_unmatched', v_other.price_unmatched,
    'removed', v_other.removed,
    'rejected', (
      select count(*) from public.inventory_supplier_catalog_import_lines line
      where line.import_id = p_import_id and line.kind = 'rejection'
    )
  ) into v_result
  from (
    select effect.*, p_unit_mapping ->> effect.unit_text as unit
    from app_private.supplier_catalog_import_effects(p_organization_id, p_import_id) effect
  ) effect;

  insert into public.inventory_supplier_catalog_articles as catalog (
    organization_id, supplier_id, article_number, name, name_addition, unit, unit_text, price_quantity,
    price_kind, price_cents, rebate_group, main_product_group, product_group, ean, matchcode,
    delivery_date, import_id
  )
  select p_organization_id, v_import.supplier_id, line.article_number, line.name, line.name_addition,
    p_unit_mapping ->> line.unit_text, line.unit_text, line.price_quantity, line.price_kind, line.price_cents,
    line.rebate_group, line.main_product_group, line.product_group, line.ean, line.matchcode,
    coalesce(v_import.delivery_date, v_today), v_import.id
  from (
    select distinct on (latest.article_number) latest.*
    from public.inventory_supplier_catalog_import_lines latest
    where latest.import_id = p_import_id and latest.kind = 'article'
    order by latest.article_number, latest.ordinal desc
  ) line
  where p_unit_mapping ->> line.unit_text is not null
  on conflict (organization_id, supplier_id, article_number) do update set
    name = excluded.name,
    name_addition = excluded.name_addition,
    unit = excluded.unit,
    unit_text = excluded.unit_text,
    price_quantity = excluded.price_quantity,
    price_kind = excluded.price_kind,
    price_cents = excluded.price_cents,
    rebate_group = excluded.rebate_group,
    main_product_group = excluded.main_product_group,
    product_group = excluded.product_group,
    ean = excluded.ean,
    matchcode = excluded.matchcode,
    delivery_date = excluded.delivery_date,
    import_id = excluded.import_id,
    updated_at = now()
  -- An OMD answer is today's price even when it matches the row, so the row
  -- records its date and batch, and an adopted article's price names OMD.
  where v_import.source = 'omd' or (
    catalog.name, catalog.name_addition, catalog.unit, catalog.unit_text, catalog.price_quantity,
    catalog.price_kind, catalog.price_cents, catalog.rebate_group, catalog.main_product_group,
    catalog.product_group, catalog.ean, catalog.matchcode
  ) is distinct from (
    excluded.name, excluded.name_addition, excluded.unit, excluded.unit_text, excluded.price_quantity,
    excluded.price_kind, excluded.price_cents, excluded.rebate_group, excluded.main_product_group,
    excluded.product_group, excluded.ean, excluded.matchcode
  );

  update public.inventory_supplier_catalog_articles catalog set
    price_kind = prices.price_kind,
    price_cents = prices.price_cents,
    delivery_date = coalesce(v_import.delivery_date, v_today),
    import_id = v_import.id,
    updated_at = now()
  from (
    select distinct on (line.article_number) line.article_number, line.price_kind, line.price_cents
    from public.inventory_supplier_catalog_import_lines line
    where line.import_id = p_import_id and line.kind = 'price'
      and not exists (
        select 1 from public.inventory_supplier_catalog_import_lines delivered
        where delivered.import_id = p_import_id and delivered.kind = 'article'
          and delivered.article_number = line.article_number
      )
    order by line.article_number, line.ordinal desc
  ) prices
  where catalog.organization_id = p_organization_id and catalog.supplier_id = v_import.supplier_id
    and catalog.article_number = prices.article_number
    and (catalog.price_kind, catalog.price_cents) is distinct from (prices.price_kind, prices.price_cents);

  delete from public.inventory_supplier_catalog_articles catalog
  using public.inventory_supplier_catalog_import_lines line
  where line.import_id = p_import_id and line.kind = 'deletion'
    and catalog.organization_id = p_organization_id and catalog.supplier_id = v_import.supplier_id
    and catalog.article_number = line.article_number
    and not exists (
        select 1 from public.inventory_supplier_catalog_import_lines delivered
        where delivered.import_id = p_import_id and delivered.kind = 'article'
          and delivered.article_number = line.article_number
      );

  insert into public.inventory_supplier_rebate_groups as rebate (
    organization_id, supplier_id, rebate_group, text, discount, import_id
  )
  select distinct on (btrim(entry.value->>'rebate_group'))
    p_organization_id, v_import.supplier_id, btrim(entry.value->>'rebate_group'),
    coalesce(entry.value->>'text', ''), entry.value->'discount', v_import.id
  from jsonb_array_elements(v_import.rebate_groups) with ordinality entry
  where jsonb_typeof(entry.value->'discount') = 'object'
    and length(btrim(coalesce(entry.value->>'rebate_group', ''))) between 1 and 200
  order by btrim(entry.value->>'rebate_group'), entry.ordinality desc
  on conflict (organization_id, supplier_id, rebate_group) do update set
    text = excluded.text,
    discount = excluded.discount,
    import_id = excluded.import_id,
    updated_at = now()
  where (rebate.text, rebate.discount) is distinct from (excluded.text, excluded.discount);

  if p_rebates is not null then
    -- A group without a rebate drops the saved one; a changed one replaces it.
    delete from public.inventory_supplier_rebates office
    using jsonb_each(p_rebates) entry
    where office.organization_id = p_organization_id and office.supplier_id = v_import.supplier_id
      and office.rebate_group = entry.key and jsonb_typeof(entry.value) = 'null';
    insert into public.inventory_supplier_rebates as office (
      organization_id, supplier_id, rebate_group, rebate_basis_points, updated_by
    )
    select p_organization_id, v_import.supplier_id, entry.key, entry.value::text::integer, p_actor_id
    from jsonb_each(p_rebates) entry
    where jsonb_typeof(entry.value) = 'number'
    on conflict (organization_id, supplier_id, rebate_group) do update set
      rebate_basis_points = excluded.rebate_basis_points,
      updated_by = excluded.updated_by,
      updated_at = now()
    where office.rebate_basis_points <> excluded.rebate_basis_points;

    -- An article line's unit is the office's mapping of its text; a price
    -- line's is the catalog's. A price applies only in the article's unit.
    for v_change in
      select change.value from jsonb_array_elements(v_changes) change
      where change.value->>'item_unit'
        = coalesce(p_unit_mapping ->> (change.value->>'unit_text'), change.value->>'catalog_unit')
    loop
      if app_private.record_imported_inventory_item_price(
        p_organization_id, p_actor_id, (v_change->>'item_id')::uuid, v_change->>'kind',
        (v_change->>'new_amount_cents')::integer, (v_change->>'new_price_quantity')::integer,
        (v_change->>'valid_from')::date, v_import.source
      ) is not null then
        v_written := v_written + 1;
      end if;
    end loop;
  end if;
  v_result := v_result || jsonb_build_object('own_prices_changed', v_written);

  -- The batch keeps only the lines its report names: of an article, only its
  -- latest line, and only when its unit stays unmapped.
  delete from public.inventory_supplier_catalog_import_lines line
  where line.import_id = p_import_id and (
    line.kind = 'deletion'
    or (line.kind = 'article' and (
      p_unit_mapping ->> line.unit_text is not null
      or exists (
        select 1 from public.inventory_supplier_catalog_import_lines later
        where later.import_id = p_import_id and later.kind = 'article'
          and later.article_number = line.article_number and later.ordinal > line.ordinal
      )
    ))
    or (line.kind = 'price' and (
      exists (
        select 1 from public.inventory_supplier_catalog_import_lines delivered
        where delivered.import_id = p_import_id and delivered.kind = 'article'
          and delivered.article_number = line.article_number
      )
      or exists (
        select 1 from public.inventory_supplier_catalog_articles catalog
        where catalog.organization_id = p_organization_id and catalog.supplier_id = v_import.supplier_id
          and catalog.article_number = line.article_number
      )
    ))
  );

  update public.inventory_supplier_catalog_imports set
    status = 'confirmed',
    unit_mapping = p_unit_mapping,
    rebates = p_rebates,
    result = v_result,
    confirmed_by = p_actor_id,
    confirmed_at = now()
  where id = v_import.id;

  return v_result || jsonb_build_object('already_confirmed', false);
end;
$$;

-- 5. Turns a catalog row into an own article once, as in 20261217090000,
-- with the source of the batch that last wrote the row.
-- Refusals: not_authorized, catalog_article_not_found, item_archived.
create or replace function public.adopt_supplier_catalog_article(
  p_organization_id uuid,
  p_actor_id uuid,
  p_catalog_article_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_catalog public.inventory_supplier_catalog_articles;
  v_item public.inventory_items;
  v_name text;
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_rebate integer;
  v_source text;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  -- Two adopts of the same row wait for each other, so the second finds the first's article.
  select catalog.* into v_catalog from public.inventory_supplier_catalog_articles catalog
  where catalog.id = p_catalog_article_id and catalog.organization_id = p_organization_id
  for update;
  if v_catalog.id is null then
    raise exception 'catalog_article_not_found';
  end if;

  select item.* into v_item from public.inventory_item_suppliers ref
  join public.inventory_items item on item.id = ref.item_id
  where ref.organization_id = p_organization_id and ref.supplier_id = v_catalog.supplier_id
    and ref.supplier_article_number = v_catalog.article_number;
  if v_item.id is null then
    -- An article number carried before references existed, without a reference.
    select item.* into v_item from public.inventory_items item
    where item.organization_id = p_organization_id and item.supplier_id = v_catalog.supplier_id
      and item.supplier_article_number = v_catalog.article_number;
  end if;
  if v_item.id is not null then
    if not v_item.is_active then
      raise exception 'item_archived';
    end if;
    return jsonb_build_object('item_id', v_item.id, 'created', false);
  end if;

  -- The price keeps the source of the batch that last wrote the catalog row.
  select batch.source into v_source from public.inventory_supplier_catalog_imports batch
  where batch.id = v_catalog.import_id and batch.organization_id = p_organization_id;

  v_name := left(btrim(v_catalog.name || ' ' || v_catalog.name_addition), 500);
  insert into public.inventory_items (organization_id, item_type, name, unit, created_by)
  values (p_organization_id, 'material', v_name, v_catalog.unit, p_actor_id)
  returning * into v_item;
  perform app_private.write_inventory_item_supplier(
    p_organization_id, v_item.id, null, v_catalog.supplier_id, v_catalog.article_number, null, 1, 1, true
  );
  -- An EAN another article carries, also one a concurrent adopt just took, stays with that article.
  if v_catalog.ean is not null then
    insert into public.inventory_item_barcodes (organization_id, item_id, barcode_value, barcode_type, is_primary)
    values (p_organization_id, v_item.id, v_catalog.ean, 'unknown', true)
    on conflict (organization_id, barcode_value) do nothing;
  end if;
  if v_catalog.price_cents is not null then
    perform app_private.record_inventory_item_price(
      p_organization_id, p_actor_id, v_item.id,
      case v_catalog.price_kind when 'net' then 'purchase' else 'sale' end,
      v_catalog.price_cents, v_catalog.price_quantity, v_today, coalesce(v_source, 'datanorm')
    );
  end if;
  if v_catalog.price_kind = 'list' then
    select office.rebate_basis_points into v_rebate from public.inventory_supplier_rebates office
    where office.organization_id = p_organization_id and office.supplier_id = v_catalog.supplier_id
      and office.rebate_group = v_catalog.rebate_group;
    if v_rebate is not null then
      perform app_private.record_inventory_item_price(
        p_organization_id, p_actor_id, v_item.id, 'purchase',
        app_private.supplier_net_cost_cents(v_catalog.price_cents, v_rebate), v_catalog.price_quantity,
        v_today, coalesce(v_source, 'datanorm')
      );
    end if;
  end if;
  return jsonb_build_object('item_id', v_item.id, 'created', true);
end;
$$;

revoke all on function public.open_supplier_catalog_batch(uuid, uuid, uuid, text[], text, jsonb, jsonb, jsonb, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.open_supplier_catalog_batch(uuid, uuid, uuid, text[], text, jsonb, jsonb, jsonb, text, jsonb)
  to service_role;
