-- An offer's terms carry „Skonto für Anzahlung“, the sent revision freezes
-- them, and the accepted revision's are the work's Skonto terms
-- (werk-flow/werkflow-planning#676, E2a K17).
--
-- 1. app_private.skonto_tiers_are_valid: the tiers' shape, at most five
--    [{prepaymentShareBasisPoints, skontoBasisPoints}], each from 0,01 to
--    100 % in basis points, ordered by share, each share once. The checks
--    of both columns use it; lib/offers/skonto-tiers.ts holds the same rule
--    for the form and the action.
-- 2. offers.skonto_tiers: the draft's tiers, '[]' for none, which every
--    existing offer has.
-- 3. offer_revisions.skonto_tiers: the tiers the revision was sent with.
--    freeze_offer_revision_skonto_tiers copies the offer's tiers into every
--    new revision under send_offer's row lock, so a revision holds exactly
--    what its offer held when it was sent, and refuses a rendering that does
--    not say it printed them (`skontoTiers: true` in the snapshot) for an
--    offer that holds tiers (offer_not_editable): an older build's PDF would
--    leave them out. A revision never changes afterwards (the ledger guard of
--    20270601090000), so neither do its tiers.
-- 4. update_offer gains p_skonto_tiers: the header save of a draft writes the
--    tiers with the other header fields, in the one call that writes the
--    history. The previous release's thirteen-argument call passes none and
--    is refused for an offer that holds tiers (offer_not_editable), so an
--    older build never saves a header it cannot show in full.
-- 5. get_offer as in 20270701140000, with the tiers.
-- 6. close_offer_draft as in 20270701120000: an Annahme, a refusal or a
--    withdrawal of the sent revision while its next revision is a draft
--    restores that revision's tiers with its other terms, so the decided
--    offer never shows a draft's tiers it was not sent with.
-- 7. get_work_skonto_terms: the tiers of the accepted revision of every
--    order bound to a job or project, for the server's reader
--    (readWorkSkontoTerms in lib/offers/reads.ts). A later revision draft of
--    the offer changes the offer's tiers only, never an accepted revision's. No tier is
--    chosen here and nothing is deducted: E2c's Schlussrechnung picks the
--    tier the work's Anzahlungsrechnungen reached.
--
-- Division of work: lib/offers/ establishes identity, the manager role and
-- the organization and passes them; update_offer checks the actor again
-- under the access lock. Only the server calls the functions.
--
-- Expand-only: two columns with a constant default, two NOT VALID checks, a
-- new trigger, one new function and an overload; update_offer keeps its old
-- signature, get_offer its answer with one key more, and close_offer_draft
-- its signature.
--
-- Prevention: Tier 1 (the checks, the trigger, no client grant), Tier 2
-- supabase/tests/offer_skonto_tiers.sql.

-- 1. The tiers' shape.
create function app_private.skonto_tiers_are_valid(p_tiers jsonb)
returns boolean
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_tier jsonb;
  v_share integer;
  v_previous integer := 0;
begin
  if jsonb_typeof(p_tiers) is distinct from 'array' or jsonb_array_length(p_tiers) > 5 then
    return false;
  end if;
  for v_tier in select tier.value from jsonb_array_elements(p_tiers) tier loop
    if jsonb_typeof(v_tier) <> 'object'
      or (select count(*) from jsonb_object_keys(v_tier)) <> 2
      or coalesce(v_tier ->> 'prepaymentShareBasisPoints', '') !~ '^[0-9]{1,5}$'
      or coalesce(v_tier ->> 'skontoBasisPoints', '') !~ '^[0-9]{1,5}$'
      or jsonb_typeof(v_tier -> 'prepaymentShareBasisPoints') <> 'number'
      or jsonb_typeof(v_tier -> 'skontoBasisPoints') <> 'number'
    then
      return false;
    end if;
    v_share := (v_tier ->> 'prepaymentShareBasisPoints')::integer;
    if v_share <= v_previous or v_share > 10000
      or (v_tier ->> 'skontoBasisPoints')::integer not between 1 and 10000
    then
      return false;
    end if;
    v_previous := v_share;
  end loop;
  return true;
end;
$$;
revoke all on function app_private.skonto_tiers_are_valid(jsonb) from public, anon, authenticated;
grant execute on function app_private.skonto_tiers_are_valid(jsonb) to service_role;

-- 2. The draft's tiers.
alter table public.offers add column skonto_tiers jsonb not null default '[]'::jsonb;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: that release never writes the new column, whose default the check admits
alter table public.offers add constraint offers_skonto_tiers_check
  check (app_private.skonto_tiers_are_valid(skonto_tiers)) not valid;
comment on column public.offers.skonto_tiers is
  '„Skonto für Anzahlung“: [{prepaymentShareBasisPoints, skontoBasisPoints}] ordered by share, [] for none.';

-- 3. The sent revision's tiers.
alter table public.offer_revisions add column skonto_tiers jsonb not null default '[]'::jsonb;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: that release never writes the new column, whose default the check admits
alter table public.offer_revisions add constraint offer_revisions_skonto_tiers_check
  check (app_private.skonto_tiers_are_valid(skonto_tiers)) not valid;
comment on column public.offer_revisions.skonto_tiers is
  'The offer''s „Skonto für Anzahlung“ as sent; the accepted revision''s are the work''s Skonto terms.';

-- Security invoker: the server role that inserts the revision reads its offer.
create function app_private.freeze_offer_revision_skonto_tiers()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_tiers jsonb;
begin
  select offer.skonto_tiers into v_tiers from public.offers offer
  where offer.id = new.offer_id and offer.organization_id = new.organization_id;
  -- An older rendering printed no tiers.
  if coalesce(v_tiers, '[]'::jsonb) <> '[]'::jsonb and new.snapshot ->> 'skontoTiers' is distinct from 'true' then
    raise exception 'offer_not_editable';
  end if;
  new.skonto_tiers := coalesce(v_tiers, '[]'::jsonb);
  return new;
end;
$$;
revoke all on function app_private.freeze_offer_revision_skonto_tiers() from public, anon, authenticated, service_role;
create trigger freeze_offer_revision_skonto_tiers before insert on public.offer_revisions
  for each row execute function app_private.freeze_offer_revision_skonto_tiers();

-- 4. As in 20261230110000, with p_skonto_tiers: the draft's tiers, '[]' for
-- none, ordered by share. Null is the previous release's call, which knows
-- no tiers: it keeps none and is refused for an offer that holds some.
-- Refusals as there, and invalid_input for tiers of another shape.
create function public.update_offer(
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
  v_new.recipient_client_id := coalesce(p_recipient_client_id,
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

-- The previous release's call: no tiers.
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
  p_owner_user_id uuid
)
returns jsonb
language sql
security invoker
set search_path to ''
as $$
  select public.update_offer(p_actor_id, p_organization_id, p_offer_id, p_expected_version, p_attempt_key,
    p_title, p_site_id, p_contact_id, p_recipient_client_id, p_valid_until, p_opening_text, p_closing_text,
    p_owner_user_id, null::jsonb);
$$;
revoke all on function public.update_offer(uuid, uuid, uuid, integer, uuid, text, uuid, uuid, uuid, date, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.update_offer(uuid, uuid, uuid, integer, uuid, text, uuid, uuid, uuid, date, text, text, uuid)
  to service_role;

-- 5. As in 20270701140000, with the draft's tiers.
create or replace function public.get_offer(p_organization_id uuid, p_offer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', offer.id,
    'offerNumber', offer.offer_number,
    'title', offer.title,
    'status', offer.status,
    'version', offer.version,
    'contentVersion', offer.content_version,
    'validUntil', offer.valid_until,
    'openingText', offer.opening_text,
    'closingText', offer.closing_text,
    'skontoTiers', offer.skonto_tiers,
    'client', jsonb_build_object('id', client.id, 'name', client.name),
    'site', (select jsonb_build_object('id', site.id, 'name', site.name, 'street', site.street,
        'postalCode', site.postal_code, 'city', site.city)
      from public.client_sites site
      where site.id = offer.site_id and site.organization_id = p_organization_id),
    'contact', (select jsonb_build_object('id', contact.id, 'name', contact.name)
      from public.client_contacts contact
      where contact.id = offer.contact_id and contact.organization_id = p_organization_id),
    'recipient', jsonb_build_object('id', recipient.id, 'name', recipient.name,
      'address', recipient.address, 'isDefault', offer.recipient_is_default),
    'owner', (select jsonb_build_object('userId', profile.id, 'firstName', profile.first_name,
        'lastName', profile.last_name, 'email', profile.email)
      from public.profiles profile where profile.id = offer.owner_user_id),
    'work', coalesce(
      (select jsonb_build_object('kind', 'job', 'id', job.id, 'number', job.job_number, 'title', job.title)
        from public.jobs job where job.id = offer.job_id and job.organization_id = p_organization_id),
      (select jsonb_build_object('kind', 'project', 'id', project.id, 'number', project.project_number,
          'title', project.name)
        from public.projects project
        where project.id = offer.project_id and project.organization_id = p_organization_id),
      (select jsonb_build_object('kind', 'request', 'id', request.id, 'number', request.request_number,
          'title', request.summary)
        from public.client_requests request
        where request.id = offer.request_id and request.organization_id = p_organization_id)
    ),
    -- The quantity as text: a JSON number would reach the server as a float.
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', section.title,
        'positions', coalesce((
          select jsonb_agg(case when line.kind = 'adjustment' then jsonb_build_object(
            'kind', line.kind, 'name', line.name, 'description', line.description,
            'adjustment', jsonb_strip_nulls(jsonb_build_object('direction', line.price_adjustment,
              'scope', line.price_adjustment_scope, 'percentHundredths', line.price_adjustment_percent_hundredths,
              'amountCents', line.unit_price_cents, 'taxRateBasisPoints', line.tax_rate_basis_points)))
          else jsonb_strip_nulls(jsonb_build_object(
            'kind', line.kind, 'name', line.name, 'description', line.description,
            'quantity', line.quantity::text, 'unit', line.unit, 'unitPriceCents', line.unit_price_cents,
            'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points
          )) || case when line.position_type <> 'normal' then jsonb_build_object('positionType',
              jsonb_strip_nulls(jsonb_build_object('kind', line.position_type, 'alternativeTo', line.alternative_to)))
            else '{}'::jsonb end
          || case when line.kind = 'free' then jsonb_build_object('source', case
              when item.id is not null then jsonb_build_object('kind', 'article', 'id', item.id,
                'number', item.internal_sku, 'name', item.name, 'archived', not item.is_active)
              when leistung.id is not null then jsonb_build_object('kind', 'leistung', 'id', leistung.id,
                'number', leistung.leistung_number, 'name', leistung.name,
                'archived', leistung.archived_at is not null)
            end) else '{}'::jsonb end end
          order by line.position)
          from public.offer_positions line
          left join public.inventory_items item
            on item.id = line.item_id and item.organization_id = p_organization_id
          left join public.leistungen leistung
            on leistung.id = line.leistung_id and leistung.organization_id = p_organization_id
          where line.section_id = section.id and line.organization_id = p_organization_id
        ), '[]'::jsonb)
      ) order by section.position)
      from public.offer_sections section
      where section.offer_id = offer.id and section.organization_id = p_organization_id
    ), '[]'::jsonb)
  )
  from public.offers offer
  join public.clients client on client.id = offer.client_id and client.organization_id = p_organization_id
  join public.clients recipient
    on recipient.id = offer.recipient_client_id and recipient.organization_id = p_organization_id
  where offer.organization_id = p_organization_id and offer.id = p_offer_id;
