-- The office prices a Nachtrag with the offer editor: a Nachtragsangebot is
-- an offer that names the order and the Nachtrag, with its own number,
-- revisions, PDF and Annahme. Its Annahme agrees the Nachtrag's price and
-- adds its accepted scope to the order as a change; the order's baseline
-- never changes (werk-flow/werkflow-planning#391, E2a K15).
--
-- 1. order_extra_offers: the Nachtragsangebot's link to its Nachtrag, to the
--    Nachweis revision it prices and to the order it changes, written with the
--    offer and never changed.
--    order_change_lines: the lines of an accepted Nachtragsangebot's
--    Auftragsumfang, copied from its Annahme in their order, each with its own
--    id, which planned material names as its source. The change is the
--    Annahme of a linked offer: its scope, totals and who accepted it stay on
--    offer_acceptances. No cost: an Annahme holds none.
-- 2. create_extra_offer: in one call it checks the Nachtrag at the version the
--    office saw, refuses one withdrawn or declined, one with an open
--    Nachtragsangebot of the revision it reports and one whose reported
--    revision was accepted already, and creates the offer through create_offer for the work's customer,
--    Einsatzort and Ansprechpartner, named after the Nachweis, with its link.
-- 3. record_order_change: in the same call as the Annahme of a
--    Nachtragsangebot (accept_offer, accept_offer_with_document), the
--    Nachtrag is „Mit dem Kunden vereinbart“ at the accepted net, with its
--    history entry, and the change's lines are written. It refuses a Nachtrag
--    withdrawn, declined or reporting another revision than the offer priced.
--    A released Nachtrag plans its change's article lines as material through
--    plan_job_material with the line as source. A Nachtragsangebot never
--    becomes work of its own, and its Annahme, once its change stands, is
--    never withdrawn (offer_converted, as for an order). A Nachtragsangebot of
--    a revision the Nachweis no longer reports is not sent. A change keeps the
--    decision and price status of the revision it priced
--    (order_change_state), so a newer revision of the Nachweis neither hides
--    nor releases it.
-- 4. decide_order_extra: as in 20271003120000, and a release plans the
--    material of the change of the revision the Nachtrag reports. A repeated
--    release plans nothing twice: plan_job_material answers a source once.
--    Each step and each Annahme touches the job or project of the changed
--    order, and each state change of a Nachtragsangebot its Nachweis, so the
--    pages, the work pack and the lead's view read again.
-- 5. get_work_orders: as in 20270701160000, each order with its changes, their
--    prices and their Nachtrag's state, for the office. get_work_scope: as in
--    20270701160000, followed by each released change of the bound orders,
--    scope only, marked as a change; a job reads its own and its project's
--    changes, not another job's. get_work_extras: as in 20271003120000,
--    each Nachtrag with its Nachtragsangebote. get_offer_extra: the Nachtrag
--    and order an offer prices, for the offer's page.
--
-- Division of work: lib/orders/ and lib/offers/ establish identity, the role
-- and the organization; the functions check the actor again under the locks.
-- The Nachweis is locked before its Nachtrag, as in 20271003120000; an Annahme
-- holds the offer's lock before both. No SQL computes an amount: the change's
-- amounts are the Annahme's, which the server computed.
--
-- Expand-only: two new tables, nine new functions, five new triggers, four
-- replaced functions with their signatures, whose answers only gain keys. A
-- previous build accepts a Nachtragsangebot through the same trigger and
-- shows a released change as one more Auftragsumfang to the field.
--
-- Prevention: Tier 1 (the ledger guards, the checks under the locks, no
-- client grant), Tier 2 supabase/tests/order_changes.sql.

-- 1. The Nachtragsangebot's link and the change's lines.
create table public.order_extra_offers (
  offer_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_extra_id uuid not null,
  -- The Nachweis revision the Nachtrag reported when the offer was written: the scope it prices.
  evidence_revision_id uuid not null,
  -- The order the change adds to: the job's own, else its project's, the oldest first.
  order_id uuid not null,
  created_at timestamptz not null default now(),
  constraint order_extra_offers_offer_fk foreign key (offer_id, organization_id)
    references public.offers (id, organization_id) on delete cascade,
  constraint order_extra_offers_extra_fk foreign key (order_extra_id, organization_id)
    references public.order_extras (id, organization_id) on delete cascade,
  constraint order_extra_offers_revision_fk foreign key (evidence_revision_id, organization_id)
    references public.work_artifact_revisions (id, organization_id) on delete cascade,
  constraint order_extra_offers_order_fk foreign key (order_id, organization_id)
    references public.orders (id, organization_id) on delete cascade,
  constraint order_extra_offers_offer_unique unique (offer_id, organization_id)
);

create index order_extra_offers_organization_id_fk_idx on public.order_extra_offers (organization_id);
create index order_extra_offers_extra_idx on public.order_extra_offers (order_extra_id, organization_id);
create index order_extra_offers_revision_idx on public.order_extra_offers (evidence_revision_id, organization_id);
create index order_extra_offers_order_idx on public.order_extra_offers (order_id, organization_id);

create table public.order_change_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The Annahme of the Nachtragsangebot: the change.
  acceptance_id uuid not null,
  -- The line's place in the change, from 1.
  position integer not null,
  section_number text not null,
  section_title text not null,
  -- The printed number of a priced line; null for a text line.
  number text,
  -- free, text or adjustment, as the Auftragsumfang names it.
  kind text not null,
  name text not null,
  description text not null default '',
  quantity numeric(12, 3),
  unit text,
  unit_label text,
  unit_price_cents bigint,
  price_quantity integer,
  tax_rate_basis_points integer,
  amount_cents bigint,
  price_adjustment jsonb,
  tax_split jsonb,
  item_id uuid,
  -- bedarf or alternative for a chosen option; an Alternativposition names the Position it replaces.
  option text,
  replaces text,
  constraint order_change_lines_acceptance_fk foreign key (acceptance_id, organization_id)
    references public.offer_acceptances (id, organization_id) on delete cascade,
  constraint order_change_lines_item_fk foreign key (item_id, organization_id)
    references public.inventory_items (id, organization_id),
  constraint order_change_lines_position_unique unique (acceptance_id, position),
  constraint order_change_lines_kind_check check (kind ~ '^[a-z][a-z_]{0,30}$'),
  constraint order_change_lines_position_check check (position >= 1)
);

