-- No released caller uses these private names. Moving the functions preserves their
-- service-only grants, office actor checks and the writers' transaction and retry rules.
alter function app_private.search_accounting_customers(uuid, uuid, text, integer) set schema public;
alter function app_private.save_accounting_numbers(uuid, uuid, uuid, jsonb) set schema public;
alter function app_private.save_accounting_partner_account(uuid, uuid, uuid, uuid, integer, uuid, jsonb) set schema public;

-- Distinguish namesakes before filtering by number. Send the extra fields only for
-- a shared name; an indistinguishable pair needs a customer number before assignment.
create or replace function public.search_accounting_customers(
  p_actor_id uuid, p_organization_id uuid, p_search text default '', p_limit integer default 20
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_search constant text := lower(btrim(coalesce(p_search, '')));
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if coalesce(p_limit, 0) not between 1 and 100 then raise exception 'invalid_input'; end if;
  return (
    with keyed as (
      select c.id, lower(c.name) as name, c.customer_number, c.address, own.account_number,
        lower(btrim(regexp_replace(c.name, '[[:space:]]+', ' ', 'g'))) as name_key,
        lower(btrim(regexp_replace(coalesce(c.address, ''), '[[:space:]]+', ' ', 'g'))) as address_key
      from public.clients c
      left join public.accounting_partner_accounts own
        on own.client_id = c.id and own.organization_id = p_organization_id
      where c.organization_id = p_organization_id and v_search <> ''
    ), customers as (
      select keyed.*, count(*) over (partition by name_key) as namesakes,
        account_number is null and customer_number is null and
          count(*) filter (where account_number is null and customer_number is null)
            over (partition by name_key, address_key) > 1 as ambiguous
      from keyed
    ), matching as materialized (
      select customers.*, row_number() over (order by
        account_number is not distinct from v_search desc, lower(customer_number) is not distinct from v_search desc,
        name = v_search desc, name, id) as place
      from customers
      where strpos(name, v_search) > 0 or strpos(account_number, v_search) > 0 or lower(customer_number) = v_search
    )
    select jsonb_build_object('total', (select count(*) from matching),
      'numbered_count', (select count(*) from public.accounting_partner_accounts numbered
        where numbered.organization_id = p_organization_id and numbered.client_id is not null),
      'rows', (select coalesce(jsonb_agg(found.detail ||
        case when matching.namesakes > 1 then jsonb_build_object('customer_number', matching.customer_number,
          'address', matching.address, 'ambiguous', matching.ambiguous) else '{}'::jsonb end
        order by matching.place), '[]')
        from app_private.accounting_customers(p_organization_id,
          array(select id from matching where place <= p_limit)) found
        join matching on matching.id = found.client_id)));
end $$;

-- Signal both writers on the published, office-readable customer, as for price
-- conditions. No master field changes, and no accounting row is published.
create function app_private.signal_customer_account_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.clients set updated_at = now()
  where organization_id = new.organization_id and id = new.client_id;
  return null;
end $$;
revoke all on function app_private.signal_customer_account_change() from public, anon, authenticated;
create trigger signal_customer_account_change after insert or update on public.accounting_partner_accounts
  for each row when (new.client_id is not null)
  execute function app_private.signal_customer_account_change();
