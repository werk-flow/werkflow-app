-- The Auftraggeber is the default recipient of offers, Aufträge and invoices
-- (werk-flow/werkflow-planning#675).
--
-- 1. default_billing_recipient returns the Auftraggeber, the customer of the
--    offer or work, whatever the Objekt records. Its callers stay as they
--    are: the work trigger (a request's, job's, project's or Servicefall's
--    first parties, and the parties derived again after a changed customer or
--    site), create_offer and update_offer without a named recipient. An
--    invoice draft takes its work's current parties, else its customer, so it
--    follows. A job of a project still takes the project's chosen parties.
-- 2. get_site_billing_recipient: the Objekt's Rechnungsempfänger on today's
--    Berlin date whose holder is not archived, the rule the default held
--    before. The office's recipient forms offer it as a one-click choice.
--
-- Recorded parties, offers and invoice drafts keep their recipient: nothing
-- here rewrites a row.
--
-- Division of work: the server read in lib/billing-parties/server.ts
-- establishes identity, the manager role and the organization, and passes
-- them.
--
-- Expand-only: one function keeps its signature with a new body, one new
-- function.
--
-- Prevention: Tier 2 supabase/tests/offers.sql and work_billing_parties.sql.

-- 1. The default recipient of a customer at an optional Objekt: the
-- customer. The Objekt stays a parameter, so no caller changes.
create or replace function app_private.default_billing_recipient(
  p_organization_id uuid,
  p_client_id uuid,
  p_site_id uuid,
  out recipient_client_id uuid,
  out source text
)
language plpgsql
stable
security invoker
set search_path to ''
as $$
begin
  recipient_client_id := p_client_id;
  source := 'auftraggeber';
end;
$$;
revoke all on function app_private.default_billing_recipient(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.default_billing_recipient(uuid, uuid, uuid) to service_role;

-- 2. {recipient: {id, name}} with the Objekt's current Rechnungsempfänger,
-- or {recipient: null} when it records none. The customer itself may hold
-- the role. Refusals: invalid_input, site_not_found (not an Objekt of the
-- organization).
create function public.get_site_billing_recipient(p_organization_id uuid, p_site_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_recipient jsonb;
begin
  if p_organization_id is null or p_site_id is null then
    raise exception 'invalid_input';
  end if;
  perform 1 from public.client_sites site
  where site.id = p_site_id and site.organization_id = p_organization_id;
  if not found then
    raise exception 'site_not_found';
  end if;
  select jsonb_build_object('id', holder.id, 'name', holder.name) into v_recipient
  from public.client_site_roles role
  join public.clients holder
    on holder.id = role.holder_client_id and holder.organization_id = p_organization_id
  where role.organization_id = p_organization_id and role.site_id = p_site_id
    and role.role = 'rechnungsempfaenger' and holder.archived_at is null
    and (role.starts_on is null or role.starts_on <= (now() at time zone 'Europe/Berlin')::date)
    and (role.ends_on is null or role.ends_on >= (now() at time zone 'Europe/Berlin')::date)
  order by role.starts_on desc nulls last
  limit 1;
  return jsonb_build_object('recipient', v_recipient);
end;
$$;
revoke all on function public.get_site_billing_recipient(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_site_billing_recipient(uuid, uuid) to service_role;