create index order_change_lines_acceptance_idx on public.order_change_lines (acceptance_id, organization_id);
create index order_change_lines_organization_id_fk_idx on public.order_change_lines (organization_id);
create index order_change_lines_item_idx on public.order_change_lines (item_id, organization_id);

-- The server reads and writes both; no signed-in role reads a row or a column.
alter table public.order_extra_offers enable row level security;
revoke all on table public.order_extra_offers from public, anon, authenticated, service_role;
grant select, insert on table public.order_extra_offers to service_role;
alter table public.order_change_lines enable row level security;
revoke all on table public.order_change_lines from public, anon, authenticated, service_role;
grant select, insert on table public.order_change_lines to service_role;

-- Neither changes: no update, no delete but a foreign key's cascade.
create trigger guard_event_ledger_history before update or delete on public.order_extra_offers
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.order_change_lines
  for each row execute function app_private.guard_event_ledger_history();

-- 2. Creates the Nachtragsangebot of the Nachtrag p_extra_id, still at
-- p_expected_version: an offer in „Entwurf“ through create_offer, for the
-- customer, Einsatzort and Ansprechpartner of the Nachtrag's job or project,
-- with that work, titled after the Nachweis. The answer is the offer's id; a
-- call under the attempt key of an earlier one answers that offer.
-- Refusals: invalid_input, not_authorized, order_extra_not_found,
-- order_extra_changed, order_extra_withdrawn, order_extra_declined,
-- extra_offer_open (a Nachtragsangebot of the reported revision stands in
-- „Entwurf“ or „Gesendet“; one of an earlier revision can no longer be
-- accepted and blocks nothing),
-- extra_offer_accepted (the reported revision's Nachtragsangebot was
-- accepted), order_not_found (the work holds no order any more), and those of
-- create_offer.
create function public.create_extra_offer(
  p_actor_id uuid,
  p_organization_id uuid,
  p_extra_id uuid,
  p_expected_version integer,
  p_attempt_key uuid
)
returns uuid
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_extra public.order_extras;
  v_offer_id uuid;
  v_order_id uuid;
  v_title text;
  v_client_id uuid;
  v_site_id uuid;
  v_contact_id uuid;
