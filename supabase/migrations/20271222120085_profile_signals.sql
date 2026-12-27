-- A profile belongs to a person. Each membership gives its changes an
-- organization filter without copying the person's details into Realtime.
create table public.profile_signals (
  id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Null for a retained record. Only a member signal leaves with the membership or profile.
  member_id uuid references public.profiles(id) on delete cascade check (member_id = id),
  updated_at timestamptz not null default now(),
  primary key (id, organization_id),
  foreign key (member_id, organization_id)
    references public.organization_members(user_id, organization_id) on delete cascade
);

create index profile_signals_organization_idx on public.profile_signals (organization_id);
create index profile_signals_member_idx on public.profile_signals (member_id, organization_id);
alter table public.profile_signals enable row level security;
create policy "Members can read profile signals in their organizations" on public.profile_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_org_ids((select auth.uid())))
    and (member_id is not null or exists (
      select 1 from public.employee_records e
      where e.organization_id = profile_signals.organization_id and e.user_id = profile_signals.id
    )));
revoke all on table public.profile_signals from public, anon, authenticated, service_role;
grant select on public.profile_signals to service_role;
grant select (id, organization_id, updated_at) on public.profile_signals to authenticated;

alter table public.profile_signals replica identity using index profile_signals_pkey;
alter publication supabase_realtime add table public.profile_signals;
create trigger emit_realtime_deletion after delete on public.profile_signals
  for each row
  when (old.member_id is not null and not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- A person can edit their own profile but cannot write a signal directly.
create function app_private.signal_profile_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  person_id uuid := coalesce(new.id, old.id);
  memberships uuid[];
  name_changed boolean := tg_op <> 'UPDATE' or
    (new.first_name, new.last_name) is distinct from (old.first_name, old.last_name);
  personnel_changed boolean := name_changed or
    (new.email, new.login_deleted_at) is distinct from (old.email, old.login_deleted_at);
begin
  if not personnel_changed and new.avatar_path is not distinct from old.avatar_path then return null; end if;

  -- Suspended members still appear in personnel views. RLS checks the reader.
  memberships := array(select public.get_user_org_ids(person_id));
  insert into public.profile_signals (id, organization_id, member_id)
    select person_id, unnest(memberships), person_id where tg_op <> 'DELETE'
    union all
    -- Managers still see the name on retained records and offers. Leave the
    -- record's exported modification date alone. A full account deletion needs no signal.
    select person_id, e.organization_id, null from public.employee_records e
    join auth.users u on u.id = e.user_id
    where personnel_changed and e.user_id = person_id and e.organization_id <> all(memberships)
  on conflict (id, organization_id) do update set member_id = excluded.member_id, updated_at = now();

  -- Employees only see the name through a current or upcoming on-call shift.
  if name_changed then
    update public.on_call_shifts s set updated_at = now()
    from public.on_call_shift_members m join public.employee_records e
      on e.id = m.employee_record_id and e.organization_id = m.organization_id
    where e.user_id = person_id and e.organization_id <> all(memberships)
      and s.organization_id = m.organization_id and s.id = m.shift_id
      and s.ends_at > now() and s.cancelled_at is null;
  end if;
  return null;
end;
$$;
revoke all on function app_private.signal_profile_change() from public, anon, authenticated, service_role;

create trigger signal_profile_change after insert or update or delete on public.profiles
  for each row execute function app_private.signal_profile_change();
