-- A former member deletes their own WerkFlow login
-- (werk-flow/werkflow-planning#347, docs/features/employee-management.md,
-- "Removal and account deletion"). The company's records point at the person,
-- so Auth soft-deletes the login: it keeps the row under its id and replaces
-- the address with a hash. This migration adds what Auth does not do: the rule
-- who may, the erasure of the personal rows, that the login never comes back,
-- and the list of deletions the nightly run still has to finish.
--
-- One row serializes it all: Auth's UPDATE locks the person's row in
-- auth.users, and everything that could give the login access again asks for
-- the same row first (app_private.lock_login_is_deleted). Whoever is second
-- sees what the first one committed.

alter table public.profiles add column login_deleted_at timestamptz;
comment on column public.profiles.login_deleted_at is
  'When the person deleted their login. The row stays for the name on the company''s records.';
-- Auth writes the hash of the address through on_auth_user_email_updated; it
-- must never stay here, in whatever order the triggers run.
-- @destructive: after release 01b1eca4a: that release never writes the new column, whose null the check admits
alter table public.profiles add constraint profiles_deleted_login_has_no_contact
  check (login_deleted_at is null or (email is null and avatar_path is null)) not valid;

-- Whether a login may be deleted, and how. `keep_record`: a personnel record
-- points at the person, so the login is emptied and its row stays. `erase`:
-- nothing does, so the row can go after it was emptied.
create function public.read_login_deletion_rule(p_user_id uuid)
returns text
language sql
stable
security invoker
set search_path to ''
as $$
  select case
    when exists (select 1 from public.organizations organization where organization.admin_id = p_user_id)
      then 'owns_organization'
    when exists (
      select 1 from public.organization_members member
      where member.user_id = p_user_id
        -- Neither `ended` nor `not_configured` gives access or opens it by time.
        -- Every other state refuses, also one the type gains later.
        and app_private.p1_24_effective_access_state(member.organization_id, p_user_id)
          = any (array_remove(array_remove(enum_range(null::public.personnel_access_state),
            'ended'), 'not_configured'))
    ) then 'has_access'
    -- A removed member has no membership, and the Admin can still plan their return.
    when exists (
      select 1 from public.employee_records record
      join public.personnel_access_lifecycles lifecycle on lifecycle.employee_record_id = record.id
      where record.user_id = p_user_id and lifecycle.scheduled_state = 'active'
    ) then 'has_access'
    when exists (select 1 from public.employee_records record where record.user_id = p_user_id)
      then 'keep_record'
    else 'erase'
  end;
$$;
revoke all on function public.read_login_deletion_rule(uuid) from public, anon, authenticated;
grant execute on function public.read_login_deletion_rule(uuid) to service_role;

-- Waits for a deletion under way, and holds one off until this transaction ends.
create function app_private.lock_login_is_deleted(p_user_id uuid)
returns boolean
language sql
volatile
security definer
set search_path to ''
as $$
  select login.deleted_at is not null from auth.users login where login.id = p_user_id for share;
$$;
revoke all on function app_private.lock_login_is_deleted(uuid) from public, anon, authenticated, service_role;

