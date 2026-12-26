-- The server reads a batch for its download through GET /api/buchhaltung (werk-flow/werkflow-planning#1068), and
-- PostgREST exposes only public. The function moves there as it is: its body, its empty search_path, its security
-- invoker and its grant to service_role alone stay. It checks the actor itself.
-- Safe for the previous release: no released code calls the app_private name, only SQL tests did.
alter function app_private.get_accounting_export(uuid, uuid, uuid) set schema public;
