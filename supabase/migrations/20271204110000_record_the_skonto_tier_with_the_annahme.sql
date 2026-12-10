-- The Annahme records the „Skonto für Anzahlung“ tier the customer ticked,
-- and the work's Skonto terms read it (werk-flow/werkflow-planning#821,
-- E2a K17c).
--
-- 1. offer_acceptances.skonto_tier: the tier of the accepted revision the
--    customer ticked, {prepaymentShareBasisPoints, skontoBasisPoints}; null
--    when the revision has none, and for an Annahme the previous build
--    recorded. The ledger guard of 20270701120000 freezes it with the row.
-- 2. accept_offer_with_skonto_choice: accept_offer of 20270701120000 under a
--    new name, plus p_skonto_choice: {"tier": <tier> | null}. A revision
--    with tiers refuses an Annahme without one of them; a revision without
--    refuses any tier. The history entry names the tier. SQL null is an
--    older caller's Annahme, which offered no choice: it records none, so
--    the work keeps K17's terms (all the revision's tiers, and the
--    Schlussrechnung picks the reached one).
-- 3. accept_offer keeps its signature and calls item 2 with null.
-- 4. accept_offer_with_document_and_skonto_choice:
--    accept_offer_with_document of 20271001100000 under a new name, passing
--    p_skonto_choice to item 2. lib/offers/decision-actions.ts calls it.
-- 5. accept_offer_with_document keeps its signature for the previous build
--    and calls item 4 with null.
-- 6. get_offer_decisions as in 20271001100000, with each Annahme's tier.
-- 7. get_work_skonto_terms as in 20271020140000: an order's tiers are the
--    one its Annahme recorded as ticked, else its revision's. The tiers keep
--    their shape, so readWorkSkontoTerms (lib/offers/reads.ts) and the
--    Schlussrechnung's check of the tiers read the ticked tier unchanged, and
--    the reached-tier rule applies it only when the Anzahlung reached its
--    share. Each order also names its chosenTier, null when none was ticked,
--    so the Anzahlungsrechnung can tell a ticked tier from a revision's only
--    tier.
--
-- A correction is a new Annahme after the withdrawal of the mistaken one;
-- nothing edits a recorded tier. The tables keep no client grant, and every
-- function grants to service_role only. lib/offers/ establishes identity, the
-- manager role and the organization; accept_offer_with_skonto_choice checks
-- the actor again.
--
-- Expand-only: a nullable column, a NOT VALID check, new recorders, two
-- functions that keep their signatures and parameter names and answer as
-- before, and two reads whose answers gain a key an older build ignores.
--
-- Prevention: Tier 1 (the check, the ledger guard, the refusals under the
-- row lock, no client grant), Tier 2
-- supabase/tests/offer_acceptance_skonto_tier.sql.

-- 1. The ticked tier.
alter table public.offer_acceptances add column skonto_tier jsonb;
-- @destructive: after release 19dbd4c341634ec1e68a59f0a0fca6bb7725081b: that release never writes the new column, whose null the check admits
alter table public.offer_acceptances add constraint offer_acceptances_skonto_tier_check
  check (skonto_tier is null or app_private.skonto_tiers_are_valid(jsonb_build_array(skonto_tier))) not valid;
comment on column public.offer_acceptances.skonto_tier is
  '„Skonto für Anzahlung“ the customer ticked: {prepaymentShareBasisPoints, skontoBasisPoints}, one of the revision''s tiers; null without tiers or from an older build.';

-- 2. accept_offer of 20270701120000 under a new name, plus p_skonto_choice:
-- {"tier": <tier> | null}, the tier the customer ticked, null for a revision
-- without tiers. SQL null is accept_offer's delegated call, which records no
-- tier.
create function app_private.accept_offer_with_skonto_choice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_revision integer,
  p_accepted_by_name text,
  p_accepted_on date,
  p_channel text,
  p_note text,
  p_chosen_options text[],
  p_totals jsonb,
  p_skonto_choice jsonb,
  p_first_attempt boolean
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_offer public.offers;
  v_earlier public.offer_events;
  v_revision public.offer_revisions;
  v_sent integer;
  v_replaced text[];
  v_scope jsonb;
  v_net bigint;
  v_tier jsonb := nullif(p_skonto_choice -> 'tier', 'null'::jsonb);
  v_acceptance_id uuid;
  v_updated_at timestamptz;
