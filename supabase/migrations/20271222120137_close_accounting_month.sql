-- Keep both invokers, their empty search paths and office checks. Only SQL tests used the private names.
alter function app_private.propose_accounting_numbers(uuid, uuid, uuid[]) set schema public;
alter function app_private.close_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb) set schema public;
revoke all on function public.propose_accounting_numbers(uuid, uuid, uuid[]),
  public.close_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.propose_accounting_numbers(uuid, uuid, uuid[]),
  public.close_accounting_export(uuid, uuid, uuid, date, date, text, uuid, jsonb) to service_role;
