-- Keep invoker rights, the empty search path and the existing service_role-only grant.
alter function app_private.review_supplier_invoice(uuid, uuid, uuid, integer, uuid, text, jsonb, uuid[], text)
  set schema public;