begin
  if p_actor_id is null or p_organization_id is null or p_offer_id is null or p_attempt_key is null
    or p_expected_version is null or p_revision is null or p_accepted_on is null
    or p_channel is null or p_channel not in ('unterschrift', 'email', 'telefon', 'vor_ort')
    or btrim(coalesce(p_accepted_by_name, '')) = '' or char_length(p_accepted_by_name) > 200
    or p_note is null or char_length(p_note) > 2000 or p_chosen_options is null
    or array_position(p_chosen_options, null) is not null
    or jsonb_typeof(p_totals -> 'netCents') is distinct from 'number'
    or jsonb_typeof(p_totals -> 'taxCents') is distinct from 'number'
    or jsonb_typeof(p_totals -> 'grossCents') is distinct from 'number'
    or p_accepted_on > (clock_timestamp() at time zone 'Europe/Berlin')::date
    or (case
      when p_skonto_choice is null then false
      when jsonb_typeof(p_skonto_choice) is distinct from 'object' then true
      when (select array_agg(key) from jsonb_object_keys(p_skonto_choice) key) is distinct from array['tier']
        then true
      when v_tier is null then false
      else not app_private.skonto_tiers_are_valid(jsonb_build_array(v_tier))
    end)
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_offer from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  for update;
  if not found then raise exception 'offer_not_found'; end if;

  -- The matched claim identifies the committed Annahme under this key.
  select * into v_earlier from public.offer_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key;
  if not p_first_attempt or found then
    if v_earlier.event_type is distinct from 'accepted' or v_earlier.offer_id is distinct from p_offer_id then
      raise exception 'invalid_input';
    end if;
    return jsonb_build_object('acceptanceId', v_earlier.payload ->> 'acceptanceId',
      'version', v_earlier.version, 'updatedAt', v_offer.updated_at, 'replay', true);
  end if;

  select max(revision.revision) into v_sent from public.offer_revisions revision
  where revision.organization_id = p_organization_id and revision.offer_id = p_offer_id;
  if v_sent is null then raise exception 'offer_not_sent'; end if;
  if v_offer.status not in ('gesendet', 'entwurf') then raise exception 'offer_decided'; end if;
  if v_offer.version <> p_expected_version then raise exception 'offer_changed'; end if;
  if p_revision <> v_sent then
    if p_revision between 1 and v_sent then raise exception 'revision_superseded'; end if;
    raise exception 'invalid_input';
  end if;
  select * into v_revision from public.offer_revisions revision
  where revision.organization_id = p_organization_id and revision.offer_id = p_offer_id
    and revision.revision = p_revision;
  if p_accepted_on < v_revision.sent_on then raise exception 'invalid_input'; end if;

  -- The customer ticks one of the revision's tiers when it has any, and none when it has none.
  if p_skonto_choice is not null and (
    (v_tier is null and v_revision.skonto_tiers <> '[]'::jsonb)
    or (v_tier is not null and not exists (
      select 1 from jsonb_array_elements(v_revision.skonto_tiers) offered where offered.value = v_tier
    ))
  ) then
    raise exception 'invalid_input';
  end if;

  -- Each chosen number is a Bedarfs- or Alternativposition of the revision, named once, and
  -- no two chosen Alternativpositionen replace the same Position.
  if (
    select count(*) from jsonb_array_elements(v_revision.content) section,
      jsonb_array_elements(section -> 'positions') line
    where line ->> 'number' = any (p_chosen_options) and line ->> 'positionType' in ('bedarf', 'alternative')
  ) <> cardinality(p_chosen_options)
    or (select count(distinct option) from unnest(p_chosen_options) option) <> cardinality(p_chosen_options)
  then
    raise exception 'invalid_input';
  end if;
  select coalesce(array_agg(line ->> 'alternativeTo'), '{}') into v_replaced
  from jsonb_array_elements(v_revision.content) section, jsonb_array_elements(section -> 'positions') line
  where line ->> 'number' = any (p_chosen_options) and line ->> 'positionType' = 'alternative';
  if (select count(distinct replaced) from unnest(v_replaced) replaced) <> cardinality(v_replaced) then
    raise exception 'invalid_input';
  end if;

  -- The Auftragsumfang: every text line and normal Position but the replaced ones, and the
  -- chosen options marked as such, each as the revision froze it; a Titel's subtotal adds
  -- its kept amounts.
  select coalesce(jsonb_agg(jsonb_build_object(
      'number', section.value -> 'number', 'title', section.value -> 'title',
      'netCents', kept.net_cents, 'positions', kept.positions) order by section.ordinality), '[]'::jsonb),
    coalesce(sum(kept.net_cents), 0)
  into v_scope, v_net
  from jsonb_array_elements(v_revision.content) with ordinality section(value, ordinality)
  cross join lateral (
    select coalesce(jsonb_agg(
        (line.value - 'positionType' - 'alternativeTo') || case
          when line.value ->> 'positionType' = 'bedarf' then '{"option": "bedarf"}'::jsonb
          when line.value ->> 'positionType' = 'alternative' then
            jsonb_build_object('option', 'alternative', 'replaces', line.value -> 'alternativeTo')
          else '{}'::jsonb end
        order by line.ordinality), '[]'::jsonb) as positions,
      coalesce(sum((line.value ->> 'amountCents')::bigint), 0) as net_cents
    from jsonb_array_elements(section.value -> 'positions') with ordinality line(value, ordinality)
    where (line.value ->> 'positionType' is null
        and coalesce(line.value ->> 'number', '') <> all (v_replaced))
      or line.value ->> 'number' = any (p_chosen_options)
  ) kept;
  if (p_totals ->> 'netCents')::bigint <> v_net
    or (p_totals ->> 'grossCents')::bigint <> v_net + (p_totals ->> 'taxCents')::bigint
  then
    raise exception 'scope_mismatch';
  end if;

  if v_offer.status = 'entwurf' then
    perform app_private.close_offer_draft(v_offer, p_actor_id, v_sent, 'angenommen', 'accepted');
  end if;
  insert into public.offer_acceptances (
    organization_id, offer_id, revision, accepted_by_name, accepted_on, channel, note, chosen_options,
    scope, net_cents, tax_cents, gross_cents, recorded_by, skonto_tier
  ) values (
    p_organization_id, p_offer_id, p_revision, p_accepted_by_name, p_accepted_on, p_channel,
    btrim(p_note), p_chosen_options, v_scope, v_net, (p_totals ->> 'taxCents')::bigint,
    (p_totals ->> 'grossCents')::bigint, p_actor_id, v_tier
  )
  returning id into v_acceptance_id;
  update public.offers offer set
    status = 'angenommen',
    version = offer.version + 1,
    updated_by = p_actor_id
  where offer.organization_id = p_organization_id and offer.id = p_offer_id
  returning offer.updated_at into v_updated_at;
  insert into public.offer_events (
    organization_id, offer_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, p_offer_id, 'accepted', 'angenommen', v_offer.version + 1,
    jsonb_build_object('revision', p_revision, 'acceptanceId', v_acceptance_id, 'channel', p_channel,
      'acceptedOn', p_accepted_on, 'chosenOptions', to_jsonb(p_chosen_options),
      'grossCents', (p_totals ->> 'grossCents')::bigint, 'fromVersion', v_offer.version,
      'skontoTier', v_tier),
    p_actor_id, p_attempt_key
  );
  return jsonb_build_object('acceptanceId', v_acceptance_id, 'version', v_offer.version + 1,
    'updatedAt', v_updated_at, 'replay', false);
