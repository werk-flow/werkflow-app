-- A profile belongs to a person. Each membership gives its changes an
-- organization filter without copying the person's details into Realtime.
create table public.profile_signals (
  id uuid not null references public.profiles(id) on delete cascade,
  organization_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (id, organization_id),
  foreign key (id, organization_id)
    references public.organization_members(user_id, organization_id) on delete cascade
);

create index profile_signals_organization_idx on public.profile_signals (organization_id);
alter table public.profile_signals enable row level security;
create policy "Members can read profile signals in their organizations" on public.profile_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_org_ids((select auth.uid()))));
revoke all on table public.profile_signals from public, anon, authenticated, service_role;
grant select on table public.profile_signals to authenticated, service_role;

alter table public.profile_signals replica identity using index profile_signals_pkey;
alter publication supabase_realtime add table public.profile_signals;
create trigger emit_realtime_deletion after delete on public.profile_signals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- A person can edit their own profile but cannot write a signal directly.
create function app_private.signal_profile_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and
    (new.first_name, new.last_name, new.email, new.avatar_path, new.login_deleted_at)
    is not distinct from
    (old.first_name, old.last_name, old.email, old.avatar_path, old.login_deleted_at)
  then return null; end if;

  -- The subject can still appear in personnel views while suspended. Use all
  -- memberships here. The policy checks effective access for the reader.
  insert into public.profile_signals (id, organization_id)
    select new.id, public.get_user_org_ids(new.id)
  on conflict (id, organization_id) do update set updated_at = now();
  return null;
end;
$$;
revoke all on function app_private.signal_profile_change() from public, anon, authenticated, service_role;

create trigger signal_profile_change after insert or update on public.profiles
  for each row execute function app_private.signal_profile_change();
