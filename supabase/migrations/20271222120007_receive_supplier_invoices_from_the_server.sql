-- The server registers a supplier invoice through POST /api/eingangsrechnungen (werk-flow/werkflow-planning#1064),
-- and PostgREST exposes only public. The function moves there as it is: its body, its empty search_path, its
-- security invoker and its grant to service_role alone stay. It checks the actor and claims the retry key itself.
-- Safe for the previous release: no released code calls the app_private name, only SQL tests did.
alter function app_private.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  set schema public;