end;
$$;
revoke all on function app_private.accept_offer_with_skonto_choice(uuid, uuid, uuid, integer, uuid, integer, text,
  date, text, text, text[], jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function app_private.accept_offer_with_skonto_choice(uuid, uuid, uuid, integer, uuid, integer, text,
  date, text, text, text[], jsonb, jsonb, boolean) to service_role;

-- Each public operation claims the caller's key once, then shares the atomic recorder.
create function public.accept_offer_with_skonto_choice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_revision integer,
  p_accepted_by_name text,
  p_accepted_on date,
  p_channel text,
  p_note text,
  p_chosen_options text[],
  p_totals jsonb,
  p_skonto_choice jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_first_attempt boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'accept_offer_with_skonto_choice', jsonb_build_object(
      'offerId', p_offer_id, 'expectedVersion', p_expected_version, 'revision', p_revision,
      'acceptedByName', p_accepted_by_name, 'acceptedOn', p_accepted_on, 'channel', p_channel,
      'note', p_note, 'chosenOptions', p_chosen_options, 'totals', p_totals, 'skontoChoice', p_skonto_choice));
  return app_private.accept_offer_with_skonto_choice(p_actor_id, p_organization_id, p_offer_id,
    p_expected_version, p_attempt_key, p_revision, p_accepted_by_name, p_accepted_on, p_channel, p_note,
    p_chosen_options, p_totals, p_skonto_choice, v_first_attempt);