begin
  if p_actor_id is null or p_organization_id is null or p_extra_id is null or p_expected_version is null
    or p_attempt_key is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  select * into v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id;
  if not found then raise exception 'order_extra_not_found'; end if;
  -- The Nachweis before its Nachtrag, as every step on it.
  perform 1 from public.work_artifacts artifact
  where artifact.organization_id = p_organization_id and artifact.id = v_extra.work_artifact_id for update;
  select * into v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id for update;

  -- The offer-number lock create_offer takes, taken first: a create_offer under the same key
  -- has committed or waits, so the key's owner is known before create_offer could replay it.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':offer-number', 0));
  -- Under the locks an earlier call under this key has committed its offer.
  select link.offer_id into v_offer_id from public.offer_events event
  join public.order_extra_offers link
    on link.organization_id = p_organization_id and link.offer_id = event.offer_id
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
    and event.event_type = 'created' and event.actor_id = p_actor_id and link.order_extra_id = p_extra_id;
  if found then return v_offer_id; end if;
  -- Any other offer's key is not this Nachtragsangebot's: create_offer would answer that offer.
  if exists (
    select 1 from public.offer_events event
    where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key
  ) then
    raise exception 'invalid_input';
  end if;

  if v_extra.version <> p_expected_version then raise exception 'order_extra_changed'; end if;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;
  if v_extra.decision = 'declined' then raise exception 'order_extra_declined'; end if;
  if exists (
    select 1 from public.order_extra_offers link
    join public.offers offer on offer.organization_id = p_organization_id and offer.id = link.offer_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and link.evidence_revision_id = v_extra.evidence_revision_id and offer.status in ('entwurf', 'gesendet')
  ) then
    raise exception 'extra_offer_open';
  end if;
  if exists (
    select 1 from public.order_extra_offers link
    join public.offers offer on offer.organization_id = p_organization_id and offer.id = link.offer_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and link.evidence_revision_id = v_extra.evidence_revision_id and offer.status = 'angenommen'
  ) then
    raise exception 'extra_offer_accepted';
  end if;

  select work_order.id into v_order_id from public.orders work_order
  where work_order.organization_id = p_organization_id
    and (work_order.job_id = v_extra.job_id
      or work_order.project_id = coalesce(v_extra.project_id, (
        select job.project_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = v_extra.job_id)))
  order by work_order.job_id is null, work_order.created_at, work_order.id
  limit 1;
  if v_order_id is null then raise exception 'order_not_found'; end if;

  if v_extra.job_id is not null then
    select job.client_id, job.site_id, job.contact_id into v_client_id, v_site_id, v_contact_id
    from public.jobs job where job.organization_id = p_organization_id and job.id = v_extra.job_id;
  else
    select project.client_id, project.site_id, project.contact_id into v_client_id, v_site_id, v_contact_id
    from public.projects project where project.organization_id = p_organization_id and project.id = v_extra.project_id;
  end if;
  select 'Nachtrag: ' || left(btrim(revision.title), 190) into v_title from public.work_artifact_revisions revision
  where revision.organization_id = p_organization_id and revision.id = v_extra.evidence_revision_id;

  v_offer_id := public.create_offer(p_actor_id, p_organization_id, p_attempt_key, v_title, v_client_id,
    v_site_id, v_contact_id, case when v_extra.job_id is not null then 'job' else 'project' end,
    coalesce(v_extra.job_id, v_extra.project_id));
  insert into public.order_extra_offers (offer_id, organization_id, order_extra_id, evidence_revision_id, order_id)
  values (v_offer_id, p_organization_id, p_extra_id, v_extra.evidence_revision_id, v_order_id);
  -- The work's Nachträge hear of it through their Nachweis.
  update public.work_artifacts artifact set updated_at = now()
  where artifact.organization_id = p_organization_id and artifact.id = v_extra.work_artifact_id;
  return v_offer_id;
