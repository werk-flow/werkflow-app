-- As in the edit functions, lock the customer, then the membership.
-- service_role can execute lock_client_for_master_write, so a definer entry
-- must take these locks directly (security.md, "Add a privileged function").
create function public.create_client_contact_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_values jsonb
)
returns public.client_contacts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact public.client_contacts;
begin
  if p_organization_id is null or p_actor_id is null or p_client_id is null
    or p_attempt_key is null or jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'invalid_input';
  end if;
  perform 1 from public.clients client
  where client.id = p_client_id and client.organization_id = p_organization_id
  for update;
  if not found then raise exception 'client_not_found'; end if;
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);
  perform pg_catalog.set_config('app.client_actor_id', p_actor_id::text, true);

  if not app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_attempt_key, 'create_client_contact_once',
    jsonb_build_object('client_id', p_client_id, 'values', p_values)
  ) then
    select * into v_contact from public.client_contacts
    where organization_id = p_organization_id and client_id = p_client_id and id = p_attempt_key
    for share;
    if not found then raise exception 'contact_not_found'; end if;
  else
    insert into public.client_contacts (
      id, organization_id, client_id, created_by, name, role, email, phone, notes, site_id, site_role, is_primary
    ) values (
      p_attempt_key, p_organization_id, p_client_id, p_actor_id,
      p_values->>'name', p_values->>'role', p_values->>'email', p_values->>'phone', p_values->>'notes',
      (p_values->>'site_id')::uuid, p_values->>'site_role', coalesce((p_values->>'is_primary')::boolean, false)
    ) returning * into v_contact;
  end if;

  -- A scheduled suspension can fall due while either path waits.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_contact;
end;
$$;

revoke all on function public.create_client_contact_once(uuid, uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_client_contact_once(uuid, uuid, uuid, uuid, jsonb)
  to service_role;

create function public.create_client_site_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_values jsonb
)
returns public.client_sites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site public.client_sites;
begin
  if p_organization_id is null or p_actor_id is null or p_client_id is null
    or p_attempt_key is null or jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'invalid_input';
  end if;
  perform 1 from public.clients client
  where client.id = p_client_id and client.organization_id = p_organization_id
  for update;
  if not found then raise exception 'client_not_found'; end if;
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);
  perform pg_catalog.set_config('app.client_actor_id', p_actor_id::text, true);

  if not app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_attempt_key, 'create_client_site_once',
    jsonb_build_object('client_id', p_client_id, 'values', p_values)
  ) then
    select * into v_site from public.client_sites
    where organization_id = p_organization_id and client_id = p_client_id and id = p_attempt_key
    for share;
    if not found then raise exception 'site_not_found'; end if;
  else
    insert into public.client_sites (
      id, organization_id, client_id, created_by, name, street, postal_code, city, source_number,
      access_notes, notes, primary_contact_id, is_primary
    ) values (
      p_attempt_key, p_organization_id, p_client_id, p_actor_id,
      p_values->>'name', p_values->>'street', p_values->>'postal_code', p_values->>'city',
      p_values->>'source_number', p_values->>'access_notes', p_values->>'notes',
      (p_values->>'primary_contact_id')::uuid, coalesce((p_values->>'is_primary')::boolean, false)
    ) returning * into v_site;
  end if;

  -- A scheduled suspension can fall due while either path waits.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_site;
end;
$$;

revoke all on function public.create_client_site_once(uuid, uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_client_site_once(uuid, uuid, uuid, uuid, jsonb)
  to service_role;