end;
$$;
revoke all on function public.accept_offer_with_skonto_choice(uuid, uuid, uuid, integer, uuid, integer, text,
  date, text, text, text[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.accept_offer_with_skonto_choice(uuid, uuid, uuid, integer, uuid, integer, text,
  date, text, text, text[], jsonb, jsonb) to service_role;

-- 3. accept_offer keeps its signature, parameter names and grants for older
-- callers, and records an Annahme without a tier through the one body above.
create or replace function public.accept_offer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_revision integer,
  p_accepted_by_name text,
  p_accepted_on date,
  p_channel text,
  p_note text,
  p_chosen_options text[],
  p_totals jsonb
)
returns jsonb
language sql
security invoker
set search_path to ''
as $$
  select public.accept_offer_with_skonto_choice(p_actor_id, p_organization_id, p_offer_id, p_expected_version,
    p_attempt_key, p_revision, p_accepted_by_name, p_accepted_on, p_channel, p_note, p_chosen_options, p_totals,
    null);
$$;

-- 4. accept_offer_with_document of 20271001100000 under a new name, plus
-- p_skonto_choice, which accept_offer_with_skonto_choice takes.
create function public.accept_offer_with_document_and_skonto_choice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_revision integer,
  p_accepted_by_name text,
  p_accepted_on date,
  p_channel text,
  p_note text,
  p_chosen_options text[],
  p_totals jsonb,
  p_document jsonb,
  p_skonto_choice jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_answer jsonb;
  v_document_id uuid;
  v_path text := p_document ->> 'storagePath';
  v_file_name text := btrim(coalesce(p_document ->> 'fileName', ''));
  v_name text;
  v_counter integer := 1;
  v_constraint text;
  v_client_id uuid;
  v_first_attempt boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'accept_offer_with_document_and_skonto_choice', jsonb_build_object(
      'offerId', p_offer_id, 'expectedVersion', p_expected_version, 'revision', p_revision,
      'acceptedByName', p_accepted_by_name, 'acceptedOn', p_accepted_on, 'channel', p_channel,
      'note', p_note, 'chosenOptions', p_chosen_options, 'totals', p_totals,
      -- A committed upload has no staging bytes on replay. Compare its recorded descriptor;
      -- the server-generated copy path can differ while an earlier attempt is still committing.
      'document', coalesce(p_document - 'storagePath', (
        select jsonb_build_object('documentId', document.id, 'fileName', document.original_file_name,
          'mimeType', document.mime_type, 'sizeBytes', document.size_bytes)
        from public.offer_events event
        join public.offer_acceptance_documents attached
          on attached.organization_id = event.organization_id
            and attached.acceptance_id::text = event.payload ->> 'acceptanceId'
        join public.documents document on document.organization_id = attached.organization_id
          and document.id = attached.document_id
        where event.organization_id = p_organization_id and event.offer_id = p_offer_id
          and event.attempt_key = p_attempt_key and event.event_type = 'accepted'
      )), 'skontoChoice', p_skonto_choice));
  if p_document is not null and (
    jsonb_typeof(p_document) is distinct from 'object'
    or coalesce(p_document ->> 'documentId', '') !~ '^[0-9a-f-]{36}$'
    or v_file_name = '' or char_length(v_file_name) > 255
    or btrim(coalesce(p_document ->> 'mimeType', '')) = ''
    or jsonb_typeof(p_document -> 'sizeBytes') is distinct from 'number'
    or (p_document ->> 'sizeBytes')::bigint <= 0
  ) then
    raise exception 'invalid_input';
  end if;
  v_answer := app_private.accept_offer_with_skonto_choice(p_actor_id, p_organization_id, p_offer_id,
    p_expected_version, p_attempt_key, p_revision, p_accepted_by_name, p_accepted_on, p_channel, p_note,
    p_chosen_options, p_totals, p_skonto_choice, v_first_attempt);
  if p_document is null or not v_first_attempt or (v_answer ->> 'replay')::boolean then
    return v_answer;
  end if;

  v_document_id := (p_document ->> 'documentId')::uuid;
  if v_path is null or v_path not like p_organization_id::text || '/' || v_document_id::text || '/%' then
    raise exception 'invalid_input';
  end if;
  select offer.client_id into v_client_id from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id;

  -- The file lands in the library root, where an active name is unique: the
  -- first free `name (n).ext`, as a sent revision's PDF is named
  -- (20270601090000), also when another upload takes the name meanwhile.
  v_name := v_file_name;
  loop
    if not exists (
      select 1 from public.documents document
      where document.organization_id = p_organization_id and document.folder_id is null
        and document.deleted_at is null and lower(btrim(document.display_name)) = lower(v_name)
    ) then
      begin
        insert into public.documents (
          id, organization_id, folder_id, storage_bucket, storage_path, original_file_name, display_name,
          category, mime_type, size_bytes, uploaded_by, document_date, retention_class, metadata
        ) values (
          v_document_id, p_organization_id, null, 'organization-documents', v_path, v_file_name,
          v_name, 'contract', p_document ->> 'mimeType', (p_document ->> 'sizeBytes')::bigint, p_actor_id,
          p_accepted_on, 'ten_years',
          jsonb_build_object('offerId', p_offer_id, 'offerAcceptanceId', v_answer ->> 'acceptanceId')
        );
        exit;
      exception when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then
          raise exception 'invalid_input';
        end if;
      end;
    end if;
    v_counter := v_counter + 1;
    v_name := case
      when v_file_name ~ '\.[^.]{1,10}$'
        then regexp_replace(v_file_name, '(\.[^.]{1,10})$', ' (' || v_counter || ')\1')
      else v_file_name || ' (' || v_counter || ')'
    end;
  end loop;
  insert into public.document_links (organization_id, document_id, offer_id, created_by)
  values (p_organization_id, v_document_id, p_offer_id, p_actor_id);
  insert into public.document_links (organization_id, document_id, client_id, created_by)
  values (p_organization_id, v_document_id, v_client_id, p_actor_id);
  insert into public.document_audit_events (
    organization_id, document_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, v_document_id, p_actor_id, 'uploaded',
    jsonb_build_object('source', 'offer_acceptance', 'offerId', p_offer_id,
      'acceptanceId', v_answer ->> 'acceptanceId', 'storagePath', v_path, 'clientId', v_client_id)
  );
  perform public.file_document(p_actor_id, p_organization_id, v_document_id);
  insert into public.offer_acceptance_documents (organization_id, acceptance_id, document_id)
  values (p_organization_id, (v_answer ->> 'acceptanceId')::uuid, v_document_id);
  return v_answer;
