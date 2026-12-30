-- Only SQL tests used the private name. Keep the invoker, empty search path and office actor check.
alter function app_private.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb) set schema public;
revoke all on function public.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.preview_accounting_export(uuid, uuid, date, date, uuid, jsonb) to service_role;
