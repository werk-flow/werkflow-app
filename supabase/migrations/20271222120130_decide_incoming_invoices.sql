-- Keep both invokers and their service_role grants. No released caller uses the private names.
alter function app_private.decide_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, text) set schema public;
alter function app_private.set_supplier_invoice_skonto_day(uuid, uuid, uuid, integer, uuid, date) set schema public;
