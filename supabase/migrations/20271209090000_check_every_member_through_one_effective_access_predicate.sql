-- One predicate decides whether a person is an effective member
-- (werk-flow/werkflow-planning#813). A suspended or ended member keeps their
-- organization_members row and its role, so a check that reads only the row
-- admits them, and a check that reads the access state without the access
-- lifecycle's lock lets a suspension commit between the check and the write.
-- app_private.effective_member_role reads both and holds both until commit;
-- lib/conventions/effective-member-checks.test.ts refuses a new function that
-- reads organization_members without it.
--
-- The guards below keep their signatures, refusals and callers; each now asks
-- the predicate. Owner-run guards call it directly. Guards a service_role
-- caller runs call app_private.lock_member_actor, which runs it as its owner.

-- The member's role in the organization while their access is in effect
-- (app_private.p1_24_has_effective_access), or null: no member, or one
-- suspended, ended or not yet started. Until commit nothing it saw changes:
-- the access lifecycle's advisory lock, taken shared, holds off a suspension,
-- which takes it exclusively (public.set_personnel_access_transition), and the
-- share lock on the membership row holds off a removal and a role change.
-- A suspension then writes the person's lifecycle and history rows, so a
-- caller asks before it locks the person's employee record or the
-- organization row `for update`. Runs as its caller's owner; no role executes
-- it.
create function app_private.effective_member_role(p_organization_id uuid, p_user_id uuid)
returns public.org_role
language plpgsql
volatile
security invoker
set search_path to ''
as $$
declare
  v_role public.org_role;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(
    p_organization_id::text || ':p1-24-access:' || record.id::text, 0
  ))
  from public.employee_records record
  where record.organization_id = p_organization_id and record.user_id = p_user_id;
  select member.role into v_role
  from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_user_id
  for share;
  -- Its own statement, after the row lock: a wait for the lock ends with a
  -- fresh snapshot, and the clock at this check decides a due scheduled step,
  -- as a transition applies one.
  if v_role is null
    or not app_private.p1_24_has_effective_access(p_organization_id, p_user_id, clock_timestamp())
  then
    return null;
  end if;
  return v_role;
end;
$$;
revoke all on function app_private.effective_member_role(uuid, uuid)
  from public, anon, authenticated, service_role;

-- The actor is an effective member with one of p_roles, as
-- app_private.effective_member_role decides and holds until commit; returns
-- the role or raises not_authorized. For a function service_role runs, which
-- may not run the predicate itself.
create function app_private.lock_member_actor(
  p_organization_id uuid,
  p_actor_id uuid,
  p_roles public.org_role[]
)
returns public.org_role
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_role public.org_role := app_private.effective_member_role(p_organization_id, p_actor_id);
begin
  if v_role is null or not coalesce(v_role = any (p_roles), false) then
    raise exception 'not_authorized';
  end if;
  return v_role;
end;
$$;
revoke all on function app_private.lock_member_actor(uuid, uuid, public.org_role[])
  from public, anon, authenticated;
grant execute on function app_private.lock_member_actor(uuid, uuid, public.org_role[]) to service_role;

