-- No released caller uses the private name. SET SCHEMA keeps the service_role-only grant,
-- security invoker, empty search_path and lock_office_actor check on every read.
alter function app_private.list_supplier_invoice_page(uuid, uuid, text, text, integer, integer, date)
  set schema public;