end;
$$;
revoke all on function public.accept_offer_with_document_and_skonto_choice(
  uuid, uuid, uuid, integer, uuid, integer, text, date, text, text, text[], jsonb, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.accept_offer_with_document_and_skonto_choice(
  uuid, uuid, uuid, integer, uuid, integer, text, date, text, text, text[], jsonb, jsonb, jsonb
) to service_role;

-- 5. accept_offer_with_document keeps its signature, parameter names and
-- grants for the previous build, whose Annahme records no tier.
create or replace function public.accept_offer_with_document(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_revision integer,
  p_accepted_by_name text,
  p_accepted_on date,
  p_channel text,
  p_note text,
  p_chosen_options text[],
  p_totals jsonb,
  p_document jsonb
)
returns jsonb
language sql
security invoker
set search_path to ''
as $$
  select public.accept_offer_with_document_and_skonto_choice(p_actor_id, p_organization_id, p_offer_id,
    p_expected_version, p_attempt_key, p_revision, p_accepted_by_name, p_accepted_on, p_channel, p_note,
    p_chosen_options, p_totals, p_document, null);
$$;

-- 6. As in 20271001100000, and each Annahme's ticked tier.
create or replace function public.get_offer_decisions(p_organization_id uuid, p_offer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'acceptances', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', acceptance.id,
        'revision', acceptance.revision,
        'acceptedByName', acceptance.accepted_by_name,
        'acceptedOn', acceptance.accepted_on,
        'channel', acceptance.channel,
        'note', acceptance.note,
        'chosenOptions', to_jsonb(acceptance.chosen_options),
        'skontoTier', acceptance.skonto_tier,
        'scope', acceptance.scope,
        'netCents', acceptance.net_cents,
        'taxCents', acceptance.tax_cents,
        'grossCents', acceptance.gross_cents,
        'validUntil', revision.valid_until,
        'recordedAt', acceptance.created_at,
        'recordedBy', (select jsonb_build_object('firstName', profile.first_name,
            'lastName', profile.last_name, 'email', profile.email)
          from public.profiles profile where profile.id = acceptance.recorded_by),
        'document', (select jsonb_build_object('id', document.id, 'name', document.display_name)
          from public.offer_acceptance_documents attached
          join public.documents document
            on document.organization_id = p_organization_id and document.id = attached.document_id
          where attached.organization_id = p_organization_id and attached.acceptance_id = acceptance.id),
        'withdrawal', (select jsonb_build_object('reason', withdrawal.reason, 'withdrawnAt', withdrawal.created_at,
            'withdrawnBy', (select jsonb_build_object('firstName', profile.first_name,
                'lastName', profile.last_name, 'email', profile.email)
              from public.profiles profile where profile.id = withdrawal.withdrawn_by))
          from public.offer_acceptance_withdrawals withdrawal
          where withdrawal.organization_id = p_organization_id and withdrawal.acceptance_id = acceptance.id)
      ) order by exists (
          select 1 from public.offer_acceptance_withdrawals withdrawal
          where withdrawal.organization_id = p_organization_id and withdrawal.acceptance_id = acceptance.id
        ), acceptance.created_at desc), '[]'::jsonb)
      from public.offer_acceptances acceptance
      join public.offer_revisions revision
        on revision.organization_id = p_organization_id and revision.offer_id = acceptance.offer_id
        and revision.revision = acceptance.revision
      where acceptance.organization_id = p_organization_id and acceptance.offer_id = p_offer_id
    ),
    'closing', (
      select jsonb_build_object('outcome', event.status, 'revision', (event.payload ->> 'revision')::integer,
        'reason', event.payload ->> 'reason', 'recordedAt', event.created_at,
        'recordedBy', (select jsonb_build_object('firstName', profile.first_name,
            'lastName', profile.last_name, 'email', profile.email)
          from public.profiles profile where profile.id = event.actor_id))
      from public.offer_events event
      join public.offers offer on offer.id = event.offer_id and offer.organization_id = p_organization_id
      where event.organization_id = p_organization_id and event.offer_id = p_offer_id
        and event.event_type in ('rejected', 'withdrawn') and event.status = offer.status
      order by event.version desc
      limit 1
    ));
