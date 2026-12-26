-- Only the office settings page calls these. No released caller uses the private names.
-- SET SCHEMA retains the actor checks, retry contract and service-only grants.
alter function app_private.get_accounting_mapping(uuid, uuid) set schema public;
alter function app_private.save_accounting_mapping(uuid, uuid, integer, uuid, jsonb, jsonb) set schema public;
