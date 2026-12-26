-- Only the office actions call these functions. Moving them preserves their service_role-only grants,
-- empty search path and lock_office_actor check. Earlier releases use none of the private names.
alter function app_private.record_invoice_payment(uuid, uuid, uuid, uuid, text, bigint, date, text)
  set schema public;
alter function app_private.record_supplier_invoice_payment(uuid, uuid, uuid, uuid, text, bigint, date, text)
  set schema public;
alter function app_private.record_payment_with_rest(uuid, uuid, uuid, uuid, uuid, bigint, date, bigint, text, text)
  set schema public;