create function app_private.erase_deleted_login()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_rule text;
begin
  -- The row lock of the update that fired this holds off every new access.
  v_rule := public.read_login_deletion_rule(new.id);
  if v_rule not in ('keep_record', 'erase') then
    raise exception 'login_deletion_refused' using detail = v_rule;
  end if;

  -- The app ends what Stripe bills before it asks for the deletion. A payment
  -- recorded since then refuses it, and the retry ends that one too. Whoever
  -- needs both rows locks the login first, so this wait ends.
  perform 1 from public.werkflow_subscriptions where reserved_by = new.id for update;
  if exists (
    select 1 from public.werkflow_subscriptions
    where reserved_by = new.id and linked_at is null and runs_subscription
  ) then
    raise exception 'login_deletion_refused' using detail = 'runs_subscription';
  end if;

  delete from public.organization_user_preferences where user_id = new.id;
  delete from public.organization_join_attempts where user_id = new.id;
  delete from public.organization_join_requests where user_id = new.id;
  delete from public.account_deletion_requests where user_id = new.id;
  delete from public.email_change_challenges where user_id = new.id;
  delete from app_private.email_change_send_windows where user_id = new.id;
  delete from public.attention_read_states where user_id = new.id;
  delete from public.attention_events where user_id = new.id;
  delete from public.problem_report_signals where user_id = new.id;
  delete from public.field_sync_refusals where user_id = new.id;
  delete from public.subscriptions where user_id = new.id;
  -- Outside the retention run a report goes only with its reporter's account:
  -- this is that case, though the profile stays.
  perform pg_catalog.set_config('app.problem_report_retention', 'on', true);
  delete from public.problem_reports where reporter_id = new.id;
  perform pg_catalog.set_config('app.problem_report_retention', '', true);
  -- The chats take their items, sent files and approvals along. What a run
  -- cost stays with the company, without the person.
  delete from public.ai_thread_files where user_id = new.id;
  delete from public.ai_memory_proposals where proposed_by = new.id;
  delete from public.ai_memories where user_id = new.id;
  delete from public.ai_threads where user_id = new.id;
  update public.ai_runs set user_id = null where user_id = new.id;
  -- Without its person a reservation takes no late subscription: billing refunds and cancels it.
  update public.werkflow_subscriptions set reserved_by = null where reserved_by = new.id;

  update public.profiles set
    email = null,
    avatar_path = null,
    login_deleted_at = new.deleted_at
  where id = new.id;
  return null;
end;
$$;
revoke all on function app_private.erase_deleted_login() from public, anon, authenticated, service_role;

-- Inside Auth's own transaction: an error here takes the soft deletion back.
-- By name it runs after on_auth_user_email_updated.
create trigger on_auth_user_soft_deleted
  after update of deleted_at on auth.users
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function app_private.erase_deleted_login();

-- Auth's own log names a person by id as the one who acted, or in `traits` as
-- the one an Admin invited, changed or deleted; every entry with an address
-- carries such an id. Both ways of deletion come through here: Auth logs a
-- deletion, address included, before it runs it. The table is Auth's, so it
-- may be missing and gets no index from us.
create function app_private.erase_auth_log_of_login()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if pg_catalog.to_regclass('auth.audit_log_entries') is not null then
    delete from auth.audit_log_entries
    where payload ->> 'actor_id' = old.id::text or payload -> 'traits' ->> 'user_id' = old.id::text;
  end if;
  return null;
end;
$$;
revoke all on function app_private.erase_auth_log_of_login() from public, anon, authenticated, service_role;
-- Also on a repeat: a second request that read the login before the first one
-- deleted it logs the address again and then writes deleted_at once more.
create trigger on_auth_user_soft_deleted_log
  after update of deleted_at on auth.users
  for each row
  when (new.deleted_at is not null)
  execute function app_private.erase_auth_log_of_login();
create trigger on_auth_user_deleted_log
  after delete on auth.users
  for each row
  execute function app_private.erase_auth_log_of_login();

-- A deleted login gets no membership, no access and no reserved subscription again.
create function app_private.refuse_membership_of_deleted_login()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if app_private.lock_login_is_deleted(new.user_id) then raise exception 'login_deleted'; end if;
  return new;
end;
$$;
revoke all on function app_private.refuse_membership_of_deleted_login()
  from public, anon, authenticated, service_role;
create trigger organization_members_refuse_deleted_login
  before insert on public.organization_members
  for each row execute function app_private.refuse_membership_of_deleted_login();

create function app_private.refuse_access_of_deleted_login()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if app_private.lock_login_is_deleted((
    select record.user_id from public.employee_records record where record.id = new.employee_record_id
  )) then raise exception 'membership_required'; end if;
  return new;
end;
$$;
revoke all on function app_private.refuse_access_of_deleted_login()
  from public, anon, authenticated, service_role;
