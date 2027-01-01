-- An edit of an Einsatzort or an Ansprechpartner covers only what the person saw
-- (werk-flow/werkflow-planning#1540). The forms sent every field with the value it had when
-- the form opened, so a save put back what somebody else had changed in the meantime.
--
-- p_changes may now carry _expected: for each changed field the value the form opened with,
-- as update_client_request takes it (20271222120135). Both functions compare these values
-- under the row lock that the write keeps until it commits, and refuse with contact_changed or
-- site_changed when the row holds others. A row that already holds the new values is the same
-- save again, after its answer was lost: it succeeds and writes nothing, no history either.
-- The actor and the organization are checked before any answer about the row's values.
--
-- Locks: the customer (app_private.lock_client_for_master_write), then the row.
-- accept_site_access_proposal takes both in the same order, and a contact or site that loses
-- its primary mark is changed only by a holder of the customer lock.
--
-- Expand-only: a call without _expected writes as before, which the previous build, archiving
-- and restoring use. Security mode, search_path and grants stay.
--
-- Refusals: those of 20261130090001, and contact_changed, site_changed and invalid_input for
-- an _expected that does not name exactly the changed fields.

-- Whether two rows show the same in a form: null, empty and blank text are one value, and
-- blanks around a text do not count.
create function app_private.shows_same_values(p_row jsonb, p_other_row jsonb)
returns boolean
language sql
immutable
security invoker
set search_path to ''
as $$
  select not exists (
    select 1 from jsonb_each_text(p_row) field
    where coalesce(btrim(field.value, E' \t\r\n'), '')
      <> coalesce(btrim(p_other_row ->> field.key, E' \t\r\n'), '')
  );
$$;
revoke all on function app_private.shows_same_values(jsonb, jsonb) from public, anon, authenticated;
grant execute on function app_private.shows_same_values(jsonb, jsonb) to service_role;

create or replace function public.update_client_contact(
  p_actor_id uuid,
  p_organization_id uuid,
  p_contact_id uuid,
  p_changes jsonb
)
returns public.client_contacts
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_expected jsonb := p_changes -> '_expected';
  v_client_id uuid;
  v_contact public.client_contacts;
begin
  select contact.client_id into v_client_id from public.client_contacts contact
  where contact.id = p_contact_id and contact.organization_id = p_organization_id;
  if not found then
    raise exception 'contact_not_found';
  end if;
  perform app_private.lock_client_for_master_write(p_actor_id, p_organization_id, v_client_id);
  select * into v_contact from public.client_contacts contact
  where contact.id = p_contact_id and contact.organization_id = p_organization_id
  for no key update;
  if not found then
    raise exception 'contact_not_found';
  end if;

  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then
      raise exception 'invalid_input';
    end if;
    p_changes := p_changes - '_expected';
    if not (v_expected ?& array(select jsonb_object_keys(p_changes)))
      or not (p_changes ?& array(select jsonb_object_keys(v_expected))) then
      raise exception 'invalid_input';
    end if;
    if app_private.shows_same_values(
      to_jsonb(v_contact), to_jsonb(jsonb_populate_record(v_contact, p_changes))
    ) then
      return v_contact;
    end if;
    if not app_private.shows_same_values(
      to_jsonb(v_contact), to_jsonb(jsonb_populate_record(v_contact, v_expected))
    ) then
      raise exception 'contact_changed';
    end if;
  end if;

  update public.client_contacts contact set
    name = case when p_changes ? 'name' then p_changes ->> 'name' else contact.name end,
    role = case when p_changes ? 'role' then p_changes ->> 'role' else contact.role end,
    email = case when p_changes ? 'email' then p_changes ->> 'email' else contact.email end,
    phone = case when p_changes ? 'phone' then p_changes ->> 'phone' else contact.phone end,
    notes = case when p_changes ? 'notes' then p_changes ->> 'notes' else contact.notes end,
    site_id = case when p_changes ? 'site_id' then (p_changes ->> 'site_id')::uuid else contact.site_id end,
    site_role = case when p_changes ? 'site_role' then p_changes ->> 'site_role' else contact.site_role end,
    is_primary = case when p_changes ? 'is_primary'
      then (p_changes ->> 'is_primary')::boolean else contact.is_primary end,
    is_active = case when p_changes ? 'is_active'
      then (p_changes ->> 'is_active')::boolean else contact.is_active end
  where contact.id = p_contact_id and contact.organization_id = p_organization_id
  returning * into v_contact;
  return v_contact;
end;
$$;

create or replace function public.update_client_site(
  p_actor_id uuid,
  p_organization_id uuid,
  p_site_id uuid,
  p_changes jsonb
)
returns public.client_sites
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_expected jsonb := p_changes -> '_expected';
  v_client_id uuid;
  v_site public.client_sites;
begin
  select site.client_id into v_client_id from public.client_sites site
  where site.id = p_site_id and site.organization_id = p_organization_id;
  if not found then
    raise exception 'site_not_found';
  end if;
  perform app_private.lock_client_for_master_write(p_actor_id, p_organization_id, v_client_id);
  select * into v_site from public.client_sites site
  where site.id = p_site_id and site.organization_id = p_organization_id
  for no key update;
  if not found then
    raise exception 'site_not_found';
  end if;

  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then
      raise exception 'invalid_input';
    end if;
    p_changes := p_changes - '_expected';
    if not (v_expected ?& array(select jsonb_object_keys(p_changes)))
      or not (p_changes ?& array(select jsonb_object_keys(v_expected))) then
      raise exception 'invalid_input';
    end if;
    if app_private.shows_same_values(
      to_jsonb(v_site), to_jsonb(jsonb_populate_record(v_site, p_changes))
    ) then
      return v_site;
    end if;
    if not app_private.shows_same_values(
      to_jsonb(v_site), to_jsonb(jsonb_populate_record(v_site, v_expected))
    ) then
      raise exception 'site_changed';
    end if;
  end if;

  update public.client_sites site set
    name = case when p_changes ? 'name' then p_changes ->> 'name' else site.name end,
    street = case when p_changes ? 'street' then p_changes ->> 'street' else site.street end,
    postal_code = case when p_changes ? 'postal_code' then p_changes ->> 'postal_code' else site.postal_code end,
    city = case when p_changes ? 'city' then p_changes ->> 'city' else site.city end,
    source_number = case when p_changes ? 'source_number'
      then p_changes ->> 'source_number' else site.source_number end,
    access_notes = case when p_changes ? 'access_notes'
      then p_changes ->> 'access_notes' else site.access_notes end,
    notes = case when p_changes ? 'notes' then p_changes ->> 'notes' else site.notes end,
    primary_contact_id = case when p_changes ? 'primary_contact_id'
      then (p_changes ->> 'primary_contact_id')::uuid else site.primary_contact_id end,
    is_primary = case when p_changes ? 'is_primary'
      then (p_changes ->> 'is_primary')::boolean else site.is_primary end,
    is_active = case when p_changes ? 'is_active'
      then (p_changes ->> 'is_active')::boolean else site.is_active end
  where site.id = p_site_id and site.organization_id = p_organization_id
  returning * into v_site;
  return v_site;
end;
$$;
