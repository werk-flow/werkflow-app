create or replace function public.find_client_duplicates(
  p_organization_id uuid,
  p_customer_number text,
  p_name text,
  p_phone text,
  p_email text,
  p_address text,
  p_limit integer
)
returns table (client_id uuid, client_name text, matched_on text[])
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_number text := nullif(lower(btrim(coalesce(p_customer_number, ''))), '');
  v_name text := app_private.normalized_name(p_name);
  v_phone text := app_private.normalized_phone(p_phone);
  v_email text := app_private.normalized_email(p_email);
  v_postal text := app_private.postal_code(p_address);
  v_street text := app_private.street_key(app_private.address_street(p_address));
begin
  if p_organization_id is null then
    raise exception 'invalid_input';
  end if;
  if v_number is null and v_phone is null and v_email is null
    and (v_name is null or v_postal is null) and (v_street is null or v_postal is null)
  then
    return;
  end if;

  return query
  -- Give each key its own index seek. With OR the planner can check every
  -- customer or contact in what it expects to be a small organization.
  -- Recheck the values below because different keys can share a hash.
  with candidates as (
    select c.id from public.clients c
    where c.organization_id = p_organization_id
      and hashtext(lower(btrim(c.customer_number))) = hashtext(v_number)
    union
    select c.id from public.clients c
    where c.organization_id = p_organization_id
      and hashtext(app_private.normalized_phone(c.phone)) = hashtext(v_phone)
    union
    select c.id from public.clients c
    where c.organization_id = p_organization_id
      and hashtext(app_private.normalized_email(c.email)) = hashtext(v_email)
    union
    select c.id from public.clients c
    where c.organization_id = p_organization_id and v_postal is not null
      and hashtext(app_private.normalized_name(c.name)) = hashtext(v_name)
    union
    select c.id from public.clients c
    where c.organization_id = p_organization_id
      and hashtext(app_private.street_key(app_private.address_street(c.address))) = hashtext(v_street)
      and app_private.postal_code(c.address) = v_postal
    union
    select contact.client_id from public.client_contacts contact
    where contact.organization_id = p_organization_id
      and hashtext(app_private.normalized_phone(contact.phone)) = hashtext(v_phone)
    union
    select contact.client_id from public.client_contacts contact
    where contact.organization_id = p_organization_id
      and hashtext(app_private.normalized_email(contact.email)) = hashtext(v_email)
    union
    select contact.client_id from public.client_contacts contact
    where contact.organization_id = p_organization_id and v_postal is not null
      and hashtext(app_private.normalized_name(contact.name)) = hashtext(v_name)
    union
    select site.client_id from public.client_sites site
    where site.organization_id = p_organization_id
      and hashtext(app_private.street_key(site.street)) = hashtext(v_street)
      and app_private.postal_code(site.postal_code) = v_postal
  ),
  hits as (
    select
      client.id,
      client.name,
      lower(btrim(client.customer_number)) = v_number as number_hit,
      app_private.normalized_phone(client.phone) = v_phone or contacts.phone_hit as phone_hit,
      app_private.normalized_email(client.email) = v_email or contacts.email_hit as email_hit,
      (app_private.normalized_name(client.name) = v_name or contacts.name_hit)
        and (app_private.postal_code(client.address) = v_postal or sites.postal_hit) as name_hit,
      (app_private.postal_code(client.address) = v_postal
        and app_private.street_key(app_private.address_street(client.address)) = v_street)
        or sites.street_hit as address_hit
    from candidates
    -- LIMIT 1 keeps the lookup per candidate. Seek only by customer id in
    -- all three lookups, then check the organization and address as filters.
    -- Otherwise a common postal code can fetch every site in town.
    cross join lateral (
      select c.id, c.name, c.customer_number, c.phone, c.email, c.address
      from public.clients c
      where c.id = candidates.id and c.organization_id is not distinct from p_organization_id
      limit 1
    ) client
    cross join lateral (
      select
        bool_or(app_private.normalized_phone(contact.phone) = v_phone) as phone_hit,
        bool_or(app_private.normalized_email(contact.email) = v_email) as email_hit,
        bool_or(app_private.normalized_name(contact.name) = v_name) as name_hit
      from public.client_contacts contact
      where contact.client_id = client.id and contact.organization_id is not distinct from p_organization_id
    ) contacts
    cross join lateral (
      -- A name can pair with any postal code of this customer. A street
      -- must pair with the postal code of the same site.
      select
        bool_or(app_private.postal_code(site.postal_code) = v_postal) as postal_hit,
        bool_or(app_private.postal_code(site.postal_code) = v_postal
          and app_private.street_key(site.street) = v_street) as street_hit
      from public.client_sites site
      where site.client_id = client.id and site.organization_id is not distinct from p_organization_id
    ) sites
  ),
  matches as materialized (
    select hits.id, hits.name, array_remove(array[
      case when hits.number_hit then 'customer_number' end,
      case when hits.phone_hit then 'phone' end,
      case when hits.email_hit then 'email' end,
      case when hits.name_hit then 'name' end,
      case when hits.address_hit then 'address' end
    ], null) as reasons
    from hits
  )
  select matches.id, matches.name, matches.reasons
  from matches
  where cardinality(matches.reasons) > 0
  order by cardinality(matches.reasons) desc, matches.name, matches.id
  limit greatest(coalesce(p_limit, 0), 0);
end;
$$;
