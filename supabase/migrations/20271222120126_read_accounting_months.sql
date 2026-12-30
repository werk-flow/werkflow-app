-- Only SQL tests called the private name. Moving it keeps the invoker, empty search path and
-- lock_office_actor check on every page, including each continuation of the month list.
alter function app_private.list_accounting_months(uuid, uuid, date, integer) set schema public;
revoke all on function public.list_accounting_months(uuid, uuid, date, integer) from public, anon, authenticated;
grant execute on function public.list_accounting_months(uuid, uuid, date, integer) to service_role;

-- The office already hears of payments and supplier decisions through this signal. The state of a batch,
-- a new mapping and a corrected partner account also change the list or its findings. Keep these records private.
create constraint trigger signal_open_item_change after insert on public.accounting_export_events
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
create constraint trigger signal_open_item_change after insert on public.accounting_mapping_versions
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
create constraint trigger signal_open_item_change after insert or update on public.accounting_partner_accounts
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