$$;
revoke all on function public.get_offer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_offer(uuid, uuid) to service_role;

-- 6. As in 20270701120000, with the decided revision's tiers.
create or replace function app_private.close_offer_draft(
  p_offer public.offers,
  p_actor_id uuid,
  p_sent integer,
  p_status text,
  p_cause text
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_started public.offer_events;
  v_revision public.offer_revisions;
begin
  select * into v_started from public.offer_events event
  where event.organization_id = p_offer.organization_id and event.offer_id = p_offer.id
    and event.event_type = 'revision_started'
  order by event.version desc
  limit 1;
  select * into v_revision from public.offer_revisions revision
  where revision.organization_id = p_offer.organization_id and revision.offer_id = p_offer.id
    and revision.revision = p_sent;
  update public.offers offer set
    title = v_revision.title,
    valid_until = v_revision.valid_until,
    opening_text = coalesce(v_revision.snapshot ->> 'openingText', offer.opening_text),
    closing_text = coalesce(v_revision.snapshot ->> 'closingText', offer.closing_text),
    skonto_tiers = v_revision.skonto_tiers
  where offer.organization_id = p_offer.organization_id and offer.id = p_offer.id;
  insert into public.offer_events (
    organization_id, offer_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_offer.organization_id, p_offer.id, 'draft_closed', p_status, p_offer.version + 1,
    jsonb_build_object('revision', p_sent + 1, 'decidedRevision', p_sent, 'cause', p_cause,
      'draftChanged', p_offer.version is distinct from v_started.version
        or p_offer.content_version is distinct from (v_started.payload ->> 'contentVersion')::integer),
    p_actor_id, gen_random_uuid()
  );
end;
$$;
revoke all on function app_private.close_offer_draft(public.offers, uuid, integer, text, text)
  from public, anon, authenticated;
grant execute on function app_private.close_offer_draft(public.offers, uuid, integer, text, text) to service_role;

-- 7. The work p_kind ('job' or 'project') p_work_id of the organization with
-- the tiers of its orders' accepted revisions, oldest order first:
-- {orders: [{tiers}]}. Null when the organization has no such work.
create function public.get_work_skonto_terms(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when exists (
      select 1 from public.jobs job
      where p_kind = 'job' and job.id = p_work_id and job.organization_id = p_organization_id
      union all
      select 1 from public.projects project
      where p_kind = 'project' and project.id = p_work_id and project.organization_id = p_organization_id
    ) then jsonb_build_object('orders', coalesce((
      select jsonb_agg(jsonb_build_object('tiers', revision.skonto_tiers)
        order by work_order.created_at, work_order.id)
      from public.orders work_order
      join public.offer_acceptances acceptance
        on acceptance.id = work_order.acceptance_id and acceptance.organization_id = p_organization_id
      join public.offer_revisions revision
        on revision.offer_id = acceptance.offer_id and revision.revision = acceptance.revision
        and revision.organization_id = p_organization_id
      where work_order.organization_id = p_organization_id
        and ((p_kind = 'job' and work_order.job_id = p_work_id)
          or (p_kind = 'project' and work_order.project_id = p_work_id))
    ), '[]'::jsonb))
  end;
$$;
revoke all on function public.get_work_skonto_terms(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.get_work_skonto_terms(uuid, text, uuid) to service_role;
