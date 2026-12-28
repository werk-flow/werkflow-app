-- Keep invoker rights, empty search paths and service_role grants. The row reader and reversal stay private.
alter function app_private.get_supplier_invoice_comparison(uuid, uuid, uuid, jsonb) set schema public;
alter function app_private.list_orders_for_supplier_invoice(uuid, uuid, uuid, text, integer, integer) set schema public;
alter function app_private.link_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid) set schema public;
