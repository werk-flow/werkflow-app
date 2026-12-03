-- Leistungspakete fill an offer's Titel in one step
-- (werk-flow/werkflow-planning#387, E2a K11).
--
-- 1. offer_packages: a Leistungspaket, a named, ordered set of lines kept by
--    Admin and Büro under „Angebote“ → „Leistungspakete“. Archived, never
--    deleted: offer Positionen name its versions.
-- 2. offer_package_versions and offer_package_lines: every save of a Paket is
--    a new numbered version with all of its lines: an article or a Leistung
--    with a quantity, or a free line with its own text, unit, net price and
--    VAT rate. A version and its lines never change, so a Paket changed later
--    never changes an offer that used it.
-- 3. offer_positions.package_version_id: the Paket version a Position was
--    inserted from. The Position keeps its own values; the reference only
--    says where they came from.
-- 4. save_offer_package: a new version with its lines in one call, at the
--    version the form was filled from, with a retry key.
-- 5. list_offer_package_page, search_offer_package_options and
--    get_offer_package: the list, the editor's picker and the current
--    version an insert prices.
-- 6. save_offer_content as in 20270701140000_add_discount_and_surcharge_positions_to_an_offer.sql,
--    with each priced Position's Paket version, which must be one of the
--    organization.
-- 7. get_offer_with_costs as in 20270601100000_price_new_offer_positions_by_customer_conditions.sql,
--    with each priced Position's Paket beside its cost and price source.
--    get_offer, which a document reads, stays.
--
-- A free line's price is an office fact. All three tables are server-only: no
-- client role holds a grant, so a field worker reads no row.
-- lib/price-catalog/ prices each inserted line by the offer customer's
-- conditions and lib/offers/ computes every amount; no SQL here computes one.
--
-- Expand-only: three new tables, one nullable column with a NOT VALID foreign
-- key and check, and two functions keep their signatures and their answers
-- for every caller older code makes; an older build's save of an offer that
-- holds a Paket Position is refused instead of dropping its reference.
--
-- Prevention: Tier 1 (the history guard, the organization-scoped foreign keys,
-- the checks, RLS and the grants), Tier 2 supabase/tests/offer_packages.sql.

-- 1. The Pakete.
create table public.offer_packages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The newest version's name and number.
  name text not null,
  version integer not null,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offer_packages_id_organization_key unique (id, organization_id),
  constraint offer_packages_name_check check (length(btrim(name)) between 1 and 200),
  constraint offer_packages_version_check check (version >= 1)
);

create index offer_packages_organization_name_idx on public.offer_packages (organization_id, lower(name), id);
create index offer_packages_created_by_idx on public.offer_packages (created_by);
create index offer_packages_updated_by_idx on public.offer_packages (updated_by);

create trigger offer_packages_set_updated_at
before update on public.offer_packages
for each row execute function public.set_updated_at();

-- 2. The versions and their lines.
create table public.offer_package_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  offer_package_id uuid not null,
  -- 1, 2, 3 … per Paket, in saving order.
  version integer not null,
  name text not null,
  -- The version's lines are positions 1 to line_count, all written with the version.
  line_count integer not null,
  attempt_key uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint offer_package_versions_package_fk foreign key (offer_package_id, organization_id)
    references public.offer_packages (id, organization_id) on delete cascade,
  constraint offer_package_versions_id_organization_key unique (id, organization_id),
  constraint offer_package_versions_version_key unique (offer_package_id, version),
  constraint offer_package_versions_attempt_key unique (organization_id, attempt_key),
  constraint offer_package_versions_version_check check (version >= 1),
  constraint offer_package_versions_name_check check (length(btrim(name)) between 1 and 200),
  constraint offer_package_versions_line_count_check check (line_count between 1 and 50)
);

create index offer_package_versions_package_idx on public.offer_package_versions (offer_package_id, organization_id);
create index offer_package_versions_created_by_idx on public.offer_package_versions (created_by);

