-- No released caller uses the private name. Keep the invoker, office check and service_role grant.
alter function app_private.get_supplier_invoice(uuid, uuid, uuid, date) set schema public;
