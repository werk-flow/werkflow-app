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
-- 2. update_offer without a named recipient keeps a recorded default while
--    the Einsatzort stays: an offer whose default was the Objekt's
--    Rechnungsempfänger keeps it through a save of the previous build, whose
--    form sends no recipient for a default. The new form names that
--    recipient, and sends the customer when the office chooses it. The
--    fourteen-argument function is rebuilt from 20271001140000 with only the
--    recipient line changed; the thirteen-argument call delegates to it.
-- 3. get_site_billing_recipient: the Objekt's Rechnungsempfänger on today's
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
-- Expand-only: two functions keep their signatures with new bodies, one new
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

-- 2. The header save of 20271001140000, with the recipient rule above. The
-- previous release's thirteen-argument call delegates to it.
create or replace function public.update_offer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_title text,
  p_site_id uuid,
  p_contact_id uuid,
  p_recipient_client_id uuid,
  p_valid_until date,
  p_opening_text text,
  p_closing_text text,
  p_owner_user_id uuid,
  p_skonto_tiers jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_old public.offers;
  v_new public.offers;
  v_replayed integer;
  v_archived boolean;
  v_changes jsonb;
begin
  if p_actor_id is null or p_organization_id is null or p_offer_id is null or p_attempt_key is null
    or p_expected_version is null or p_valid_until is null or p_owner_user_id is null
    or p_opening_text is null or p_closing_text is null
    or btrim(coalesce(p_title, '')) = '' or char_length(btrim(p_title)) > 200
    or char_length(p_opening_text) > 4000 or char_length(p_closing_text) > 4000
    or (p_skonto_tiers is not null and not app_private.skonto_tiers_are_valid(p_skonto_tiers))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_old from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  for update;
  if not found then raise exception 'offer_not_found'; end if;
  -- Under the row lock an earlier call under the same key has committed its event.
  select event.version into v_replayed from public.offer_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
    and event.offer_id = p_offer_id and event.actor_id = p_actor_id and event.event_type = 'changed';
  if found then
    return jsonb_build_object('version', v_replayed, 'updatedAt', v_old.updated_at);
  end if;
  if v_old.status <> 'entwurf' then raise exception 'offer_not_editable'; end if;
  -- An older build shows no tiers, so it saves no header of an offer that holds some.
  if p_skonto_tiers is null and v_old.skonto_tiers <> '[]'::jsonb then
    raise exception 'offer_not_editable';
  end if;
  if v_old.version <> p_expected_version then raise exception 'offer_changed'; end if;

  if p_site_id is not null and not exists (
    select 1 from public.client_sites site
    where site.id = p_site_id and site.organization_id = p_organization_id and site.client_id = v_old.client_id
  ) then
    raise exception 'site_not_found';
  end if;
  if p_contact_id is not null and not exists (
    select 1 from public.client_contacts contact
    where contact.id = p_contact_id and contact.organization_id = p_organization_id
      and contact.client_id = v_old.client_id
  ) then
    raise exception 'contact_not_found';
  end if;
  if p_recipient_client_id is not null then
    select client.archived_at is not null into v_archived from public.clients client
    where client.id = p_recipient_client_id and client.organization_id = p_organization_id
    for share;
    if not found then raise exception 'recipient_not_found'; end if;
    if v_archived and p_recipient_client_id is distinct from v_old.recipient_client_id then
      raise exception 'recipient_archived';
    end if;
  end if;
  if p_owner_user_id is distinct from v_old.owner_user_id then
    perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_owner_user_id
      and member.role = any (array['admin'::public.org_role, 'buero'::public.org_role])
    for share;
    if not found then raise exception 'owner_not_found'; end if;
  end if;

  v_new := v_old;
  v_new.title := btrim(p_title);
  v_new.site_id := p_site_id;
  v_new.contact_id := p_contact_id;
  v_new.recipient_is_default := p_recipient_client_id is null;
  -- A default recorded before 20271001180000 may name the Objekt's
  -- Rechnungsempfänger; a save with the same Einsatzort keeps it.
  v_new.recipient_client_id := coalesce(p_recipient_client_id,
    case when v_old.recipient_is_default and p_site_id is not distinct from v_old.site_id
      then v_old.recipient_client_id end,
    (app_private.default_billing_recipient(p_organization_id, v_old.client_id, p_site_id)).recipient_client_id);
  v_new.valid_until := p_valid_until;
  v_new.opening_text := p_opening_text;
  v_new.closing_text := p_closing_text;
  v_new.owner_user_id := p_owner_user_id;
  v_new.skonto_tiers := coalesce(p_skonto_tiers, v_old.skonto_tiers);

  select coalesce(jsonb_object_agg(field, jsonb_build_object('old', old_row -> field, 'new', new_row -> field)), '{}')
  into v_changes
  from (select to_jsonb(v_old) as old_row, to_jsonb(v_new) as new_row) rows,
    unnest(array['title', 'site_id', 'contact_id', 'recipient_client_id', 'recipient_is_default',
      'valid_until', 'opening_text', 'closing_text', 'owner_user_id', 'skonto_tiers']) field
  where (old_row -> field) is distinct from (new_row -> field);
  if v_changes = '{}' then
    return jsonb_build_object('version', v_old.version, 'updatedAt', v_old.updated_at);
  end if;

  update public.offers offer set
    title = v_new.title, site_id = v_new.site_id, contact_id = v_new.contact_id,
    recipient_client_id = v_new.recipient_client_id, recipient_is_default = v_new.recipient_is_default,
    valid_until = v_new.valid_until, opening_text = v_new.opening_text,
    closing_text = v_new.closing_text, owner_user_id = v_new.owner_user_id,
    skonto_tiers = v_new.skonto_tiers,
    version = offer.version + 1, updated_by = p_actor_id
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
    and offer.version = p_expected_version
  returning offer.updated_at into v_new.updated_at;
  insert into public.offer_events (
    organization_id, offer_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, p_offer_id, 'changed', v_old.status, v_old.version + 1, v_changes,
    p_actor_id, p_attempt_key
  );
  return jsonb_build_object('version', v_old.version + 1, 'updatedAt', v_new.updated_at);
end;
$$;
revoke all on function public.update_offer(uuid, uuid, uuid, integer, uuid, text, uuid, uuid, uuid, date, text, text,
  uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_offer(uuid, uuid, uuid, integer, uuid, text, uuid, uuid, uuid, date, text, text,
  uuid, jsonb) to service_role;

-- 3. {recipient: {id, name}} with the Objekt's current Rechnungsempfänger,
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