end;
$$;
revoke all on function public.create_extra_offer(uuid, uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.create_extra_offer(uuid, uuid, uuid, integer, uuid) to service_role;

-- Where the Nachtrag p_extra_id stood for its Nachweis revision p_revision_id:
-- the decision and price status its newest step on that revision left. A
-- change keeps the state of the revision it priced, so a newer revision,
-- which opens the Nachtrag again, neither hides nor releases it.
create function app_private.order_change_state(p_organization_id uuid, p_extra_id uuid, p_revision_id uuid)
returns table (decision public.order_extra_decision, price_status public.order_extra_price_status)
language sql stable security invoker set search_path = '' as $$
  select event.decision, event.price_status from public.order_extra_events event
  where event.organization_id = p_organization_id and event.order_extra_id = p_extra_id
    and event.revision_id = p_revision_id
  order by event.created_at desc, event.id desc
  limit 1;
$$;
revoke all on function app_private.order_change_state(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.order_change_state(uuid, uuid, uuid) to service_role;

-- Touches the job or project of each order the Nachtrag p_extra_id changed,
-- so the work's pages, the work pack and the lead's view read the order
-- again. Its callers hold the Nachweis and the Nachtrag and call it before
-- they plan material: the work row's write lock comes before
-- plan_job_material's share lock on the job, so two releases on one job
-- queue instead of deadlocking.
create function app_private.touch_order_change_work(p_organization_id uuid, p_extra_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  -- The Nachtrag's own job first, as a job edit takes it before its lead's row: no project or lead row is
  -- held while plan_job_material and the job's trigger reach for it.
  perform 1 from public.jobs job
  join public.order_extras extra on extra.organization_id = job.organization_id and extra.job_id = job.id
  where extra.organization_id = p_organization_id and extra.id = p_extra_id
  for no key update of job;
  update public.jobs job set updated_at = now()
  from public.order_extra_offers link
  join public.orders work_order on work_order.organization_id = link.organization_id and work_order.id = link.order_id
  where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
    and job.organization_id = p_organization_id and job.id = work_order.job_id
    and exists (select 1 from public.offer_acceptances acceptance
      where acceptance.organization_id = p_organization_id and acceptance.offer_id = link.offer_id);
  update public.projects project set updated_at = now()
  from public.order_extra_offers link
  join public.orders work_order on work_order.organization_id = link.organization_id and work_order.id = link.order_id
  where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
    and project.organization_id = p_organization_id and project.id = work_order.project_id
    and exists (select 1 from public.offer_acceptances acceptance
      where acceptance.organization_id = p_organization_id and acceptance.offer_id = link.offer_id);
  -- A project row has no lead trigger: its lead's view hears the change through the holding.
  perform app_private.touch_work_lead_of_projects(p_organization_id, array(
    select work_order.project_id from public.order_extra_offers link
    join public.orders work_order on work_order.organization_id = link.organization_id and work_order.id = link.order_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and work_order.project_id is not null));
end;
$$;
revoke all on function app_private.touch_order_change_work(uuid, uuid)
  from public, anon, authenticated, service_role;

-- Plans the article lines of the Nachtrag p_extra_id's change of the revision
-- it reports now on its job or project, each through plan_job_material with the line as source, as an
-- order's conversion does: a line in another unit than its article's or
-- without a positive quantity plans nothing. Its callers hold the Nachtrag's
-- lock and checked the actor; a line planned before answers its first line.
create function app_private.plan_order_change_material(
  p_organization_id uuid,
  p_actor_id uuid,
  p_extra_id uuid
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_extra public.order_extras;
  v_line record;
begin
  select * into strict v_extra from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id = p_extra_id;
  for v_line in
    select line.id, line.item_id, line.quantity
    from public.order_extra_offers link
    join public.offer_acceptances acceptance
      on acceptance.organization_id = p_organization_id and acceptance.offer_id = link.offer_id
    join public.order_change_lines line
      on line.organization_id = p_organization_id and line.acceptance_id = acceptance.id
    join public.inventory_items item on item.organization_id = p_organization_id and item.id = line.item_id
    where link.organization_id = p_organization_id and link.order_extra_id = p_extra_id
      and link.evidence_revision_id = v_extra.evidence_revision_id
      and line.unit = item.unit and line.quantity > 0
    order by acceptance.created_at, line.position
  loop
    perform public.plan_job_material(p_organization_id, p_actor_id, v_extra.job_id, v_extra.project_id,
      v_line.item_id, v_line.quantity, null, null, 'order_change_line', v_line.id);
  end loop;
end;
$$;
-- Only its two callers reach it: decide_order_extra and the Annahme's trigger, both as the owner.
revoke all on function app_private.plan_order_change_material(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- 3. The Annahme of a Nachtragsangebot, in its own call: the Nachtrag agreed at
-- the accepted net and the change's lines. An Annahme of any other offer
-- passes unchanged.
create function app_private.record_order_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_link public.order_extra_offers;
  v_extra public.order_extras;
  v_offer_number text;
begin
  select * into v_link from public.order_extra_offers link
  where link.organization_id = new.organization_id and link.offer_id = new.offer_id;
  if not found then return null; end if;
  select * into strict v_extra from public.order_extras extra
  where extra.organization_id = new.organization_id and extra.id = v_link.order_extra_id;
  -- accept_offer holds the offer; then the Nachweis before its Nachtrag.
  perform 1 from public.work_artifacts artifact
  where artifact.organization_id = new.organization_id and artifact.id = v_extra.work_artifact_id for update;
  select * into v_extra from public.order_extras extra
  where extra.organization_id = new.organization_id and extra.id = v_link.order_extra_id for update;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;
  if v_extra.decision = 'declined' then raise exception 'order_extra_declined'; end if;
  -- A new revision of the Nachweis is a new scope, which this offer did not price.
  if v_extra.evidence_revision_id <> v_link.evidence_revision_id then raise exception 'order_extra_changed'; end if;
  if new.net_cents not between 0 and 100000000 then raise exception 'order_extra_amount_invalid'; end if;

  insert into public.order_change_lines (
    organization_id, acceptance_id, position, section_number, section_title, number, kind, name, description,
    quantity, unit, unit_label, unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents,
    item_id, option, replaces, price_adjustment, tax_split
  )
  select new.organization_id, new.id,
    row_number() over (order by section.ordinality, line.ordinality),
    section.value ->> 'number', section.value ->> 'title', line.value ->> 'number', line.value ->> 'kind',
    line.value ->> 'name', coalesce(line.value ->> 'description', ''), (line.value ->> 'quantity')::numeric,
    line.value ->> 'unit', line.value ->> 'unitLabel', (line.value ->> 'unitPriceCents')::bigint,
    (line.value ->> 'priceQuantity')::integer, (line.value ->> 'taxRateBasisPoints')::integer,
    (line.value ->> 'amountCents')::bigint, (line.value ->> 'itemId')::uuid, line.value ->> 'option',
    line.value ->> 'replaces', line.value -> 'adjustment', line.value -> 'taxSplit'
  from jsonb_array_elements(new.scope) with ordinality section(value, ordinality)
  cross join lateral jsonb_array_elements(section.value -> 'positions') with ordinality line(value, ordinality);

  update public.order_extras extra set
    price_status = 'agreed',
    amount_cents = new.net_cents,
    version = extra.version + 1,
    updated_at = now()
  where extra.organization_id = new.organization_id and extra.id = v_extra.id
  returning * into v_extra;
  select offer.offer_number into v_offer_number from public.offers offer
  where offer.organization_id = new.organization_id and offer.id = new.offer_id;
  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, resulting_version
  ) values (
    new.organization_id, v_extra.id, 'agreed', v_extra.evidence_revision_id,
    'Nachtragsangebot ' || v_offer_number || ' angenommen', v_extra.lead_state, v_extra.decision,
    v_extra.price_status, v_extra.amount_cents, new.recorded_by, v_extra.version
  );
  perform app_private.touch_order_change_work(new.organization_id, v_extra.id);
  if v_extra.decision = 'released' then
    perform app_private.plan_order_change_material(new.organization_id, new.recorded_by, v_extra.id);
  end if;
  update public.work_artifacts artifact set updated_at = now()
  where artifact.organization_id = new.organization_id and artifact.id = v_extra.work_artifact_id;
  return null;
end;
$$;
revoke all on function app_private.record_order_change() from public, anon, authenticated;
create trigger record_order_change after insert on public.offer_acceptances
  for each row execute function app_private.record_order_change();

-- A Nachtragsangebot changes its order: it never becomes work of its own, and
-- its Annahme stands with its change.
create function app_private.guard_extra_offer_order()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if tg_table_name = 'orders' then
    if exists (
      select 1 from public.order_extra_offers link
      where link.organization_id = new.organization_id and link.offer_id = new.offer_id
    ) then
      raise exception 'extra_offer_not_convertible';
    end if;
  elsif exists (
    select 1 from public.offer_acceptances acceptance
    join public.order_extra_offers link
      on link.organization_id = acceptance.organization_id and link.offer_id = acceptance.offer_id
    where acceptance.organization_id = new.organization_id and acceptance.id = new.acceptance_id
  ) then
    raise exception 'offer_converted';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_extra_offer_order() from public, anon, authenticated;
create trigger guard_extra_offer_order before insert on public.orders
  for each row execute function app_private.guard_extra_offer_order();
create trigger guard_extra_offer_order before insert on public.offer_acceptance_withdrawals
  for each row execute function app_private.guard_extra_offer_order();

-- A Nachtragsangebot of a revision the Nachweis no longer reports is not sent:
-- its Annahme would be refused. send_offer holds the offer; the Nachweis and
-- then the Nachtrag are locked, as for an Annahme, so a submission of a newer
-- revision either committed before the check or waits for the send.
create function app_private.guard_extra_offer_send()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_link public.order_extra_offers;
  v_artifact_id uuid;
  v_revision_id uuid;
begin
  select * into v_link from public.order_extra_offers link
  where link.organization_id = new.organization_id and link.offer_id = new.offer_id;
  if not found then return new; end if;
  select extra.work_artifact_id into v_artifact_id from public.order_extras extra
  where extra.organization_id = new.organization_id and extra.id = v_link.order_extra_id;
  perform 1 from public.work_artifacts artifact
  where artifact.organization_id = new.organization_id and artifact.id = v_artifact_id for update;
  select extra.evidence_revision_id into v_revision_id from public.order_extras extra
  where extra.organization_id = new.organization_id and extra.id = v_link.order_extra_id for update;
  if v_revision_id <> v_link.evidence_revision_id then raise exception 'order_extra_changed'; end if;
  return new;
end;
$$;
revoke all on function app_private.guard_extra_offer_send() from public, anon, authenticated;
create trigger guard_extra_offer_send before insert on public.offer_revisions
  for each row execute function app_private.guard_extra_offer_send();

-- A Nachtragsangebot's sending, closing or Annahme touches its Nachweis, so the
-- Nachträge section, which lists it with its state, reads again.
create function app_private.touch_extra_offer_nachweis()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.work_artifacts artifact set updated_at = now()
  from public.order_extra_offers link
  join public.order_extras extra on extra.organization_id = link.organization_id and extra.id = link.order_extra_id
  where link.organization_id = new.organization_id and link.offer_id = new.id
    and artifact.organization_id = new.organization_id and artifact.id = extra.work_artifact_id;
  return null;
end;
$$;
revoke all on function app_private.touch_extra_offer_nachweis() from public, anon, authenticated;
create trigger touch_extra_offer_nachweis after update of status on public.offers
  for each row when (old.status is distinct from new.status)
  execute function app_private.touch_extra_offer_nachweis();

-- 4. As in 20271003120000; a release plans the material of the Nachtrag's changes.
create or replace function public.decide_order_extra(
  p_organization_id uuid,
  p_actor_id uuid,
  p_extra_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_step text,
  p_reason text,
  p_amount_cents bigint
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_artifact_id uuid;
  v_extra public.order_extras%rowtype;
  v_existing public.order_extra_events%rowtype;
  v_step public.order_extra_event_type;
  v_decision public.order_extra_decision;
  v_price_status public.order_extra_price_status;
  v_amount bigint;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if p_step is null or p_step not in ('priced', 'agreed', 'released', 'disputed', 'declined')
    or (p_step in ('priced', 'agreed') and p_amount_cents is null)
    or (p_step in ('disputed', 'declined') and coalesce(length(v_reason), 0) < 3)
  then raise exception 'invalid_input'; end if;
  v_step := p_step::public.order_extra_event_type;

  -- Hold the membership through the lock waits and the write.
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id for share;
  if not app_private.is_work_artifact_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;

  select extra.work_artifact_id into v_artifact_id from public.order_extras extra
  where extra.id = p_extra_id and extra.organization_id = p_organization_id;
  if not found then raise exception 'order_extra_not_found'; end if;
  perform 1 from public.work_artifacts artifact
  where artifact.id = v_artifact_id and artifact.organization_id = p_organization_id for update;
  select * into v_extra from public.order_extras extra
  where extra.id = p_extra_id and extra.organization_id = p_organization_id for update;

  select * into v_existing from public.order_extra_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key;
  if found then
    if v_existing.order_extra_id <> p_extra_id or v_existing.event_type <> v_step
      or v_existing.actor_id is distinct from p_actor_id then
      raise exception 'order_extra_attempt_conflict';
    end if;
    return jsonb_build_object('version', v_existing.resulting_version, 'replay', true);
  end if;
  if v_extra.version is distinct from p_expected_version then raise exception 'order_extra_changed'; end if;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;

  v_decision := case v_step when 'released' then 'released' when 'declined' then 'declined'
    else v_extra.decision end;
  v_price_status := case v_step when 'priced' then 'priced' when 'agreed' then 'agreed'
    when 'disputed' then 'disputed' else v_extra.price_status end;
  v_amount := case when v_step in ('priced', 'agreed') then p_amount_cents else v_extra.amount_cents end;
  if v_decision = v_extra.decision and v_price_status = v_extra.price_status
    and v_amount is not distinct from v_extra.amount_cents then
    raise exception 'order_extra_unchanged';
  end if;

  update public.order_extras extra set
    decision = v_decision,
    price_status = v_price_status,
    amount_cents = v_amount,
    version = extra.version + 1,
    updated_at = now()
  where extra.id = p_extra_id
  returning * into v_extra;
  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, attempt_key, resulting_version
  ) values (
    p_organization_id, p_extra_id, v_step, v_extra.evidence_revision_id,
    case when v_step in ('disputed', 'declined', 'released') then v_reason end,
    v_extra.lead_state, v_extra.decision, v_extra.price_status, v_extra.amount_cents,
    p_actor_id, p_attempt_key, v_extra.version
  );
  -- A released change is work to do: its articles become the work's planned material.
  perform app_private.touch_order_change_work(p_organization_id, p_extra_id);
  if v_step = 'released' then
    perform app_private.plan_order_change_material(p_organization_id, p_actor_id, p_extra_id);
  end if;
  update public.work_artifacts artifact set updated_at = now()
  where artifact.id = v_artifact_id and artifact.organization_id = p_organization_id;
  return jsonb_build_object('version', v_extra.version, 'replay', false);
end;
$$;

-- 5. The orders of the job or project p_work_id as in 20270701160000, each
-- with its changes, oldest first: the accepted Nachtragsangebot, its Annahme
-- and Auftragsumfang with prices and totals, the title of the Nachweis
-- revision it priced, and the decision and price status of that revision.
create or replace function public.get_work_orders(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', work_order.id,
      'offerId', offer.id,
      'offerNumber', offer.offer_number,
      'revision', acceptance.revision,
      'acceptedByName', acceptance.accepted_by_name,
      'acceptedOn', acceptance.accepted_on,
      'convertedAt', work_order.created_at,
      'convertedBy', (select jsonb_build_object('firstName', profile.first_name,
          'lastName', profile.last_name, 'email', profile.email)
        from public.profiles profile where profile.id = work_order.created_by),
      'scope', acceptance.scope,
      'netCents', acceptance.net_cents,
      'taxCents', acceptance.tax_cents,
      'grossCents', acceptance.gross_cents,
      'changes', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'acceptanceId', change.id,
            'offerId', change_offer.id,
            'offerNumber', change_offer.offer_number,
            'revision', change.revision,
            'acceptedByName', change.accepted_by_name,
            'acceptedOn', change.accepted_on,
            'scope', change.scope,
            'netCents', change.net_cents,
            'taxCents', change.tax_cents,
            'grossCents', change.gross_cents,
            'extraTitle', revision.title,
            'decision', state.decision,
            'priceStatus', state.price_status
          ) order by change.created_at, change.id), '[]'::jsonb)
        from public.order_extra_offers link
        join public.offer_acceptances change
          on change.organization_id = p_organization_id and change.offer_id = link.offer_id
        join public.offers change_offer
          on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
        join public.work_artifact_revisions revision
          on revision.organization_id = p_organization_id and revision.id = link.evidence_revision_id
        cross join lateral app_private.order_change_state(p_organization_id, link.order_extra_id,
          link.evidence_revision_id) state
        where link.organization_id = p_organization_id and link.order_id = work_order.id
      )
    ) order by work_order.created_at, work_order.id), '[]'::jsonb)
  from public.orders work_order
  join public.offers offer
    on offer.id = work_order.offer_id and offer.organization_id = p_organization_id
  join public.offer_acceptances acceptance
    on acceptance.id = work_order.acceptance_id and acceptance.organization_id = p_organization_id
  where work_order.organization_id = p_organization_id
    and ((p_kind = 'job' and work_order.job_id = p_work_id)
      or (p_kind = 'project' and work_order.project_id = p_work_id));
