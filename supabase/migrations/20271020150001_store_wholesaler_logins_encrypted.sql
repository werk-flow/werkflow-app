-- The login WerkFlow uses for a wholesaler's shop (IDS Connect) and price
-- service (Open Masterdata), per organization and wholesaler
-- (werk-flow/werkflow-planning#756). The server seals the password and the
-- optional client secret with AES-256-GCM before they reach this table
-- (lib/wholesaler-access/secret-box.ts); the database never sees a plain
-- secret and holds no key. User name and customer number stay plain: they
-- appear on every invoice of the wholesaler.
--
-- Server-only: RLS on without a policy, every grant revoked, and only
-- service_role reads and writes. No client role reads a row, not even an
-- Admin through the Data API.
create table public.inventory_supplier_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_id uuid not null,
  -- A key of lib/wholesaler-access/known-wholesalers.ts. The server calls only
  -- that list's addresses, so an Admin never types one.
  wholesaler_key text not null check (wholesaler_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  user_name text not null check (btrim(user_name) <> '' and char_length(user_name) <= 200),
  customer_number text check (
    customer_number is null or (btrim(customer_number) <> '' and char_length(customer_number) <= 100)
  ),
  password_ciphertext text not null check (char_length(password_ciphertext) <= 4000),
  password_key_version smallint not null check (password_key_version > 0),
  password_set_by uuid references auth.users (id) on delete set null,
  password_set_at timestamptz not null,
  client_secret_ciphertext text check (char_length(client_secret_ciphertext) <= 4000),
  client_secret_key_version smallint check (client_secret_key_version > 0),
  client_secret_set_by uuid references auth.users (id) on delete set null,
  client_secret_set_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (supplier_id, organization_id)
    references public.inventory_suppliers (id, organization_id) on delete cascade,
  unique (organization_id, wholesaler_key),
  unique (organization_id, supplier_id),
  check (
    (client_secret_ciphertext is null) = (client_secret_key_version is null)
    and (client_secret_ciphertext is null) = (client_secret_set_at is null)
  )
);

create index inventory_supplier_connections_supplier_idx
  on public.inventory_supplier_connections (supplier_id, organization_id);
create index inventory_supplier_connections_password_set_by_idx
  on public.inventory_supplier_connections (password_set_by);
create index inventory_supplier_connections_client_secret_set_by_idx
  on public.inventory_supplier_connections (client_secret_set_by);

alter table public.inventory_supplier_connections enable row level security;

revoke all on table public.inventory_supplier_connections from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.inventory_supplier_connections to service_role;

-- An Admin's save of one connection: the supplier it names (created with the
-- given id when new, so the server could seal against it first) and the
-- connection row change in one call. p_supplier_name is null for an existing
-- supplier. A null password ciphertext keeps the stored one; p_client_secret
-- is 'keep', 'set' or 'remove'. p_expected_connection_id and
-- p_expected_revision are the login and its updated_at the form showed, null
-- for none: a save from a form that saw another login, another revision of
-- it, or none, refuses, so a stale form never mixes its fields into another
-- Admin's newer login.
create function public.save_inventory_supplier_connection(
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
  -- A suspension writes only the access lifecycle, under this advisory lock
  -- (set_personnel_access_transition). Taken shared before the access check,
  -- it lets no suspension commit between the check and the login write; the
  -- share lock holds the Admin's membership until commit.
  perform pg_advisory_xact_lock_shared(hashtextextended(
    p_organization_id::text || ':p1-24-access:' || record.id::text, 0
  ))
  from public.employee_records record
  where record.organization_id = p_organization_id and record.user_id = p_actor_id;
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
    and member.role = 'admin'
    and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)
  for share;
  if not found then raise exception 'not_authorized'; end if;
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

revoke all on function public.save_inventory_supplier_connection(
  uuid, uuid, text, uuid, text, text, text, text, smallint, text, text, smallint, uuid, timestamptz
) from public, anon, authenticated;
grant execute on function public.save_inventory_supplier_connection(
  uuid, uuid, text, uuid, text, text, text, text, smallint, text, text, smallint, uuid, timestamptz
) to service_role;

-- The „Großhändler“ page's live signal. The connection rows have no client
-- access, so each change touches the organization's signal row, which Realtime
-- delivers to the organization's Admin and Büro; their open page reads the
-- route again. The signal carries no login data. A connection removed with its
-- organization signals nothing.
create table public.inventory_supplier_connection_signals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.inventory_supplier_connection_signals enable row level security;

create policy inventory_supplier_connection_signals_manager_select
  on public.inventory_supplier_connection_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));

revoke all on table public.inventory_supplier_connection_signals from public, anon, authenticated, service_role;
grant select on table public.inventory_supplier_connection_signals to authenticated, service_role;

create unique index inventory_supplier_connection_signals_replident_idx
  on public.inventory_supplier_connection_signals (id, organization_id);
alter table public.inventory_supplier_connection_signals
  replica identity using index inventory_supplier_connection_signals_replident_idx;
alter publication supabase_realtime add table public.inventory_supplier_connection_signals;
-- An organization's deletion skips the per-row notice (20270111100001).
create trigger emit_realtime_deletion after delete on public.inventory_supplier_connection_signals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

create function app_private.signal_inventory_supplier_connections()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_organization_id uuid := case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
begin
  insert into public.inventory_supplier_connection_signals (organization_id)
  select organization.id from public.organizations organization where organization.id = v_organization_id
  on conflict (organization_id) do update set updated_at = now();
  return null;
end;
$$;

revoke all on function app_private.signal_inventory_supplier_connections() from public, anon, authenticated, service_role;

create trigger inventory_supplier_connections_signal
  after insert or update or delete on public.inventory_supplier_connections
  for each row execute function app_private.signal_inventory_supplier_connections();
