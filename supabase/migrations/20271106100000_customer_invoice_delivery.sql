-- The customer remains manager-only under its existing policy and grants.
-- New columns use the existing row lifecycle, export and unlinked-customer deletion.
alter table public.clients
  add column invoice_email text,
  add column invoice_delivery text not null default 'email';

-- @destructive: after release 19dbd4c341634ec1e68a59f0a0fca6bb7725081b: checks cover only new columns; that build omits them and receives null/email defaults.
alter table public.clients
  add constraint clients_invoice_email_check check (
    invoice_email is null or (
      invoice_email = btrim(invoice_email)
      and length(invoice_email) <= 254
      and invoice_email ~ '^[^@\s<>,;"]{1,64}@[^@\s<>,;"]+\.[^@\s<>,;"]+$'
    )
  ) not valid,
  add constraint clients_invoice_delivery_check check (invoice_delivery in ('email', 'post')) not valid;

-- clients has table-level SELECT for authenticated, manager-only RLS, and
-- service-role writes. No new grant or employee projection is introduced.
create or replace function app_private.record_client_master_change()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_fields text[];
  v_field text;
  v_was_archived boolean;
  v_is_archived boolean;
  v_actor_id uuid := nullif(current_setting('app.client_actor_id', true), '')::uuid;
  v_client_id uuid;
  v_contact_id uuid;
  v_site_id uuid;
  v_changed text[] := array[]::text[];
begin
  if tg_table_name = 'clients' then
    v_fields := array['name', 'client_type', 'customer_number', 'source_number', 'address', 'email', 'phone', 'invoice_email', 'invoice_delivery'];
    v_client_id := new.id;
    v_was_archived := v_old ->> 'archived_at' is not null;
    v_is_archived := v_new ->> 'archived_at' is not null;
  elsif tg_table_name = 'client_contacts' then
    v_fields := array['name', 'email', 'phone', 'site_id', 'site_role'];
    v_client_id := (v_new ->> 'client_id')::uuid;
    v_contact_id := new.id;
    v_was_archived := not (v_old ->> 'is_active')::boolean;
    v_is_archived := not (v_new ->> 'is_active')::boolean;
  else
    v_fields := array['name', 'street', 'postal_code', 'city', 'source_number'];
    v_client_id := (v_new ->> 'client_id')::uuid;
    v_site_id := new.id;
    v_was_archived := not (v_old ->> 'is_active')::boolean;
    v_is_archived := not (v_new ->> 'is_active')::boolean;
  end if;

  foreach v_field in array v_fields loop
    if v_old -> v_field is distinct from v_new -> v_field then
      v_changed := v_changed || v_field;
    end if;
  end loop;
  if cardinality(v_changed) = 0 and v_was_archived = v_is_archived then
    return null;
  end if;
  insert into public.client_master_events (
    organization_id, client_id, contact_id, site_id, event_type, event_payload, actor_id
  )
  select new.organization_id, v_client_id, v_contact_id, v_site_id, 'changed',
    jsonb_build_object('field', field, 'old', v_old ->> field, 'new', v_new ->> field), v_actor_id
  from unnest(v_changed) field;

  if v_was_archived <> v_is_archived then
    insert into public.client_master_events (
      organization_id, client_id, contact_id, site_id, event_type, actor_id
    ) values (
      new.organization_id, v_client_id, v_contact_id, v_site_id,
      case when v_is_archived then 'archived' else 'restored' end, v_actor_id
    );
  end if;
  return null;
end;
$$;