$$;

-- The scope of the job or project p_work_id for the field and the project
-- lead as in 20270701160000: the orders bound to it and, for a job, to its
-- project, then each change of those orders released for the revision it
-- priced, marked `change`; on a job, a change from another job's Nachweis is
-- left out. Never a price, a cost or a total, and the same lines are left out.
create or replace function public.get_work_scope(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with bound_orders as (
    select work_order.id, work_order.created_at, offer.offer_number,
      case when work_order.job_id is not null then 'job' else 'project' end as work_kind
    from public.orders work_order
    join public.offers offer
      on offer.id = work_order.offer_id and offer.organization_id = p_organization_id
    where work_order.organization_id = p_organization_id
      and ((p_kind = 'job' and (work_order.job_id = p_work_id or work_order.project_id = (
          select job.project_id from public.jobs job
          where job.organization_id = p_organization_id and job.id = p_work_id)))
        or (p_kind = 'project' and work_order.project_id = p_work_id))
  ),
  bound as (
    select bound_orders.id as order_id, null::uuid as acceptance_id, bound_orders.created_at,
      bound_orders.offer_number, bound_orders.work_kind
    from bound_orders
    union all
    select null, change.id, change.created_at, change_offer.offer_number, bound_orders.work_kind
    from bound_orders
    join public.order_extra_offers link
      on link.organization_id = p_organization_id and link.order_id = bound_orders.id
    join public.order_extras extra
      on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
    join public.offer_acceptances change
      on change.organization_id = p_organization_id and change.offer_id = link.offer_id
    join public.offers change_offer
      on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
    cross join lateral app_private.order_change_state(p_organization_id, extra.id, link.evidence_revision_id) state
    where state.decision = 'released'
      -- On a job, a change of its project's order from another job's Nachweis stays with that job.
      and (p_kind = 'project' or extra.project_id is not null or extra.job_id = p_work_id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'offerNumber', bound.offer_number,
      'workKind', bound.work_kind,
      'sections', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'number', section.section_number, 'title', section.section_title, 'lines', section.lines)
          order by section.first_position), '[]'::jsonb)
        from (
          select line.section_number, line.section_title, min(line.position) as first_position,
            jsonb_agg(jsonb_build_object('number', line.number, 'kind', line.kind, 'name', line.name,
              'description', line.description, 'quantity', line.quantity::text, 'unitLabel', line.unit_label)
              order by line.position) as lines
          from (
            select order_line.section_number, order_line.section_title, order_line.position, order_line.number,
              order_line.kind, order_line.name, order_line.description, order_line.quantity,
              order_line.unit_label, order_line.amount_cents
            from public.order_lines order_line
            where order_line.organization_id = p_organization_id and order_line.order_id = bound.order_id
            union all
            select change_line.section_number, change_line.section_title, change_line.position,
              change_line.number, change_line.kind, change_line.name, change_line.description,
              change_line.quantity, change_line.unit_label, change_line.amount_cents
            from public.order_change_lines change_line
            where change_line.organization_id = p_organization_id
              and change_line.acceptance_id = bound.acceptance_id
          ) line
          where line.kind <> 'adjustment'
            and (line.kind = 'text' or (line.kind = 'free' and line.amount_cents >= 0 and line.quantity >= 0))
          group by line.section_number, line.section_title
        ) section
      )
    ) || case when bound.acceptance_id is not null then '{"change": true}'::jsonb else '{}'::jsonb end
    order by bound.acceptance_id is not null, bound.created_at, coalesce(bound.order_id, bound.acceptance_id)),
    '[]'::jsonb)
  from bound;
