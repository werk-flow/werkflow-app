-- Opening a wholesaler's shop through IDS Connect, and shop logins without a
-- password (werk-flow/werkflow-planning#904, part 2 of #736).
--
-- 1. A connection keeps a password only where the wholesaler needs one: WerkFlow
--    fills it into the shop's login, or the wholesaler's Open Masterdata service
--    logs in with it (lib/wholesaler-access/known-wholesalers.ts). Elsewhere the
--    shop asks on its own login page and WerkFlow keeps no password (owner,
--    Owner queue 7 and 10 on werk-flow/werkflow-planning#15). The password
--    columns turn nullable, paired by a check.
--    The release before this one reads every stored password as present and
--    throws on a row without one. Production offers only wholesalers that need
--    a password until that release can no longer run or be rolled back to
--    (lib/wholesaler-access/known-wholesalers.test.ts), so neither build meets
--    such a row there; only DEV's made-up wholesalers store one.
-- 2. save_wholesaler_connection is the save the server calls from now on. It
--    takes whether the wholesaler needs a password, which only the server's list
--    knows: without need it stores none and clears one stored before; with need,
--    a connection with no stored password refuses a save that sends none.
--    save_inventory_supplier_connection stays for the release before this one,
--    which still calls it; a migration after that release drops it.
-- 3. open_ids_basket writes the offen row of one shop opening, which
--    receive_ids_basket (20271204110004) later claims. The route handler
--    app/api/ids/shop/route.ts has checked the session, the role and the input;
--    the function checks again, in one call, that the opener is Admin or Büro
--    with effective access, that the wholesaler's connection exists and belongs
--    to the supplier the server read, and that the target is the organization's
--    and neither cancelled nor an inactive Lager. Only the token's SHA-256 is
--    stored; the row expires 45 minutes after opening.

alter table public.inventory_supplier_connections
  alter column password_ciphertext drop not null,
  alter column password_key_version drop not null,
  alter column password_set_at drop not null;
-- @destructive: after release d05d195e55bb41cbcc9e262024b4b86cdd868ea0: that build writes ciphertext, key version and time of a password together, so the pairing refuses none of its writes
alter table public.inventory_supplier_connections
  add constraint inventory_supplier_connections_password_pairing check (
    (password_ciphertext is null) = (password_key_version is null)
    and (password_ciphertext is null) = (password_set_at is null)
  ) not valid;

-- An Admin's save of one connection, as save_inventory_supplier_connection
-- (20271020150001) does it, plus p_password_required. With it false a
-- password ciphertext is refused and the row keeps no password; with it true a
-- new connection, or a stored one without a password, needs one
-- (password_required). A null ciphertext keeps a stored password.
create function public.save_wholesaler_connection(
  p_organization_id uuid,
  p_actor_id uuid,
  p_wholesaler_key text,
  p_supplier_id uuid,
  p_supplier_name text,
  p_user_name text,
  p_customer_number text,
  p_password_required boolean,
  p_password_ciphertext text,
  p_password_key_version smallint,
  p_client_secret text,
  p_client_secret_ciphertext text,
  p_client_secret_key_version smallint,
  p_expected_connection_id uuid,
  p_expected_revision timestamptz
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_existing public.inventory_supplier_connections%rowtype;
begin
  -- Serializes saves per organization, as the previous save does.
  perform 1 from public.organizations organization
  where organization.id = p_organization_id for no key update;
  if not found then raise exception 'org_not_found'; end if;
  -- The Admin's effective membership, held until commit.
  perform app_private.lock_member_actor(p_organization_id, p_actor_id, array['admin']::public.org_role[]);
  if p_password_required is null
    or (not p_password_required and p_password_ciphertext is not null)
    or p_client_secret is null or p_client_secret not in ('keep', 'set', 'remove')
    or (p_client_secret = 'set') <> (p_client_secret_ciphertext is not null)
    or (p_client_secret_ciphertext is null) <> (p_client_secret_key_version is null)
    or (p_password_ciphertext is null) <> (p_password_key_version is null) then
    raise exception 'invalid_input';
  end if;

  select * into v_existing from public.inventory_supplier_connections connection
  where connection.organization_id = p_organization_id and connection.wholesaler_key = p_wholesaler_key
  for update;
  if v_existing.id is distinct from p_expected_connection_id
    or v_existing.updated_at is distinct from p_expected_revision then
    raise exception 'connection_changed';
  end if;

  if found then
    -- The ciphertexts are bound to the supplier, so a connection keeps it.
    if v_existing.supplier_id <> p_supplier_id or p_supplier_name is not null then
      raise exception 'supplier_fixed';
    end if;
    if p_password_required and p_password_ciphertext is null and v_existing.password_ciphertext is null then
      raise exception 'password_required';
    end if;
    update public.inventory_supplier_connections connection set
      user_name = p_user_name,
      customer_number = p_customer_number,
      password_ciphertext = case when p_password_required
        then coalesce(p_password_ciphertext, connection.password_ciphertext) end,
      password_key_version = case when p_password_required
        then coalesce(p_password_key_version, connection.password_key_version) end,
      password_set_by = case
        when not p_password_required then null
        when p_password_ciphertext is null then connection.password_set_by
        else p_actor_id end,
      password_set_at = case
        when not p_password_required then null
        when p_password_ciphertext is null then connection.password_set_at
        else now() end,
      client_secret_ciphertext = case p_client_secret
        when 'keep' then connection.client_secret_ciphertext when 'set' then p_client_secret_ciphertext end,
      client_secret_key_version = case p_client_secret
        when 'keep' then connection.client_secret_key_version when 'set' then p_client_secret_key_version end,
      client_secret_set_by = case p_client_secret
        when 'keep' then connection.client_secret_set_by when 'set' then p_actor_id end,
      client_secret_set_at = case p_client_secret
        when 'keep' then connection.client_secret_set_at when 'set' then now() end,
      updated_at = now()
    where connection.id = v_existing.id;
    return;
  end if;

  if p_client_secret = 'remove' then raise exception 'invalid_input'; end if;
  if p_password_required and p_password_ciphertext is null then raise exception 'password_required'; end if;
  if p_supplier_name is not null then
    begin
      insert into public.inventory_suppliers (id, organization_id, name)
      values (p_supplier_id, p_organization_id, btrim(p_supplier_name));
    exception
      when unique_violation then raise exception 'supplier_exists';
    end;
  end if;
  begin
    insert into public.inventory_supplier_connections (
      organization_id, supplier_id, wholesaler_key, user_name, customer_number,
      password_ciphertext, password_key_version, password_set_by, password_set_at,
      client_secret_ciphertext, client_secret_key_version, client_secret_set_by, client_secret_set_at
    ) values (
      p_organization_id, p_supplier_id, p_wholesaler_key, p_user_name, p_customer_number,
      p_password_ciphertext, p_password_key_version,
      case when p_password_ciphertext is not null then p_actor_id end,
      case when p_password_ciphertext is not null then now() end,
      p_client_secret_ciphertext, p_client_secret_key_version,
      case when p_client_secret = 'set' then p_actor_id end,
      case when p_client_secret = 'set' then now() end
    );
  exception
    when unique_violation then raise exception 'supplier_connected';
    when foreign_key_violation then raise exception 'supplier_not_found';
  end;
end;
$$;

revoke all on function public.save_wholesaler_connection(
  uuid, uuid, text, uuid, text, text, text, boolean, text, smallint, text, text, smallint, uuid, timestamptz
) from public, anon, authenticated;
grant execute on function public.save_wholesaler_connection(
  uuid, uuid, text, uuid, text, text, text, boolean, text, smallint, text, text, smallint, uuid, timestamptz
) to service_role;

-- One shop opening; see point 3 above. Exactly one of p_job_id, p_project_id
-- and p_location_id names the target. p_token_hash is the SHA-256 hex of the
-- return address's token. Answers the basket's id. Refusals: invalid_input,
-- not_authorized, not_connected (no connection of the wholesaler),
-- supplier_changed (the connection belongs to another supplier than the
-- server read), job_not_found, project_not_found, location_not_found,
-- work_cancelled.
create function public.open_ids_basket(
  p_organization_id uuid,
  p_actor_id uuid,
  p_wholesaler_key text,
  p_supplier_id uuid,
  p_job_id uuid,
  p_project_id uuid,
  p_location_id uuid,
  p_token_hash text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.org_role;
  v_connection_supplier uuid;
  v_job_state public.work_execution_state;
  v_basket_id uuid;
begin
  if p_organization_id is null or p_actor_id is null or p_supplier_id is null
    or p_wholesaler_key is null or p_wholesaler_key !~ '^[a-z0-9][a-z0-9-]{0,39}$'
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or num_nonnulls(p_job_id, p_project_id, p_location_id) <> 1 then
    raise exception 'invalid_input';
  end if;

  -- The opener is an effective Admin or Büro member, held until commit. Run as
  -- the owner, it asks the predicate itself, never a service_role step.
  v_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  if v_role is null or v_role not in ('admin', 'buero') then raise exception 'not_authorized'; end if;

  select connection.supplier_id into v_connection_supplier
  from public.inventory_supplier_connections connection
  where connection.organization_id = p_organization_id and connection.wholesaler_key = p_wholesaler_key
  for share;
  if not found then raise exception 'not_connected'; end if;
  if v_connection_supplier <> p_supplier_id then raise exception 'supplier_changed'; end if;

  if p_job_id is not null then
    select job.execution_state into v_job_state from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id for share;
    if not found then raise exception 'job_not_found'; end if;
    if v_job_state is not distinct from 'cancelled' then raise exception 'work_cancelled'; end if;
  elsif p_project_id is not null then
    perform 1 from public.projects project
    where project.id = p_project_id and project.organization_id = p_organization_id for share;
    if not found then raise exception 'project_not_found'; end if;
    -- Without an override the project's state follows its jobs, so a project whose every job is
    -- cancelled is cancelled too, as a goods receipt reads it.
    if app_private.resolve_project_execution_state(p_project_id) = 'cancelled' then
      raise exception 'work_cancelled';
    end if;
  else
    perform 1 from public.inventory_locations location
    where location.id = p_location_id and location.organization_id = p_organization_id
      and location.is_active
    for share;
    if not found then raise exception 'location_not_found'; end if;
  end if;

  insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id,
    job_id, project_id, location_id, opened_by, token_hash, expires_at)
  values (p_organization_id, p_wholesaler_key, p_supplier_id,
    p_job_id, p_project_id, p_location_id, p_actor_id, p_token_hash, now() + interval '45 minutes')
  returning id into v_basket_id;
  return v_basket_id;
end;
$$;

revoke all on function public.open_ids_basket(uuid, uuid, text, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.open_ids_basket(uuid, uuid, text, uuid, uuid, uuid, uuid, text) to service_role;