-- 5. A role between two customers links both: the holder and the customer
-- the Objekt is filed under. A customer's role on its own Objekt is no link.
create or replace function public.update_client_master(
  p_actor_id uuid,
  p_organization_id uuid,
  p_client_id uuid,
  p_changes jsonb
)
returns public.clients
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_client public.clients;
begin
  perform app_private.lock_client_for_master_write(p_actor_id, p_organization_id, p_client_id);
  update public.clients client set
    name = case when p_changes ? 'name' then p_changes ->> 'name' else client.name end,
    client_type = case when p_changes ? 'client_type'
      then (p_changes ->> 'client_type')::public.client_type else client.client_type end,
    customer_number = case when p_changes ? 'customer_number'
      then p_changes ->> 'customer_number' else client.customer_number end,
    source_number = case when p_changes ? 'source_number'
      then p_changes ->> 'source_number' else client.source_number end,
    email = case when p_changes ? 'email' then p_changes ->> 'email' else client.email end,
    invoice_email = case when p_changes ? 'invoice_email'
      then nullif(btrim(p_changes ->> 'invoice_email'), '') else client.invoice_email end,
    invoice_delivery = case when p_changes ? 'invoice_delivery'
      then p_changes ->> 'invoice_delivery' else client.invoice_delivery end,
    phone = case when p_changes ? 'phone' then p_changes ->> 'phone' else client.phone end,
    address = case when p_changes ? 'address' then p_changes ->> 'address' else client.address end,
    notes = case when p_changes ? 'notes' then p_changes ->> 'notes' else client.notes end
  where client.id = p_client_id and client.organization_id = p_organization_id
  returning * into v_client;
  return v_client;
end;
$$;

-- List editing starts from the same current details as the customer page.
create or replace function public.list_customer_page(
  p_organization_id uuid, p_search text, p_page integer, p_page_size integer, p_archived boolean
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matched_sites as materialized (
    select matched.id, matched.client_id from app_private.customer_search_sites(p_organization_id, p_search) matched
  ), site_parties as materialized (
    select matched.id as site_id, matched.client_id from matched_sites matched
    union
    select role.site_id, role.holder_client_id from public.client_site_roles role
    join matched_sites matched on matched.id = role.site_id
    where role.organization_id = p_organization_id
      and (role.ends_on is null or role.ends_on >= (now() at time zone 'Europe/Berlin')::date)
  ), matched_contacts as materialized (
    select matched.id, matched.client_id from app_private.customer_search_contacts(p_organization_id, p_search) matched
  ), matching as materialized (
    select c.id, c.name from public.clients c
    where c.organization_id = p_organization_id and (c.archived_at is not null) = p_archived and (
      coalesce(p_search, '') = '' or
      strpos(lower(concat_ws(' ', c.name, c.customer_number, c.source_number, c.email, c.phone, c.address)), lower(p_search)) > 0 or
      app_private.phone_matches_search(c.phone, p_search) or
      exists (select 1 from matched_contacts contact where contact.client_id = c.id) or
      exists (select 1 from site_parties party where party.client_id = c.id)
    )
  ), page as (
    select id, name from matching order by name collate "de-DE-x-icu", id
    limit least(greatest(p_page_size, 1), 100) offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', client.id, 'organizationId', client.organization_id,
        'name', client.name, 'clientType', client.client_type,
        'customerNumber', client.customer_number, 'sourceNumber', client.source_number,
        'invoiceEmail', client.invoice_email, 'invoiceDelivery', client.invoice_delivery,
        'email', client.email, 'phone', client.phone, 'address', client.address, 'notes', client.notes,
        'createdAt', client.created_at, 'updatedAt', client.updated_at,
        'matchedSiteTotal', (select count(*) from site_parties party where party.client_id = page.id),
        'matchedSites', coalesce((
          select jsonb_agg(shown.site order by shown.name collate "de-DE-x-icu", shown.id)
          from (
            select site.id, site.name, jsonb_build_object(
              'id', site.id, 'name', site.name, 'street', site.street,
              'postalCode', site.postal_code, 'city', site.city, 'sourceNumber', site.source_number,
              'clientId', owner.id, 'clientName', owner.name,
              'roles', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'role', role.role, 'holderClientId', holder.id, 'holderName', holder.name
                ) order by role.role)
                from public.client_site_roles role
                join public.clients holder on holder.id = role.holder_client_id and holder.organization_id = p_organization_id
                where role.organization_id = p_organization_id and role.site_id = site.id
                  and (role.starts_on is null or role.starts_on <= (now() at time zone 'Europe/Berlin')::date)
                  and (role.ends_on is null or role.ends_on >= (now() at time zone 'Europe/Berlin')::date)
              ), '[]'),
              'equipment', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'id', item.id, 'name', item.name, 'equipmentNumber', item.equipment_number
                ) order by item.name collate "de-DE-x-icu", item.id)
                from (
                  select equipment.id, equipment.name, equipment.equipment_number
                  from public.installed_equipment equipment
                  where equipment.organization_id = p_organization_id and equipment.site_id = site.id
                    and equipment.archived_at is null and equipment.voided_at is null
                  order by equipment.name collate "de-DE-x-icu", equipment.id
                  limit 5
                ) item
              ), '[]'),
              'equipmentTotal', (
                select count(*) from public.installed_equipment equipment
                where equipment.organization_id = p_organization_id and equipment.site_id = site.id
                  and equipment.archived_at is null and equipment.voided_at is null
              )
            ) as site
            from site_parties party
            join public.client_sites site on site.id = party.site_id and site.organization_id = p_organization_id
            join public.clients owner on owner.id = site.client_id and owner.organization_id = p_organization_id
            where party.client_id = page.id
            order by site.name collate "de-DE-x-icu", site.id
            limit 3
          ) shown
        ), '[]')
      ) order by page.name collate "de-DE-x-icu", page.id)
      from page join public.clients client on client.id = page.id
      where client.organization_id = p_organization_id
    ), '[]')
  );
