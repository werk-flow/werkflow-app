-- @destructive: after release e05d2bd6d85af7fcce7c462738c662ba1540e633: that build reads its own email from Auth and uses the service role for profile addresses.
revoke select on table public.profiles from authenticated;
grant select (
  id, first_name, last_name, created_at, updated_at, avatar_path, login_deleted_at, organization_id
) on table public.profiles to authenticated;

-- Replace the column list in one statement so older tabs never lose the table.
-- id is the replica identity. Older organization filters still need organization_id.
do $$
begin
  -- @destructive: after release e05d2bd6d85af7fcce7c462738c662ba1540e633: that build subscribes to profile_signals and needs no email in profile events.
  alter publication supabase_realtime drop table public.profiles;
  alter publication supabase_realtime add table public.profiles (
    id, first_name, last_name, created_at, updated_at, avatar_path, login_deleted_at, organization_id
  );
end;
$$;