$$;

-- The Nachträge of the job or project p_work_id as in 20271003120000, each
-- with its Nachtragsangebote, oldest first: number, state and whether it
-- prices the revision the Nachtrag reports now.
create or replace function public.get_work_extras(p_organization_id uuid, p_kind text, p_work_id uuid, p_limit integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', extra.id,
      'artifactId', extra.work_artifact_id,
      'version', extra.version,
      'leadState', extra.lead_state,
      'decision', extra.decision,
      'priceStatus', extra.price_status,
      'amountCents', extra.amount_cents,
      'createdAt', extra.created_at,
      'revisionNumber', revision.revision_number,
      'title', revision.title,
      'changeDescription', change.change_description,
      'requestedBy', change.requested_by_context,
      'authorizationState', change.authorization_state,
      'authorizedBy', change.authorized_by,
      'authorizationChannel', change.authorization_channel,
      'authorizedOn', change.authorized_on,
      'priceBasis', change.price_basis,
      'scheduleImpact', change.schedule_impact,
      'events', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', step.id,
            'type', step.event_type,
            'reason', step.reason,
            'priceStatus', step.price_status,
            'amountCents', step.amount_cents,
            'createdAt', step.created_at,
            'revisionNumber', step.revision_number,
            'actor', (select jsonb_build_object('firstName', profile.first_name,
                'lastName', profile.last_name, 'email', profile.email)
              from public.profiles profile where profile.id = step.actor_id)
          ) order by step.created_at, step.id), '[]'::jsonb)
        from (
          select event.*, event_revision.revision_number
          from public.order_extra_events event
          join public.work_artifact_revisions event_revision
            on event_revision.id = event.revision_id and event_revision.organization_id = p_organization_id
          where event.organization_id = p_organization_id and event.order_extra_id = extra.id
          order by event.created_at, event.id
          limit p_limit + 1
        ) step
      ),
      'offers', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'offerId', priced.offer_id,
            'offerNumber', priced.offer_number,
            'status', priced.status,
            'current', priced.evidence_revision_id = extra.evidence_revision_id
          ) order by priced.created_at, priced.offer_id), '[]'::jsonb)
        from (
          select link.offer_id, link.evidence_revision_id, link.created_at, offer.offer_number, offer.status
          from public.order_extra_offers link
          join public.offers offer on offer.organization_id = p_organization_id and offer.id = link.offer_id
          where link.organization_id = p_organization_id and link.order_extra_id = extra.id
          order by link.created_at, link.offer_id
          limit p_limit + 1
        ) priced
      )
    ) order by extra.created_at desc, extra.id), '[]'::jsonb)
  from (
    select * from public.order_extras candidate
    where candidate.organization_id = p_organization_id
      and ((p_kind = 'job' and candidate.job_id = p_work_id)
        or (p_kind = 'project' and candidate.project_id = p_work_id))
    order by candidate.created_at desc, candidate.id
    limit p_limit + 1
  ) extra
  join public.work_artifact_revisions revision
    on revision.id = extra.evidence_revision_id and revision.organization_id = p_organization_id
  join public.work_artifact_change_details change
    on change.revision_id = revision.id and change.organization_id = p_organization_id;
