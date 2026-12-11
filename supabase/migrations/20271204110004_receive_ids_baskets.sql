-- A wholesaler shop's basket, returned through IDS Connect to a one-time
-- return address (werk-flow/werkflow-planning#829, part 1 of #736).
--
-- 1. inventory_ids_baskets holds one row per shop opening. The return address
--    carries a random token; the row keeps only its SHA-256 (token_hash) and
--    binds organization, opening user, wholesaler, supplier and one target
--    (job, project or Lager). The public route handler
--    app/api/ids/warenkorb/[token]/route.ts trusts only the token and takes
--    all five from the row, never from the post. The token works once and
--    for at most 45 minutes, which the expiry check enforces: its path can
--    reach the platform's request logs, and IDS Connect has no other way back
--    (owner, Owner queue 13 on werk-flow/werkflow-planning#15). The shop
--    opening (a later step of #736) writes the row with its expiry, and
--    receive_ids_basket claims it under its row lock only while it is offen
--    and unexpired.
-- 2. A received basket is stored, not yet an order: header and lines as the
--    parser kept them (no address, contact, long text or reference number;
--    lib/ids/basket-xml.ts), at most 500 lines. The office's takeover into an
--    order follows in a later step.
-- 3. A target, supplier or organization deleted takes its baskets with it: a
--    basket bound to a deleted target can never be taken over, and the shop
--    still holds it.
-- 4. Server-only: RLS on without a policy, every client grant revoked,
--    service_role only reads (the org export). Only receive_ids_basket, a
--    definer function, completes a row, and it touches the organization's
--    inventory_page_signals row so open inventory views read again.

create table public.inventory_ids_baskets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- A key of lib/wholesaler-access/known-wholesalers.ts, as on the connection.
  wholesaler_key text not null check (wholesaler_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  supplier_id uuid not null,
  job_id uuid,
  project_id uuid,
  location_id uuid,
  -- Attribution without a foreign key, as the inventory ledgers keep it.
  opened_by uuid not null,
  opened_at timestamptz not null default now(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  state text not null default 'offen' check (state in ('offen', 'empfangen', 'fehlgeschlagen')),
  received_at timestamptz,
  -- bestellt: the shop says it also placed the order; warenkorb otherwise.
  return_kind text check (return_kind in ('warenkorb', 'bestellt')),
  -- The shop sent no known return flag, so warenkorb is an assumption.
  return_flag_missing boolean,
  header jsonb check (header is null or jsonb_typeof(header) = 'object'),
  lines jsonb check (lines is null or jsonb_typeof(lines) = 'array'),
  line_count integer check (line_count between 1 and 500),
  -- leer: no lines; unlesbar: body or XML refused; zu_gross: over the size or line cap;
  -- kein_zugriff: the opening user is no longer Admin or Büro with effective access.
  failure text check (failure in ('leer', 'unlesbar', 'zu_gross', 'kein_zugriff')),
  constraint inventory_ids_baskets_one_target check (num_nonnulls(job_id, project_id, location_id) = 1),
  constraint inventory_ids_baskets_expiry check (
    expires_at > opened_at and expires_at <= opened_at + interval '45 minutes'),
  constraint inventory_ids_baskets_receipt check ((state = 'offen') = (received_at is null)),
  constraint inventory_ids_baskets_failure check ((state = 'fehlgeschlagen') = (failure is not null)),
  constraint inventory_ids_baskets_content check (
    case state
      when 'empfangen' then return_kind is not null and return_flag_missing is not null
        and header is not null and lines is not null and line_count = jsonb_array_length(lines)
      else return_kind is null and return_flag_missing is null
        and header is null and lines is null and line_count is null
    end
  ),
  unique (id, organization_id),
  -- Every reference stays inside the organization (data-model.md, tenant boundary).
  foreign key (supplier_id, organization_id)
    references public.inventory_suppliers (id, organization_id) on delete cascade,
  foreign key (job_id, organization_id) references public.jobs (id, organization_id) on delete cascade,
  foreign key (project_id, organization_id) references public.projects (id, organization_id) on delete cascade,
  foreign key (location_id, organization_id)
    references public.inventory_locations (id, organization_id) on delete cascade
);
create index inventory_ids_baskets_list_idx
  on public.inventory_ids_baskets (organization_id, state, opened_at desc);
create index inventory_ids_baskets_supplier_idx on public.inventory_ids_baskets (supplier_id, organization_id);
create index inventory_ids_baskets_job_idx on public.inventory_ids_baskets (job_id, organization_id)
  where job_id is not null;
create index inventory_ids_baskets_project_idx on public.inventory_ids_baskets (project_id, organization_id)
  where project_id is not null;
create index inventory_ids_baskets_location_idx on public.inventory_ids_baskets (location_id, organization_id)
  where location_id is not null;

alter table public.inventory_ids_baskets enable row level security;
revoke all on table public.inventory_ids_baskets from public, anon, authenticated, service_role;
grant select on table public.inventory_ids_baskets to service_role;

-- The shop's post to the return address. p_token_hash is the SHA-256 of the
-- path's token; nothing else in the call names a row. A refused post passes
-- its p_failure (unlesbar or zu_gross) and no content, and still uses the
-- token up: only its holder could send it. A post with content passes the
-- return kind, the header object and the lines array (at most 500; none
-- stores the basket as fehlgeschlagen, leer).
--
-- The claim locks the row, then checks that it is still offen and unexpired by
-- the wall clock, and only then changes it, so a second post, also a
-- concurrent one, matches nothing.
-- Before it, the opening user must still be Admin or Büro with effective
-- access; otherwise the row is used up as kein_zugriff and stores no content.
-- Answers {outcome, basketId, failure}: outcome unbekannt (unknown, used or
-- expired, alike) with neither, or empfangen or fehlgeschlagen with the
-- basket's id and, for fehlgeschlagen, the failure code.
create function public.receive_ids_basket(
  p_token_hash text,
  p_return_kind text,
  p_return_flag_missing boolean,
  p_header jsonb,
  p_lines jsonb,
  p_failure text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_organization_id uuid;
  v_opened_by uuid;
  v_allowed boolean;
  v_state text;
  v_failure text;
  v_basket_id uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input';
  end if;
  if p_failure is not null then
    if p_failure not in ('unlesbar', 'zu_gross') or p_return_kind is not null
      or p_return_flag_missing is not null or p_header is not null or p_lines is not null then
      raise exception 'invalid_input';
    end if;
  elsif p_return_kind is null or p_return_kind not in ('warenkorb', 'bestellt')
    or p_return_flag_missing is null
    or p_header is null or jsonb_typeof(p_header) <> 'object'
    or p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500
    or exists (select 1 from jsonb_array_elements(p_lines) line where jsonb_typeof(line) <> 'object') then
    raise exception 'invalid_input';
  end if;

  select basket.organization_id, basket.opened_by into v_organization_id, v_opened_by
  from public.inventory_ids_baskets basket
  where basket.token_hash = p_token_hash and basket.state = 'offen' and basket.expires_at > now();
  if not found then
    return jsonb_build_object('outcome', 'unbekannt', 'basketId', null, 'failure', null);
  end if;

  -- The opening user's role and access, held until commit as an Admin's login
  -- save holds them: a suspension writes the access lifecycle under this
  -- advisory lock (set_personnel_access_transition).
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(
    v_organization_id::text || ':p1-24-access:' || record.id::text, 0
  ))
  from public.employee_records record
  where record.organization_id = v_organization_id and record.user_id = v_opened_by;
  perform 1 from public.organization_members member
  where member.organization_id = v_organization_id and member.user_id = v_opened_by
    and member.role in ('admin', 'buero')
  for share;
  -- At the wall clock, after the locks: a suspension that took effect while
  -- this post waited counts.
  v_allowed := found
    and app_private.p1_24_has_effective_access(v_organization_id, v_opened_by, pg_catalog.clock_timestamp());

  v_failure := case
    when not v_allowed then 'kein_zugriff'
    when p_failure is not null then p_failure
    when jsonb_array_length(p_lines) = 0 then 'leer'
  end;
  v_state := case when v_failure is null then 'empfangen' else 'fehlgeschlagen' end;

  -- The claim: lock the row first, then read the wall clock. A post that waited
  -- here on another post sees a committed claim as no longer offen, and after
  -- a rolled-back one, or after the access lock, it checks the expiry again.
  select basket.id into v_basket_id
  from public.inventory_ids_baskets basket
  where basket.token_hash = p_token_hash and basket.state = 'offen'
  for update;
  if not found or (
    select basket.expires_at <= pg_catalog.clock_timestamp()
    from public.inventory_ids_baskets basket where basket.id = v_basket_id
  ) then
    return jsonb_build_object('outcome', 'unbekannt', 'basketId', null, 'failure', null);
  end if;

  update public.inventory_ids_baskets basket set
    state = v_state,
    received_at = now(),
    failure = v_failure,
    return_kind = case when v_failure is null then p_return_kind end,
    return_flag_missing = case when v_failure is null then p_return_flag_missing end,
    header = case when v_failure is null then p_header end,
    lines = case when v_failure is null then p_lines end,
    line_count = case when v_failure is null then jsonb_array_length(p_lines) end
  where basket.id = v_basket_id;

  if v_state = 'empfangen' then
    insert into public.inventory_page_signals (organization_id)
    values (v_organization_id)
    on conflict (organization_id) do update set updated_at = now();
  end if;
  return jsonb_build_object('outcome', v_state, 'basketId', v_basket_id, 'failure', v_failure);
end;
$$;

revoke all on function public.receive_ids_basket(text, text, boolean, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.receive_ids_basket(text, text, boolean, jsonb, jsonb, text) to service_role;
