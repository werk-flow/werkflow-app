-- Live views learn of a changed person through profile_signals.
-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: that build and every later one take profile changes from profile_signals and never subscribe to profiles by name.
alter publication supabase_realtime drop table public.profiles;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: the column was always NULL and only let the organization filter bind while profiles was published.
alter table public.profiles
  drop constraint profiles_organization_id_empty,
  drop column organization_id;
