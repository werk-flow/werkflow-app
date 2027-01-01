-- Compare only the fields the editor changed (werk-flow/werkflow-planning#1576).
-- As for contacts and sites, lock the customer, then the actor's membership before
-- answering a repeat or refusing a stale edit. Older callers omit _expected.
create or replace function public.update_client_master(
  p_actor_id uuid,
  p_organization_id uuid,
  p_client_id uuid,
  p_changes jsonb
)
returns public.clients
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_expected jsonb := p_changes -> '_expected';
  v_client public.clients;
begin
  perform app_private.lock_client_for_master_write(p_actor_id, p_organization_id, p_client_id);

  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then
      raise exception 'invalid_input';
    end if;
    p_changes := p_changes - '_expected';
    if not (v_expected ?& array(select jsonb_object_keys(p_changes)))
      or not (p_changes ?& array(select jsonb_object_keys(v_expected))) then
      raise exception 'invalid_input';
    end if;
    select * into v_client from public.clients client
    where client.id = p_client_id and client.organization_id = p_organization_id;
    if app_private.shows_same_values(
      to_jsonb(v_client), to_jsonb(jsonb_populate_record(v_client, p_changes))
    ) then
      return v_client;
    end if;
    if not app_private.shows_same_values(
      to_jsonb(v_client), to_jsonb(jsonb_populate_record(v_client, v_expected))
    ) then
      raise exception 'client_changed';
    end if;
  end if;

  update public.clients client set
    name = case when p_changes ? 'name' then p_changes ->> 'name' else client.name end,
    client_type = case when p_changes ? 'client_type'
      then (p_changes ->> 'client_type')::public.client_type else client.client_type end,
    customer_number = case when p_changes ? 'customer_number'
      then p_changes ->> 'customer_number' else client.customer_number end,
    source_number = case when p_changes ? 'source_number'
      then p_changes ->> 'source_number' else client.source_number end,
    email = case when p_changes ? 'email' then p_changes ->> 'email' else client.email end,
    invoice_email = case when p_changes ? 'invoice_email'
      then nullif(btrim(p_changes ->> 'invoice_email'), '') else client.invoice_email end,
    invoice_delivery = case when p_changes ? 'invoice_delivery'
      then p_changes ->> 'invoice_delivery' else client.invoice_delivery end,
    phone = case when p_changes ? 'phone' then p_changes ->> 'phone' else client.phone end,
    address = case when p_changes ? 'address' then p_changes ->> 'address' else client.address end,
    notes = case when p_changes ? 'notes' then p_changes ->> 'notes' else client.notes end
  where client.id = p_client_id and client.organization_id = p_organization_id
  returning * into v_client;
  return v_client;
end;
$$;
