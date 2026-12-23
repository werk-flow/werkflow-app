-- The server's way to register a supplier invoice (werk-flow/werkflow-planning#1064). PostgREST exposes only
-- public, so POST /api/eingangsrechnungen calls this function. It passes its arguments on and adds no rule:
-- app_private.register_supplier_invoice checks the actor, claims the retry key and raises every refusal.
create function public.register_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_document_id uuid, p_storage_path text,
  p_content_hash text, p_value_source text default null, p_values jsonb default null,
  p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null
)
returns uuid language sql security invoker set search_path = '' as $$
  select app_private.register_supplier_invoice(p_actor_id, p_organization_id, p_attempt_key, p_document_id,
    p_storage_path, p_content_hash, p_value_source, p_values, p_duplicate_of_ids, p_duplicate_reason);
$$;
revoke all on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  to service_role;
