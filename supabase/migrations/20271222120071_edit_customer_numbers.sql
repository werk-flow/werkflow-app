-- No released caller uses these private names. Moving the functions preserves their
-- service-only grants, office actor checks and the writers' transaction and retry rules.
alter function app_private.search_accounting_customers(uuid, uuid, text, integer) set schema public;
alter function app_private.save_accounting_numbers(uuid, uuid, uuid, jsonb) set schema public;
alter function app_private.save_accounting_partner_account(uuid, uuid, uuid, uuid, integer, uuid, jsonb) set schema public;