-- As in 20261210130000_keep_offers_for_the_right_customer_and_recipient.sql:
-- the actor is an effective Admin or Büro member until commit.
create or replace function app_private.lock_office_actor(p_organization_id uuid, p_actor_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  perform app_private.lock_member_actor(
    p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[]
  );
end;
$$;

-- As in 20261203090000_keep_one_company_document_profile.sql: the actor is an
-- effective Admin or Büro member until commit. Creates the organization's
-- empty profile when it has none and returns it locked.
create or replace function app_private.lock_company_document_profile(p_organization_id uuid, p_actor_id uuid)
returns public.company_document_profiles
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_profile public.company_document_profiles;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);

  insert into public.company_document_profiles (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  select * into strict v_profile from public.company_document_profiles profile
  where profile.organization_id = p_organization_id
  for update;
  return v_profile;
end;
$$;

-- As in 20261219113105_plan_and_hand_over_on_call_shifts.sql: the actor is an
-- effective Admin or Büro member until commit.
create or replace function app_private.require_on_call_planner(p_organization_id uuid, p_actor_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  perform app_private.lock_member_actor(
    p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[]
  );
end;
$$;

-- As in 20261130090001_archive_customers_and_keep_master_data_history.sql:
-- locks the customer and the actor's effective Admin or Büro membership, and
-- names the actor for the history trigger. Refusals: invalid_input,
-- client_not_found, not_authorized.
create or replace function app_private.lock_client_for_master_write(
  p_actor_id uuid,
  p_organization_id uuid,
  p_client_id uuid
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if p_actor_id is null or p_organization_id is null or p_client_id is null then
    raise exception 'invalid_input';
  end if;
  perform 1 from public.clients client
  where client.id = p_client_id and client.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'client_not_found';
  end if;
  perform app_private.lock_member_actor(
    p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[]
  );
  perform set_config('app.client_actor_id', p_actor_id::text, true);
end;
$$;

-- As in 20260810052326_add_p1_10_customer_relationships.sql, now for an
-- effective manager only, held until commit, with an empty search path.
create or replace function app_private.assert_p1_10_manager(p_organization_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_user_id) not in ('admin', 'buero'), true) then
    raise exception 'P1-10 actor is not an active manager in the organization';
  end if;
end;
$$;

-- As in 20261004180000_write_qualification_history_with_its_change.sql: the
-- actor holds one of the roles with access in effect until commit.
create or replace function app_private.lock_qualification_actor(
  p_organization_id uuid,
  p_actor_id uuid,
  p_roles public.org_role[]
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_role public.org_role := app_private.effective_member_role(p_organization_id, p_actor_id);
begin
  if v_role is null or not coalesce(v_role = any (p_roles), false) then
    raise exception 'not_authorized';
  end if;
end;
$$;

-- As in 20261004180200_write_vacation_history_with_its_change.sql: the actor
-- is an effective member until commit.
create or replace function app_private.lock_vacation_actor(p_organization_id uuid, p_actor_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'not_a_member';
  end if;
end;
$$;

-- As in 20261004180100_write_sickness_history_with_its_change.sql: the actor
-- is an effective member until commit and may write the report of the
-- employee record: their own, or any as Admin or Büro. With p_manager_only
-- only Admin and Büro may. Returns whether the record is the actor's own.
create or replace function app_private.lock_sickness_actor(
  p_organization_id uuid,
  p_actor_id uuid,
  p_employee_record_id uuid,
  p_manager_only boolean
)
returns boolean
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_role public.org_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  v_own boolean;
begin
  if v_role is null then raise exception 'not_authorized'; end if;
  v_own := exists (
    select 1 from public.employee_records record
    where record.organization_id = p_organization_id
      and record.id = p_employee_record_id
      and record.user_id = p_actor_id
  );
  if v_role not in ('admin', 'buero') and (p_manager_only or not v_own) then
    raise exception 'not_authorized';
  end if;
  return v_own;
end;
$$;

-- As in 20261004170400_write_request_history_with_its_change.sql: the actor
-- is an effective Admin or Büro member until commit.
create or replace function app_private.lock_request_manager(p_organization_id uuid, p_actor_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
end;
$$;

-- As in 20261004151000_save_inventory_items_atomically.sql: the actor is an
-- effective Admin or Büro member until commit.
create or replace function app_private.lock_inventory_manager(p_organization_id uuid, p_actor_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
end;
$$;

-- As in 20261004180300_write_attention_read_markers_with_their_events.sql:
-- the actor's role while they are an effective member, held until commit.
create or replace function app_private.lock_attention_reader(p_organization_id uuid, p_actor_id uuid)
returns text
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_role public.org_role := app_private.effective_member_role(p_organization_id, p_actor_id);
begin
  if v_role is null then raise exception 'not_authorized'; end if;
  return v_role::text;
end;
$$;

-- As in 20271021090001_claim_each_write_attempt_once.sql, with the actor an
-- effective member, whatever the caller checked before.
create or replace function app_private.claim_write_attempt(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_operation text,
  p_request jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_claim app_private.write_attempts;
begin
  if p_organization_id is null or p_actor_id is null or p_attempt_key is null
    or lower(coalesce(p_operation, '')) !~ '^[a-z_][a-z0-9_]*$' or p_request is null
  then
    raise exception 'invalid_input';
  end if;
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'not_authorized';
  end if;
  -- jsonb keeps one spelling of a request: key order and whitespace do not change the hash.
  v_hash := encode(extensions.digest(p_request::text, 'sha256'), 'hex');
  insert into app_private.write_attempts (organization_id, attempt_key, operation, actor_id, request_hash)
  values (p_organization_id, p_attempt_key, lower(p_operation), p_actor_id, v_hash)
  on conflict (organization_id, attempt_key) do nothing;
  if found then return true; end if;
  select * into v_claim from app_private.write_attempts claim
  where claim.organization_id = p_organization_id and claim.attempt_key = p_attempt_key;
  if v_claim.operation is distinct from lower(p_operation) or v_claim.actor_id is distinct from p_actor_id
    or v_claim.request_hash is distinct from v_hash
  then
    raise exception 'attempt_changed';
  end if;
  return false;
end;
$$;

-- As in 20271020150001_store_wholesaler_logins_encrypted.sql, with the
-- Admin checked through app_private.lock_member_actor.
create or replace function public.save_inventory_supplier_connection(
  p_organization_id uuid,
  p_actor_id uuid,
  p_wholesaler_key text,
  p_supplier_id uuid,
  p_supplier_name text,
  p_user_name text,
  p_customer_number text,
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
  -- Serializes saves per organization. No key update, so a suspension's
  -- foreign-key check on the organization (key share) never waits for it while
  -- this save waits for the suspension's advisory lock below.
  perform 1 from public.organizations organization
  where organization.id = p_organization_id for no key update;
  if not found then raise exception 'org_not_found'; end if;
  -- The Admin's effective membership, held until commit.
  perform app_private.lock_member_actor(p_organization_id, p_actor_id, array['admin']::public.org_role[]);
  if p_client_secret is null or p_client_secret not in ('keep', 'set', 'remove')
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
    update public.inventory_supplier_connections connection set
      user_name = p_user_name,
      customer_number = p_customer_number,
      password_ciphertext = coalesce(p_password_ciphertext, connection.password_ciphertext),
      password_key_version = coalesce(p_password_key_version, connection.password_key_version),
      password_set_by = case when p_password_ciphertext is null then connection.password_set_by else p_actor_id end,
      password_set_at = case when p_password_ciphertext is null then connection.password_set_at else now() end,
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

  if p_password_ciphertext is null or p_client_secret = 'remove' then
    raise exception 'invalid_input';
  end if;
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
      p_password_ciphertext, p_password_key_version, p_actor_id, now(),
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