create trigger personnel_access_lifecycles_refuse_deleted_login
  before insert or update on public.personnel_access_lifecycles
  for each row
  when (new.state in ('active', 'scheduled') or new.scheduled_state = 'active')
  execute function app_private.refuse_access_of_deleted_login();

-- A Checkout that was opened just before the deletion must not reserve after it.
create function app_private.refuse_reservation_of_deleted_login()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if app_private.lock_login_is_deleted(new.reserved_by) then raise exception 'login_deleted'; end if;
  return new;
end;
$$;
revoke all on function app_private.refuse_reservation_of_deleted_login()
  from public, anon, authenticated, service_role;
create trigger werkflow_subscriptions_refuse_deleted_login
  before insert or update of reserved_by on public.werkflow_subscriptions
  for each row
  when (new.reserved_by is not null)
  execute function app_private.refuse_reservation_of_deleted_login();

-- As 20261218100003, with one change: it locks the login before the
-- reservation, as the deletion does. Its membership asks for the login anyway,
-- and in the other order the two could wait for each other.
create or replace function public.create_organization_from_subscription(
  p_admin_id uuid,
  p_name text,
  p_unique_code text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row public.werkflow_subscriptions;
begin
  perform app_private.lock_login_is_deleted(p_admin_id);
  select * into v_row from public.werkflow_subscriptions subscription
  where subscription.reserved_by = p_admin_id
    and subscription.linked_at is null
  for update;
  if not found or not v_row.holds_subscription then
    raise exception 'subscription_required';
  end if;

  perform public.create_organization_with_id(v_row.organization_id, p_admin_id, p_name, p_unique_code);
  update public.werkflow_subscriptions subscription
  set linked_at = now(), updated_at = now()
  where subscription.organization_id = v_row.organization_id;
  return v_row.organization_id;
end;
$$;

-- What a soft deletion leaves for afterwards: the pictures, which only
-- Storage's own API removes, and the emptied login with its name once no
-- personnel record needs it. The action finishes both at once; the nightly run
-- (lib/auth/account-erasure.ts) finishes what failed, an upload that landed
-- during the deletion, and a login whose last personnel record went later.
create function public.list_unfinished_login_deletions(p_limit integer)
returns setof uuid
language sql
stable
security invoker
set search_path to ''
as $$
  select profile.id from public.profiles profile
  where profile.login_deleted_at is not null and (
    not exists (select 1 from public.employee_records record where record.user_id = profile.id)
    or exists (
      select 1 from storage.objects object
      where object.bucket_id = 'profile-avatars' and split_part(object.name, '/', 1) = profile.id::text
    )
  )
  order by profile.login_deleted_at
  limit greatest(p_limit, 0);
$$;
revoke all on function public.list_unfinished_login_deletions(integer) from public, anon, authenticated;
grant execute on function public.list_unfinished_login_deletions(integer) to service_role;

-- An access token outlives its login until it expires, and PostgREST and
-- Storage check only its signature. The profile's own column decides for its
-- row, so an edit that waited for the deletion sees it too.
create policy "A deleted login changes no profile" on public.profiles
  as restrictive for update to authenticated
  using (login_deleted_at is null);

-- An upload has no such row, so it asks whether the login still exists.
create function app_private.caller_login_is_live()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from auth.users login where login.id = (select auth.uid()) and login.deleted_at is null
  );
$$;
revoke all on function app_private.caller_login_is_live() from public, anon;
grant execute on function app_private.caller_login_is_live() to authenticated;

create policy "A deleted login uploads no file" on storage.objects
  as restrictive for insert to authenticated
  with check ((select app_private.caller_login_is_live()));