$$;

-- The Nachtrag the offer p_offer_id prices, for the offer's page: its
-- Nachweis's title, whether that is the revision the Nachtrag reports now,
-- and the work with what its route needs; null for any other offer.
create function public.get_offer_extra(p_organization_id uuid, p_offer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'extraId', link.order_extra_id,
    'title', revision.title,
    'current', link.evidence_revision_id = extra.evidence_revision_id,
    'orderOfferNumber', order_offer.offer_number,
    'work', jsonb_build_object(
      'kind', case when extra.job_id is not null then 'job' else 'project' end,
      'workId', coalesce(extra.job_id, extra.project_id),
      'number', coalesce(job.job_number, project.project_number),
      'title', coalesce(job.title, project.name),
      'projectNumber', job_project.project_number))
  from public.order_extra_offers link
  join public.order_extras extra on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
  join public.work_artifact_revisions revision
    on revision.organization_id = p_organization_id and revision.id = link.evidence_revision_id
  join public.orders work_order on work_order.organization_id = p_organization_id and work_order.id = link.order_id
  join public.offers order_offer
    on order_offer.organization_id = p_organization_id and order_offer.id = work_order.offer_id
  left join public.jobs job on job.organization_id = p_organization_id and job.id = extra.job_id
  left join public.projects job_project
    on job_project.organization_id = p_organization_id and job_project.id = job.project_id
  left join public.projects project on project.organization_id = p_organization_id and project.id = extra.project_id
  where link.organization_id = p_organization_id and link.offer_id = p_offer_id;
$$;
revoke all on function public.get_offer_extra(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_offer_extra(uuid, uuid) to service_role;