$$;

-- 7. As in 20271020140000: {orders: [{tiers, chosenTier}], chargingBasis: {tiers} | null}. An
-- order's tiers are the one its Annahme recorded as ticked, else its accepted revision's;
-- chosenTier is the ticked tier, null when none was ticked.
create or replace function public.get_work_skonto_terms(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when exists (
      select 1 from public.jobs job
      where p_kind = 'job' and job.id = p_work_id and job.organization_id = p_organization_id
      union all
      select 1 from public.projects project
      where p_kind = 'project' and project.id = p_work_id and project.organization_id = p_organization_id
    ) then jsonb_build_object('orders', coalesce((
      select jsonb_agg(jsonb_build_object('tiers', case when acceptance.skonto_tier is null
          then revision.skonto_tiers else jsonb_build_array(acceptance.skonto_tier) end,
          'chosenTier', acceptance.skonto_tier)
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
    ), '[]'::jsonb),
    'chargingBasis', (
      select jsonb_build_object('tiers', basis.skonto_tiers)
      from public.work_charging_bases basis
      where basis.organization_id = p_organization_id
        and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id))
        and not exists (
          select 1 from public.orders work_order
          where work_order.organization_id = p_organization_id
            and ((p_kind = 'job' and work_order.job_id = p_work_id)
              or (p_kind = 'project' and work_order.project_id = p_work_id)
              or work_order.project_id = (select job.project_id from public.jobs job
                where p_kind = 'job' and job.organization_id = p_organization_id and job.id = p_work_id))
        )
      order by basis.version desc
      limit 1
    ))
  end;
$$;
