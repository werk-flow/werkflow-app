-- The customer remains manager-only under its existing policy and grants.
-- New columns use the existing row lifecycle, export and unlinked-customer deletion.
alter table public.clients
  add column invoice_email text,
  add column invoice_delivery text not null default 'email';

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
create or replace function app_private.client_links(p_organization_id uuid, p_client_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'jobs', nullif((select count(*) from public.jobs link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'projects', nullif((select count(*) from public.projects link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'requests', nullif((select count(*) from public.client_requests link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'service_cases', nullif((select count(*) from public.service_cases link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'equipment', nullif((select count(*) from public.installed_equipment link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'maintenance', nullif((select count(*) from public.maintenance_coverages link
      where link.organization_id = p_organization_id and link.client_id = p_client_id)
      + (select count(*) from public.maintenance_plans link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'documents', nullif((select count(*) from public.document_links link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'follow_ups', nullif((select count(*) from public.client_follow_ups link
      where link.organization_id = p_organization_id and link.client_id = p_client_id), 0),
    'site_roles', nullif((select count(*) from public.client_site_roles link
      where link.organization_id = p_organization_id and link.holder_client_id <> link.client_id
        and (link.client_id = p_client_id or link.holder_client_id = p_client_id)), 0)
  ));
$$;

-- The write functions of 20261130090001 take the new fields.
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

