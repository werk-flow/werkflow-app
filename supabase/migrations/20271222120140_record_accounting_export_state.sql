-- Keep the office check, invoker and empty search path. Only SQL tests used the private name.
alter function app_private.record_accounting_export_state(uuid, uuid, uuid, uuid, text, text) set schema public;
revoke all on function public.record_accounting_export_state(uuid, uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.record_accounting_export_state(uuid, uuid, uuid, uuid, text, text) to service_role;