create table public.offer_package_lines (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  version_id uuid not null,
  -- 1, 2, 3 … in the Paket's order.
  position integer not null,
  kind text not null,
  -- An article or a Leistung is archived, never deleted.
  item_id uuid,
  leistung_id uuid,
  quantity numeric(12, 3) not null,
  -- A free line's own values; a catalog line takes its entry's at insert.
  name text,
  description text,
  -- A unit code of lib/inventory/units.ts; the server accepts only codes of that list.
  unit text,
  -- Net cents per one unit.
  unit_price_cents integer,
  tax_rate_basis_points integer,
  constraint offer_package_lines_pkey primary key (version_id, position),
  constraint offer_package_lines_version_fk foreign key (version_id, organization_id)
    references public.offer_package_versions (id, organization_id) on delete cascade,
  constraint offer_package_lines_item_fk foreign key (item_id, organization_id)
    references public.inventory_items (id, organization_id),
  constraint offer_package_lines_leistung_fk foreign key (leistung_id, organization_id)
    references public.leistungen (id, organization_id),
  constraint offer_package_lines_position_check check (position >= 1),
  -- Every operand of a branch is non-null there, so no row passes as unknown.
  constraint offer_package_lines_kind_check check (
    (kind = 'article' and item_id is not null and leistung_id is null and name is null and description is null
      and unit is null and unit_price_cents is null and tax_rate_basis_points is null)
    or (kind = 'leistung' and leistung_id is not null and item_id is null and name is null and description is null
      and unit is null and unit_price_cents is null and tax_rate_basis_points is null)
    or (kind = 'free' and item_id is null and leistung_id is null and name is not null and description is not null
      and unit is not null and unit_price_cents is not null and tax_rate_basis_points is not null
      and length(btrim(name)) between 1 and 200 and length(description) <= 2000 and unit ~ '^[a-z_]{1,40}$'
      and unit_price_cents between 0 and 100000000 and tax_rate_basis_points in (0, 700, 1900))
  )
);

create index offer_package_lines_version_idx on public.offer_package_lines (version_id, organization_id);
create index offer_package_lines_item_idx on public.offer_package_lines (item_id, organization_id)
  where item_id is not null;
create index offer_package_lines_leistung_idx on public.offer_package_lines (leistung_id, organization_id)
  where leistung_id is not null;
create index offer_package_lines_organization_idx on public.offer_package_lines (organization_id);

-- A Paket outlives every direct DELETE, and a version and its lines every
-- direct UPDATE and DELETE; only the cascade of a deleted organization removes
-- them, and a deleted account's author reference becomes NULL (its foreign
-- key action).
create function app_private.keep_offer_package_history()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  -- Nested: the lines have no author, and PL/pgSQL resolves every field of one version.
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and tg_table_name = 'offer_package_versions' then
    if new.created_by is null and (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by') then
      return new;
    end if;
  end if;
  if tg_table_name = 'offer_packages' then raise exception 'offer_package_is_archived_not_deleted'; end if;
  raise exception 'offer_package_version_is_immutable';
end;
$$;
revoke all on function app_private.keep_offer_package_history() from public, anon, authenticated;

create trigger offer_packages_keep_history
before delete on public.offer_packages
for each row execute function app_private.keep_offer_package_history();
create trigger offer_package_versions_keep_history
before update or delete on public.offer_package_versions
for each row execute function app_private.keep_offer_package_history();
create trigger offer_package_lines_keep_history
before update or delete on public.offer_package_lines
for each row execute function app_private.keep_offer_package_history();

-- A saved version takes no further line: a line's position is one of the
-- version's line_count places, and the primary key holds each place once.
create function app_private.keep_offer_package_version_closed()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.offer_package_versions version
    where version.id = new.version_id and version.organization_id = new.organization_id
      and new.position <= version.line_count)
  then
    raise exception 'offer_package_version_is_immutable';
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_offer_package_version_closed() from public, anon, authenticated;

create trigger offer_package_lines_keep_version_closed
before insert on public.offer_package_lines
for each row execute function app_private.keep_offer_package_version_closed();

-- RLS without a policy: client roles see no row even if a grant appeared later.
alter table public.offer_packages enable row level security;
alter table public.offer_package_versions enable row level security;
alter table public.offer_package_lines enable row level security;

revoke all on table public.offer_packages from public, anon, authenticated, service_role;
revoke all on table public.offer_package_versions from public, anon, authenticated, service_role;
revoke all on table public.offer_package_lines from public, anon, authenticated, service_role;
grant select, insert, update on table public.offer_packages to service_role;
grant select, insert on table public.offer_package_versions to service_role;
grant select, insert on table public.offer_package_lines to service_role;

-- 3. A priced Position's Paket version.
alter table public.offer_positions add column package_version_id uuid;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the rule binds only the new column, which that release never writes
-- Not valid: every existing row has no version, so no scan under the lock is needed.
alter table public.offer_positions add constraint offer_positions_package_version_fk
  foreign key (package_version_id, organization_id)
  references public.offer_package_versions (id, organization_id) not valid;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the rule binds only the new column, which that release never writes