$$;

-- Keep the previous build's strict export dictionary working through rollback.
create function app_private.read_organization_export_page(
  p_organization_id uuid,
  p_table text,
  p_after jsonb,
  p_limit integer,
  p_invoice_delivery boolean
)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_relation regclass := to_regclass(format('public.%I', p_table));
  v_keys text[];
  v_order text;
  v_page_order text;
  v_after text := '';
  v_rows jsonb;
  v_excluded text[] := case when p_table = 'clients' and not p_invoice_delivery
    then array['invoice_email', 'invoice_delivery'] else array[]::text[] end;
begin
  if v_relation is null or not exists (
    select 1 from pg_catalog.pg_attribute attribute
    where attribute.attrelid = v_relation and attribute.attname = 'organization_id' and not attribute.attisdropped
  ) then
    raise exception 'export_table_unknown';
  end if;
  select array_agg(attribute.attname::text order by key.ordinality) into v_keys
  from pg_catalog.pg_index index_row
  cross join lateral unnest(index_row.indkey) with ordinality as key(attnum, ordinality)
  join pg_catalog.pg_attribute attribute
    on attribute.attrelid = index_row.indrelid and attribute.attnum = key.attnum
  where index_row.indrelid = v_relation and index_row.indisprimary;
  if v_keys is null then raise exception 'export_table_without_key'; end if;

  select string_agg(format('source.%I', key_name), ', '), string_agg(format('page.%I', key_name), ', ')
  into v_order, v_page_order from unnest(v_keys) key_name;
  if p_after is not null then
    select format('and (%s) > (select %s from jsonb_populate_record(null::%s, $2) after_row)',
      v_order, string_agg(format('after_row.%I', key_name), ', '), v_relation)
    into v_after from unnest(v_keys) key_name;
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(page) - $4 order by %s), ''[]''::jsonb)
     from (select source.* from %s source where source.organization_id = $1 %s order by %s limit $3) page',
    v_page_order, v_relation, v_after, v_order
  ) into v_rows using p_organization_id, p_after, greatest(least(p_limit, 5000), 1), v_excluded;
  return jsonb_build_object(
    'columns', (
      select jsonb_agg(attribute.attname order by attribute.attnum)
      from pg_catalog.pg_attribute attribute
      where attribute.attrelid = v_relation and attribute.attnum > 0 and not attribute.attisdropped
        and not (attribute.attname = any(v_excluded))
    ),
    'rows', v_rows
  );
end;
$$;
create or replace function public.read_organization_export_page(
  p_organization_id uuid, p_table text, p_after jsonb, p_limit integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.read_organization_export_page(p_organization_id, p_table, p_after, p_limit, false);
$$;
create function public.read_organization_export_page_with_invoice_delivery(
  p_organization_id uuid, p_table text, p_after jsonb, p_limit integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.read_organization_export_page(p_organization_id, p_table, p_after, p_limit, true);
$$;
revoke all on function app_private.read_organization_export_page(uuid,text,jsonb,integer,boolean) from public, anon, authenticated;
grant execute on function app_private.read_organization_export_page(uuid,text,jsonb,integer,boolean) to service_role;
revoke all on function public.read_organization_export_page_with_invoice_delivery(uuid,text,jsonb,integer) from public, anon, authenticated;
grant execute on function public.read_organization_export_page_with_invoice_delivery(uuid,text,jsonb,integer) to service_role;