-- The member list read the address from Auth, where a deleted login holds a hash.
CREATE OR REPLACE FUNCTION app_private.get_org_members_for_user(p_org_id uuid, p_user_id uuid)
 RETURNS TABLE(user_id uuid, first_name text, last_name text, email text, role org_role, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
begin
  if p_user_id is null or not exists (
    select 1
    from public.organization_members om
    where om.user_id = p_user_id
      and om.organization_id = p_org_id
  ) then
    raise exception 'not_authorized';
  end if;

  return query
    select m.user_id,
           coalesce(p.first_name, '')::text,
           coalesce(p.last_name, '')::text,
           case when u.deleted_at is null then u.email::text else '' end,
           m.role,
           m.joined_at
    from public.organization_members m
    left join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    where m.organization_id = p_org_id
    order by
      case m.role
        when 'admin' then 1
        when 'buero' then 2
        when 'employee' then 3
        else 4
      end,
      coalesce(p.last_name, '') asc,
      coalesce(p.first_name, '') asc;
end;
$$;

-- The ledger guard learns the one deletion of attention_events that is allowed.
CREATE OR REPLACE FUNCTION app_private.guard_event_ledger_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  foreign_key record;
  old_payload jsonb := to_jsonb(old);
  new_payload jsonb;
  parent_exists boolean;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 and old_payload ->> 'organization_id' = any (
    string_to_array(current_setting('app.deleting_organization_ids', true), ',')
  ) and not exists (
    select 1 from public.organizations organization
    where organization.id = (old_payload ->> 'organization_id')::uuid
  ) then return old; end if;
  -- What a person read goes with their login: only from the deletion's own
  -- trigger, and only the rows of a login that Auth has marked as deleted.
  if tg_op = 'DELETE' and tg_relid = 'public.attention_events'::regclass and pg_trigger_depth() > 1
    and exists (
      select 1 from auth.users login
      where login.id = (old_payload ->> 'user_id')::uuid and login.deleted_at is not null
    )
  then return old; end if;
  if pg_trigger_depth() > 1 then
    if tg_op = 'UPDATE' then new_payload := to_jsonb(new); end if;
    for foreign_key in
      select constraint_row.confrelid, constraint_row.confdeltype,
        array_agg(child_column.attname::text order by key_column.ordinality) as child_columns,
        jsonb_object_agg(parent_column.attname, old_payload -> child_column.attname) as parent_key,
        bool_and(old_payload -> child_column.attname <> 'null'::jsonb) as has_parent_key,
        string_agg(format('parent.%I is not distinct from expected.%I', parent_column.attname,
          parent_column.attname), ' and ' order by key_column.ordinality) as parent_match
      from pg_catalog.pg_constraint constraint_row
      cross join lateral unnest(constraint_row.conkey, constraint_row.confkey)
        with ordinality as key_column(child_number, parent_number, ordinality)
      join pg_catalog.pg_attribute child_column on child_column.attrelid = constraint_row.conrelid
        and child_column.attnum = key_column.child_number
      join pg_catalog.pg_attribute parent_column on parent_column.attrelid = constraint_row.confrelid
        and parent_column.attnum = key_column.parent_number
      where constraint_row.conrelid = tg_relid and constraint_row.contype = 'f'
        and ((tg_op = 'DELETE' and constraint_row.confdeltype = 'c')
          or (tg_op = 'UPDATE' and constraint_row.confdeltype = 'n'))
      group by constraint_row.oid, constraint_row.confrelid, constraint_row.confdeltype
    loop
      if not foreign_key.has_parent_key then continue; end if;
      if tg_op = 'UPDATE' and (
        old_payload - foreign_key.child_columns is distinct from new_payload - foreign_key.child_columns
        or exists (select 1 from unnest(foreign_key.child_columns) column_name
          where new_payload -> column_name is distinct from 'null'::jsonb)
      ) then continue; end if;

      execute format('select exists (select 1 from %s parent, jsonb_populate_record(null::%s, $1) expected where %s)',
        foreign_key.confrelid::regclass, foreign_key.confrelid::regclass, foreign_key.parent_match)
        into parent_exists using foreign_key.parent_key;
      if not parent_exists then
        if tg_op = 'DELETE' then return old; else return new; end if;
      end if;
    end loop;
  end if;
  raise exception 'event_ledger_history_immutable';
end;
$$;