alter table public.offer_positions add constraint offer_positions_package_version_check
  check (package_version_id is null or kind = 'free') not valid;

create index offer_positions_package_version_idx on public.offer_positions (package_version_id, organization_id)
  where package_version_id is not null;

-- 4. A new version with its lines, in one call. The caller resolved the
-- organization, the actor and every value. p_package_id null creates the
-- Paket with p_expected_version 0; otherwise p_expected_version is the version
-- the form was filled from, and another session's version meanwhile refuses
-- this one. A repeat under the same key answers the first version.
-- p_lines: [{kind: 'article', articleId, quantity} | {kind: 'leistung',
-- leistungId, quantity} | {kind: 'free', name, description, unit, quantity,
-- unitPriceCents, taxRateBasisPoints}], quantity a decimal string.
-- An archived Paket takes a new version and stays archived.
-- Refusals: invalid_input, not_authorized, package_not_found, package_changed,
-- article_not_found, leistung_not_found.
create function public.save_offer_package(
  p_actor_id uuid,
  p_organization_id uuid,
  p_package_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_name text,
  p_lines jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_package public.offer_packages;
  v_earlier public.offer_package_versions;
  v_package_id uuid := p_package_id;
  v_version integer;
  v_version_id uuid;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_version < 0
    or (p_package_id is null) is distinct from (p_expected_version = 0)
    or length(btrim(coalesce(p_name, ''))) not between 1 and 200
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) not between 1 and 50
  then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) line
    where coalesce(line ->> 'quantity', '') !~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$'
      or case line ->> 'kind'
        when 'article' then coalesce(line ->> 'articleId', '')
          !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        when 'leistung' then coalesce(line ->> 'leistungId', '')
          !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        when 'free' then jsonb_typeof(line -> 'name') is distinct from 'string'
          or jsonb_typeof(line -> 'description') is distinct from 'string'
          or jsonb_typeof(line -> 'unit') is distinct from 'string'
          or jsonb_typeof(line -> 'unitPriceCents') is distinct from 'number'
          or jsonb_typeof(line -> 'taxRateBasisPoints') is distinct from 'number'
        else true end)
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Two first saves under one key wait for each other, so the second answers the first.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':offer-package:' || p_attempt_key::text, 0));
  if p_package_id is not null then
    select * into v_package from public.offer_packages package
    where package.organization_id = p_organization_id and package.id = p_package_id
    for no key update;
    if not found then raise exception 'package_not_found'; end if;
  end if;

  select * into v_earlier from public.offer_package_versions version
  where version.organization_id = p_organization_id and version.attempt_key = p_attempt_key;
  if found then
    if p_package_id is not null and v_earlier.offer_package_id <> p_package_id then raise exception 'invalid_input'; end if;
    return jsonb_build_object('packageId', v_earlier.offer_package_id, 'version', v_earlier.version);
  end if;

  if p_package_id is not null then
    if v_package.version <> p_expected_version then raise exception 'package_changed'; end if;
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) line
      where line ->> 'kind' = 'article' and not exists (select 1 from public.inventory_items item
        where item.id = (line ->> 'articleId')::uuid and item.organization_id = p_organization_id))
  then
    raise exception 'article_not_found';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) line
      where line ->> 'kind' = 'leistung' and not exists (select 1 from public.leistungen leistung
        where leistung.id = (line ->> 'leistungId')::uuid and leistung.organization_id = p_organization_id))
  then
    raise exception 'leistung_not_found';
  end if;

  v_version := p_expected_version + 1;
  if p_package_id is null then
    insert into public.offer_packages (organization_id, name, version, created_by, updated_by)
    values (p_organization_id, btrim(p_name), v_version, p_actor_id, p_actor_id)
    returning id into v_package_id;
  else
    update public.offer_packages package
    set name = btrim(p_name), version = v_version, updated_by = p_actor_id
    where package.organization_id = p_organization_id and package.id = p_package_id;
  end if;
  insert into public.offer_package_versions (
    organization_id, offer_package_id, version, name, line_count, attempt_key, created_by
  ) values (
    p_organization_id, v_package_id, v_version, btrim(p_name), jsonb_array_length(p_lines), p_attempt_key, p_actor_id
  )
  returning id into v_version_id;
  insert into public.offer_package_lines (
    organization_id, version_id, position, kind, item_id, leistung_id, quantity, name, description, unit,
    unit_price_cents, tax_rate_basis_points
  )
  select p_organization_id, v_version_id, line.ordinality::integer, line.value ->> 'kind',
    (line.value ->> 'articleId')::uuid, (line.value ->> 'leistungId')::uuid, (line.value ->> 'quantity')::numeric,
    case when line.value ->> 'kind' = 'free' then btrim(line.value ->> 'name') end,
    case when line.value ->> 'kind' = 'free' then btrim(line.value ->> 'description') end,
    case when line.value ->> 'kind' = 'free' then line.value ->> 'unit' end,
    case when line.value ->> 'kind' = 'free' then (line.value ->> 'unitPriceCents')::integer end,
    case when line.value ->> 'kind' = 'free' then (line.value ->> 'taxRateBasisPoints')::integer end
  from jsonb_array_elements(p_lines) with ordinality as line(value, ordinality);
  return jsonb_build_object('packageId', v_package_id, 'version', v_version);
end;
$$;
revoke all on function public.save_offer_package(uuid, uuid, uuid, integer, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_offer_package(uuid, uuid, uuid, integer, uuid, text, jsonb) to service_role;

-- 5. A version's lines in order, a catalog line with its entry's number, name
-- and unit and whether the entry is archived now.
create function app_private.offer_package_lines_json(p_organization_id uuid, p_version_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', line.kind,
      'entryId', coalesce(line.item_id, line.leistung_id),
      'number', coalesce(item.internal_sku, leistung.leistung_number),
      'name', coalesce(line.name, item.name, leistung.name),
      'description', coalesce(line.description, ''),
      'unit', coalesce(line.unit, item.unit, leistung.unit),
      'quantity', line.quantity::text,
      'unitPriceCents', line.unit_price_cents,
      'taxRateBasisPoints', line.tax_rate_basis_points,
      'archived', coalesce(not item.is_active, leistung.archived_at is not null, false)
    ) order by line.position), '[]'::jsonb)
  from public.offer_package_lines line
  left join public.inventory_items item
    on item.id = line.item_id and item.organization_id = p_organization_id
  left join public.leistungen leistung
    on leistung.id = line.leistung_id and leistung.organization_id = p_organization_id
  where line.organization_id = p_organization_id and line.version_id = p_version_id;
$$;
revoke all on function app_private.offer_package_lines_json(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.offer_package_lines_json(uuid, uuid) to service_role;

-- One page of the organization's active or archived Pakete by name, each with
-- its newest version's lines.
create function public.list_offer_package_page(
  p_organization_id uuid,
  p_view text default 'aktiv',
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matching as materialized (
    select package.id, package.name
    from public.offer_packages package
    where package.organization_id = p_organization_id
      and case when coalesce(p_view, 'aktiv') = 'archiviert' then package.archived_at is not null
        else package.archived_at is null end
      and (coalesce(p_search, '') = '' or strpos(lower(package.name), lower(p_search)) > 0)
  ), page as (
    select * from matching order by lower(name), id
    limit least(greatest(p_page_size, 1), 100)
    offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'hasAny', exists (select 1 from public.offer_packages package where package.organization_id = p_organization_id),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', package.id,
        'name', package.name,
        'version', package.version,
        'archived', package.archived_at is not null,
        'lines', app_private.offer_package_lines_json(p_organization_id, version.id)
      ) order by lower(package.name), package.id)
      from page
      join public.offer_packages package on package.id = page.id and package.organization_id = p_organization_id
      join public.offer_package_versions version
        on version.offer_package_id = package.id and version.organization_id = p_organization_id
          and version.version = package.version
    ), '[]')
  );
$$;
revoke all on function public.list_offer_package_page(uuid, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_offer_package_page(uuid, text, text, integer, integer) to service_role;

-- The editor's picker: active Pakete by name, 50 per page.
create function public.search_offer_package_options(
  p_organization_id uuid,
  p_search text default '',
  p_offset integer default 0
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with page as (
    select package.id, package.name
    from public.offer_packages package
    where package.organization_id = p_organization_id
      and package.archived_at is null
      and (coalesce(p_search, '') = '' or strpos(lower(package.name), lower(p_search)) > 0)
    order by lower(package.name), package.id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  ), choices as (
    select * from page order by lower(name), id limit 50
  ) select jsonb_build_object(
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name)
      order by lower(name), id) from choices), '[]'),
    'hasMore', (select count(*) > 50 from page)
  );
$$;
revoke all on function public.search_offer_package_options(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.search_offer_package_options(uuid, text, integer) to service_role;

-- A Paket of the organization with its newest version and that version's
-- lines; null for none.
create function public.get_offer_package(p_organization_id uuid, p_package_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', package.id,
    'name', version.name,
    'archived', package.archived_at is not null,
    'versionId', version.id,
    'version', version.version,
    'lines', app_private.offer_package_lines_json(p_organization_id, version.id)
  )
  from public.offer_packages package
  join public.offer_package_versions version
    on version.offer_package_id = package.id and version.organization_id = p_organization_id
      and version.version = package.version
  where package.organization_id = p_organization_id and package.id = p_package_id;
$$;
revoke all on function public.get_offer_package(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_offer_package(uuid, uuid) to service_role;

-- 6. As in 20270701140000_add_discount_and_surcharge_positions_to_an_offer.sql; a priced Position
-- may name the Paket version it was inserted from (packageSource: {versionId}), one of the
-- organization. A caller that does not say it knows them (`packages: true` in p_totals) is
-- refused for an offer holding one (offer_not_editable): a rolled-back build would otherwise
-- drop the reference on its next save.
create or replace function public.save_offer_content(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_content_version integer,
  p_attempt_key uuid,
  p_sections jsonb,
  p_totals jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_old public.offers;
  v_replayed jsonb;
  v_section record;
  v_section_id uuid;
  v_positions integer;
  v_updated_at timestamptz;
begin
  if p_actor_id is null or p_organization_id is null or p_offer_id is null or p_attempt_key is null
    or p_expected_content_version is null or jsonb_typeof(p_sections) is distinct from 'array'
    or jsonb_typeof(p_totals) is distinct from 'object'
  then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from jsonb_array_elements(p_sections) section
    where jsonb_typeof(section -> 'positions') is distinct from 'array')
  then
    raise exception 'invalid_input';
  end if;
  -- numeric(12,3) would round a fourth decimal silently.
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line ->> 'kind' = 'free'
      and coalesce(line ->> 'quantity', '') !~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$')
  then
    raise exception 'invalid_input';
  end if;
  -- A source is absent, null, or an article or Leistung id; a cost is absent, null, or two numbers;
  -- a price source is absent, null, or a kind with a version id exactly for a customer condition.
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where (coalesce(jsonb_typeof(line -> 'source'), 'null') <> 'null'
        and (coalesce(line #>> '{source,kind}', '') not in ('article', 'leistung')
          or coalesce(line #>> '{source,id}', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
      or (coalesce(jsonb_typeof(line -> 'purchaseCost'), 'null') <> 'null'
        and (jsonb_typeof(line #> '{purchaseCost,amountCents}') is distinct from 'number'
          or jsonb_typeof(line #> '{purchaseCost,priceQuantity}') is distinct from 'number'))
      or (coalesce(jsonb_typeof(line -> 'priceSource'), 'null') <> 'null'
        and (coalesce(line #>> '{priceSource,kind}', '') not in ('listenpreis', 'kundenkondition', 'manuell')
          or (line #>> '{priceSource,kind}' = 'kundenkondition') is distinct from
            (coalesce(line #>> '{priceSource,conditionId}', '')
              ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
          or (line #>> '{priceSource,kind}' <> 'kundenkondition'
            and coalesce(jsonb_typeof(line #> '{priceSource,conditionId}'), 'null') <> 'null'))))
  then
    raise exception 'invalid_input';
  end if;
  -- A Paket source is absent, null, or a priced Position's version id.
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where coalesce(jsonb_typeof(line -> 'packageSource'), 'null') <> 'null'
      and (line ->> 'kind' is distinct from 'free'
        or coalesce(line #>> '{packageSource,versionId}', '')
          !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  then
    raise exception 'invalid_input';
  end if;
  -- A type is absent, null or „normal“, or a priced Position's „bedarf“, or its „alternative“ to a
  -- normal priced Position of the same Titel, named by its place there.
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where coalesce(jsonb_typeof(line -> 'positionType'), 'null') <> 'null'
      and (coalesce(line #>> '{positionType,kind}', '') not in ('normal', 'bedarf', 'alternative')
        or (line #>> '{positionType,kind}' <> 'normal' and line ->> 'kind' is distinct from 'free')
        or (line #>> '{positionType,kind}' = 'alternative') is distinct from
          (coalesce(jsonb_typeof(line #> '{positionType,alternativeTo}'), 'null') = 'number')
        or (line #>> '{positionType,kind}' = 'alternative' and not exists (
          select 1 from jsonb_array_elements(section -> 'positions') with ordinality as base(value, place)
          where base.place::text = line #>> '{positionType,alternativeTo}'
            and base.value ->> 'kind' = 'free'
            and coalesce(base.value #>> '{positionType,kind}', 'normal') = 'normal'))))
  then
    raise exception 'invalid_input';
  end if;
  -- A Nachlass or Zuschlag: a direction, a percentage of its Titel or the offer or a fixed amount,
  -- the server's amount and its parts, each a rate and an amount.
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line ->> 'kind' = 'adjustment'
      and (coalesce(line #>> '{adjustment,direction}', '') not in ('rabatt', 'zuschlag')
        or coalesce(line #>> '{adjustment,scope}', '') not in ('titel', 'angebot', 'betrag')
        -- A fixed amount has an amount and a rate and no percentage; a percentage has neither.
        or (line #>> '{adjustment,scope}' = 'betrag') is distinct from
          (coalesce(jsonb_typeof(line #> '{adjustment,amountCents}'), '') = 'number')
        or (line #>> '{adjustment,scope}' = 'betrag') is distinct from
          (coalesce(jsonb_typeof(line #> '{adjustment,taxRateBasisPoints}'), '') = 'number')
        or (line #>> '{adjustment,scope}' = 'betrag') =
          (coalesce(jsonb_typeof(line #> '{adjustment,percentHundredths}'), '') = 'number')
        or jsonb_typeof(line -> 'amountCents') is distinct from 'number'
        or jsonb_typeof(line -> 'taxSplit') is distinct from 'array'))
  then
    raise exception 'invalid_input';
  end if;
  -- Its parts name each rate once and add up to its amount; a fixed amount is its one part.
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line ->> 'kind' = 'adjustment'
      and (exists (select 1 from jsonb_array_elements(line -> 'taxSplit') part
          where jsonb_typeof(part -> 'taxRateBasisPoints') is distinct from 'number'
            or jsonb_typeof(part -> 'amountCents') is distinct from 'number')
        or (select count(distinct part ->> 'taxRateBasisPoints') from jsonb_array_elements(line -> 'taxSplit') part)
          <> jsonb_array_length(line -> 'taxSplit')
        or (line ->> 'amountCents')::numeric is distinct from (select coalesce(sum((part ->> 'amountCents')::numeric), 0)
          from jsonb_array_elements(line -> 'taxSplit') part)
        or (line #>> '{adjustment,scope}' = 'betrag' and line -> 'taxSplit' is distinct from jsonb_build_array(
          jsonb_build_object('taxRateBasisPoints', line #> '{adjustment,taxRateBasisPoints}',
            'amountCents', case line #>> '{adjustment,direction}' when 'rabatt' then -1 else 1 end
              * (line #>> '{adjustment,amountCents}')::numeric)))))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_old from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  for update;
  if not found then raise exception 'offer_not_found'; end if;
  -- Under the row lock an earlier call under the same key has committed its event.
  select event.payload into v_replayed from public.offer_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
    and event.offer_id = p_offer_id and event.actor_id = p_actor_id and event.event_type = 'content_changed';
  if found then
    return jsonb_build_object('contentVersion', (v_replayed ->> 'contentVersion')::integer,
      'updatedAt', v_old.updated_at);
  end if;
  if v_old.status <> 'entwurf' then raise exception 'offer_not_editable'; end if;
  if v_old.content_version <> p_expected_content_version then raise exception 'offer_changed'; end if;
  if p_totals ->> 'positionTypes' is distinct from 'true'
    and exists (select 1 from public.offer_positions line
      where line.organization_id = p_organization_id and line.offer_id = p_offer_id
        and line.position_type <> 'normal')
  then
    raise exception 'offer_not_editable';
  end if;
  -- A caller older than Leistungspakete would drop a Position's Paket version.
  if p_totals ->> 'packages' is distinct from 'true'
    and exists (select 1 from public.offer_positions line
      where line.organization_id = p_organization_id and line.offer_id = p_offer_id
        and line.package_version_id is not null)
  then
    raise exception 'offer_not_editable';
  end if;
  -- A caller older than Nachlässe and Zuschläge would drop one, or count it as it does not know.
  if p_totals ->> 'adjustments' is distinct from 'true'
    and exists (select 1 from public.offer_positions line
      where line.organization_id = p_organization_id and line.offer_id = p_offer_id
        and line.kind = 'adjustment')
  then
    raise exception 'offer_not_editable';
  end if;
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line #>> '{source,kind}' = 'article' and not exists (
      select 1 from public.inventory_items item
      where item.id = (line #>> '{source,id}')::uuid and item.organization_id = p_organization_id))
  then
    raise exception 'article_not_found';
  end if;
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line #>> '{source,kind}' = 'leistung' and not exists (
      select 1 from public.leistungen leistung
      where leistung.id = (line #>> '{source,id}')::uuid and leistung.organization_id = p_organization_id))
  then
    raise exception 'leistung_not_found';
  end if;
  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line #>> '{priceSource,kind}' = 'kundenkondition' and not exists (
      select 1 from public.client_price_conditions condition
      where condition.id = (line #>> '{priceSource,conditionId}')::uuid
        and condition.organization_id = p_organization_id and condition.client_id = v_old.client_id))
  then
    raise exception 'price_condition_not_found';
  end if;

  if exists (select 1 from jsonb_array_elements(p_sections) section,
      jsonb_array_elements(section -> 'positions') line
    where line #>> '{packageSource,versionId}' is not null and not exists (
      select 1 from public.offer_package_versions version
      where version.id = (line #>> '{packageSource,versionId}')::uuid
        and version.organization_id = p_organization_id))
  then
    raise exception 'package_not_found';
  end if;

  delete from public.offer_sections section
  where section.organization_id = p_organization_id and section.offer_id = p_offer_id;
  for v_section in
    select entry.value, entry.ordinality::integer as position
    from jsonb_array_elements(p_sections) with ordinality as entry(value, ordinality)
  loop
    insert into public.offer_sections (organization_id, offer_id, position, title, net_cents)
    values (p_organization_id, p_offer_id, v_section.position, btrim(v_section.value ->> 'title'),
      (v_section.value ->> 'netCents')::bigint)
    returning id into v_section_id;
    insert into public.offer_positions (
      organization_id, offer_id, section_id, position, kind, name, description, quantity, unit, unit_label,
      unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents, item_id, leistung_id,
      purchase_cost_cents, purchase_price_quantity, price_source, price_condition_id, position_type,
      alternative_to, price_adjustment, price_adjustment_scope, price_adjustment_percent_hundredths, tax_split,
      package_version_id
    )
    select p_organization_id, p_offer_id, v_section_id, line.ordinality::integer, line.value ->> 'kind',
      btrim(line.value ->> 'name'), btrim(coalesce(line.value ->> 'description', '')),
      (line.value ->> 'quantity')::numeric, line.value ->> 'unit', line.value ->> 'unitLabel',
      -- A fixed Nachlass or Zuschlag keeps its amount and its rate where a priced Position keeps its own.
      coalesce(line.value #>> '{adjustment,amountCents}', line.value ->> 'unitPriceCents')::bigint,
      (line.value ->> 'priceQuantity')::integer,
      coalesce(line.value #>> '{adjustment,taxRateBasisPoints}', line.value ->> 'taxRateBasisPoints')::integer,
      (line.value ->> 'amountCents')::bigint,
      case when line.value #>> '{source,kind}' = 'article' then (line.value #>> '{source,id}')::uuid end,
      case when line.value #>> '{source,kind}' = 'leistung' then (line.value #>> '{source,id}')::uuid end,
      (line.value #>> '{purchaseCost,amountCents}')::bigint,
      (line.value #>> '{purchaseCost,priceQuantity}')::integer,
      line.value #>> '{priceSource,kind}',
      (line.value #>> '{priceSource,conditionId}')::uuid,
      coalesce(line.value #>> '{positionType,kind}', 'normal'),
      (line.value #>> '{positionType,alternativeTo}')::integer,
      line.value #>> '{adjustment,direction}', line.value #>> '{adjustment,scope}',
      (line.value #>> '{adjustment,percentHundredths}')::integer,
      case when line.value ->> 'kind' = 'adjustment' then line.value -> 'taxSplit' end,
      (line.value #>> '{packageSource,versionId}')::uuid
    from jsonb_array_elements(v_section.value -> 'positions') with ordinality as line(value, ordinality);
  end loop;

  -- The server computed every amount; the stored sums must add up, of the normal Positions and the
  -- Nachlässe and Zuschläge only.
  if exists (
    select 1 from public.offer_sections section
    where section.organization_id = p_organization_id and section.offer_id = p_offer_id
      and section.net_cents is distinct from (select coalesce(sum(line.amount_cents), 0)
        from public.offer_positions line
        where line.organization_id = p_organization_id and line.section_id = section.id
          and line.position_type = 'normal')
  ) or (p_totals ->> 'netCents')::bigint is distinct from (select coalesce(sum(section.net_cents), 0)
      from public.offer_sections section
      where section.organization_id = p_organization_id and section.offer_id = p_offer_id)
  then
    raise exception 'invalid_input';
  end if;
  select count(*) into v_positions from public.offer_positions line
  where line.organization_id = p_organization_id and line.offer_id = p_offer_id;

  update public.offers offer set
    net_cents = (p_totals ->> 'netCents')::bigint,
    tax_cents = (p_totals ->> 'taxCents')::bigint,
    gross_cents = (p_totals ->> 'grossCents')::bigint,
    content_version = offer.content_version + 1,
    updated_by = p_actor_id
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
    and offer.content_version = p_expected_content_version
  returning offer.updated_at into v_updated_at;
  insert into public.offer_events (
    organization_id, offer_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, p_offer_id, 'content_changed', v_old.status, v_old.version,
    jsonb_build_object('contentVersion', v_old.content_version + 1,
      'sectionCount', jsonb_array_length(p_sections), 'positionCount', v_positions,
      'grossCentsBefore', v_old.gross_cents, 'grossCents', (p_totals ->> 'grossCents')::bigint),
    p_actor_id, p_attempt_key
  );
  return jsonb_build_object('contentVersion', v_old.content_version + 1, 'updatedAt', v_updated_at);
end;
$$;
revoke all on function public.save_offer_content(uuid, uuid, uuid, integer, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_offer_content(uuid, uuid, uuid, integer, uuid, jsonb, jsonb)
  to service_role;



-- 7. As in 20270601100000_price_new_offer_positions_by_customer_conditions.sql, with each priced
-- Position's Paket: its id, name and version as inserted, null for none.
create or replace function public.get_offer_with_costs(p_organization_id uuid, p_offer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'offer', public.get_offer(p_organization_id, p_offer_id),
    'costs', coalesce((
      select jsonb_agg(coalesce((
          select jsonb_agg(case when line.purchase_cost_cents is not null then jsonb_build_object(
              'amountCents', line.purchase_cost_cents, 'priceQuantity', line.purchase_price_quantity) end
            order by line.position)
          from public.offer_positions line
          where line.section_id = section.id and line.organization_id = p_organization_id
        ), '[]'::jsonb) order by section.position)
      from public.offer_sections section
      where section.offer_id = offer.id and section.organization_id = p_organization_id
    ), '[]'::jsonb),
    'priceSources', coalesce((
      select jsonb_agg(coalesce((
          select jsonb_agg(case when line.price_source is not null then jsonb_build_object(
              'kind', line.price_source,
              'condition', (select jsonb_build_object('id', condition.id, 'version', condition.version,
                  'validFrom', condition.valid_from)
                from public.client_price_conditions condition
                where condition.id = line.price_condition_id
                  and condition.organization_id = p_organization_id)) end
            order by line.position)
          from public.offer_positions line
          where line.section_id = section.id and line.organization_id = p_organization_id
        ), '[]'::jsonb) order by section.position)
      from public.offer_sections section
      where section.offer_id = offer.id and section.organization_id = p_organization_id
    ), '[]'::jsonb),
    'packageSources', coalesce((
      select jsonb_agg(coalesce((
          select jsonb_agg((select jsonb_build_object('packageId', version.offer_package_id,
                'versionId', version.id, 'version', version.version, 'name', version.name)
              from public.offer_package_versions version
              where version.id = line.package_version_id and version.organization_id = p_organization_id)
            order by line.position)
          from public.offer_positions line
          where line.section_id = section.id and line.organization_id = p_organization_id
        ), '[]'::jsonb) order by section.position)
      from public.offer_sections section
      where section.offer_id = offer.id and section.organization_id = p_organization_id
    ), '[]'::jsonb)
  )
  from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id;
$$;
revoke all on function public.get_offer_with_costs(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_offer_with_costs(uuid, uuid) to service_role;
