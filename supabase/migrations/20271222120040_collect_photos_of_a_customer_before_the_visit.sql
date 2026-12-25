-- The automation „Fotos vor der Fahrt“: the office gives a caller a personal link, and the case shows how far
-- the customer got (werk-flow/werkflow-planning#1276).
--
-- 1. automation_releases: one row per organization WerkFlow released the automations to. Without a row the
--    organization has no sidebar entry, no page and no action, and its customers' links answer like unknown ones.
-- 2. photo_cases: one row per customer. It stores when each stage was reached and never the stage, which
--    lib/photo-cases/stages.ts computes. request_id names the Anfrage a sent case became.
-- 3. photo_case_tokens: the links and the codes to read out, as hashes only. Several hold at once, so a
--    further link never ends the first one.
-- 4. create_photo_case, issue_photo_case_link and delete_photo_case, each in one transaction.
-- 5. get_caller_memberships also tells the office whether its organization has the release, so the app's start
--    needs no request of its own for it.
--
-- Expand-only: three new tables and their functions, and one more field in the answer of get_caller_memberships.
--
-- Prevention: Tier 1 (the checks, RLS, the policy and the grants), Tier 2 supabase/tests/photo_cases.sql.

create table public.automation_releases (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  released_at timestamptz not null default now()
);

create table public.photo_cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_name text not null check (length(btrim(customer_name)) between 1 and 200),
  customer_phone text check (length(btrim(customer_phone)) between 1 and 100),
  -- The key of the dialog that created the case: a repeat answers with the same one.
  attempt_key uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The latest link; the reminder counts from here.
  link_issued_at timestamptz not null default now(),
  link_opened_at timestamptz,
  photos_at timestamptz,
  checked_at timestamptz,
  received_at timestamptz,
  request_id uuid,
  constraint photo_cases_id_organization_key unique (id, organization_id),
  constraint photo_cases_attempt_key unique (organization_id, attempt_key),
  constraint photo_cases_request_key unique (request_id, organization_id),
  constraint photo_cases_request_fk foreign key (request_id, organization_id)
    references public.client_requests (id, organization_id) on delete set null (request_id),
  constraint photo_cases_request_needs_receipt check (request_id is null or received_at is not null)
);
create index photo_cases_organization_created_idx on public.photo_cases (organization_id, created_at desc, id desc);
create index photo_cases_created_by_idx on public.photo_cases (created_by);

create trigger photo_cases_set_updated_at before update on public.photo_cases
  for each row execute function public.set_updated_at();

create table public.photo_case_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  case_id uuid not null,
  kind text not null check (kind in ('link', 'code')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references public.photo_cases (id, organization_id) on delete cascade
);
create index photo_case_tokens_case_idx on public.photo_case_tokens (case_id, organization_id);
create index photo_case_tokens_organization_idx on public.photo_case_tokens (organization_id);

alter table public.automation_releases enable row level security;
alter table public.photo_cases enable row level security;
alter table public.photo_case_tokens enable row level security;
revoke all on public.automation_releases, public.photo_cases, public.photo_case_tokens
  from public, anon, authenticated, service_role;
-- No action writes a release: WerkFlow's own tools give and end it with the service role.
grant select, insert, delete on public.automation_releases to service_role;
grant select, insert, update, delete on public.photo_cases to service_role;
grant select, insert on public.photo_case_tokens to service_role;

-- Admin and Büro hear of a change through these three columns; the server reads the customer and the times.
create policy "Managers can view photo cases in their orgs" on public.photo_cases
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));
grant select (id, organization_id, updated_at) on public.photo_cases to authenticated;

alter table public.photo_cases replica identity using index photo_cases_id_organization_key;
alter publication supabase_realtime add table public.photo_cases;
create trigger emit_realtime_deletion after delete on public.photo_cases
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- The actor is an effective Admin or Büro member until commit, in an organization with the release.
-- Refusals: not_authorized, automation_not_released.
create function app_private.require_photo_case_actor(p_organization_id uuid, p_actor_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not exists (select 1 from public.automation_releases release where release.organization_id = p_organization_id) then
    raise exception 'automation_not_released';
  end if;
end;
$$;
revoke all on function app_private.require_photo_case_actor(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.require_photo_case_actor(uuid, uuid) to service_role;

-- A link for 14 days and a code to read out for 24 hours. The caller holds the case's row.
create function app_private.add_photo_case_tokens(
  p_organization_id uuid, p_case_id uuid, p_link_hash text, p_code_hash text
)
returns void language sql security invoker set search_path = '' as $$
  insert into public.photo_case_tokens (organization_id, case_id, kind, token_hash, expires_at)
  values
    (p_organization_id, p_case_id, 'link', p_link_hash, now() + interval '14 days'),
    (p_organization_id, p_case_id, 'code', p_code_hash, now() + interval '24 hours');
$$;
revoke all on function app_private.add_photo_case_tokens(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function app_private.add_photo_case_tokens(uuid, uuid, text, text) to service_role;

-- A customer's case with its first link and code. The server cannot show a link twice, because only its hash is
-- stored: a repeat under the same key is a further link for the case the first call made.
-- Refusals: invalid_input, attempt_changed, and those of issue_photo_case_link.
create function public.create_photo_case(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_customer_name text,
  p_customer_phone text,
  p_link_hash text,
  p_code_hash text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_case_id uuid;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'create_photo_case',
    jsonb_build_object('customerName', p_customer_name, 'customerPhone', p_customer_phone));
  if not v_first then
    select photo_case.id into v_case_id from public.photo_cases photo_case
    where photo_case.organization_id = p_organization_id and photo_case.attempt_key = p_attempt_key;
    perform public.issue_photo_case_link(p_actor_id, p_organization_id, v_case_id, p_link_hash, p_code_hash);
    return;
  end if;
  insert into public.photo_cases (organization_id, customer_name, customer_phone, attempt_key, created_by)
  values (p_organization_id, btrim(p_customer_name), nullif(btrim(p_customer_phone), ''), p_attempt_key, p_actor_id)
  returning id into v_case_id;
  perform app_private.add_photo_case_tokens(p_organization_id, v_case_id, p_link_hash, p_code_hash);
end;
$$;
revoke all on function public.create_photo_case(uuid, uuid, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_photo_case(uuid, uuid, uuid, text, text, text, text) to service_role;

-- A further link and code for a customer who has not sent anything yet. The earlier ones stay valid.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_received.
create function public.issue_photo_case_link(
  p_actor_id uuid,
  p_organization_id uuid,
  p_case_id uuid,
  p_link_hash text,
  p_code_hash text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_received_at timestamptz;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  select photo_case.received_at into v_received_at from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if v_received_at is not null then raise exception 'photo_case_received'; end if;
  update public.photo_cases photo_case set link_issued_at = now()
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
  perform app_private.add_photo_case_tokens(p_organization_id, p_case_id, p_link_hash, p_code_hash);
end;
$$;
revoke all on function public.issue_photo_case_link(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.issue_photo_case_link(uuid, uuid, uuid, text, text) to service_role;

-- Deletes a case that became no Anfrage, with its links and codes.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_has_request.
create function public.delete_photo_case(p_actor_id uuid, p_organization_id uuid, p_case_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_request_id uuid;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  select photo_case.request_id into v_request_id from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if v_request_id is not null then raise exception 'photo_case_has_request'; end if;
  delete from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
end;
$$;
revoke all on function public.delete_photo_case(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_photo_case(uuid, uuid, uuid) to service_role;

-- As in 20271222120005_read_the_callers_memberships_in_one_call.sql, and the release for Admin and Büro. The grants
-- stay as they are.
create or replace function app_private.get_caller_memberships()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', caller.id,
    -- The rows of loadMembershipCandidates (lib/data/cached.ts), only where the
    -- person has effective access: RLS shows them no other organization either.
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'organization_id', member.organization_id,
        'role', member.role,
        'joined_at', member.joined_at,
        'organizations', jsonb_build_object(
          'id', organization.id,
          'name', organization.name,
          'unique_code', organization.unique_code,
          -- For the office's sidebar entry. A field worker gets null, so their browser learns nothing of the release.
          'automation_releases', case when member.role in ('admin', 'buero') then (
            select jsonb_build_object('organization_id', release.organization_id)
            from public.automation_releases release where release.organization_id = organization.id
          ) end,
          'employee_records', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', employee.id,
              'user_id', employee.user_id,
              'personnel_access_lifecycles', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'state', lifecycle.state,
                  'scheduled_state', lifecycle.scheduled_state,
                  'scheduled_for', lifecycle.scheduled_for
                ))
                from public.personnel_access_lifecycles lifecycle
                where lifecycle.employee_record_id = employee.id
                  and lifecycle.organization_id = employee.organization_id
              ), '[]'::jsonb),
              'personnel_onboarding_requirements', coalesce((
                select jsonb_agg(jsonb_build_object('id', requirement.id))
                from public.personnel_onboarding_requirements requirement
                where requirement.employee_record_id = employee.id
                  and requirement.organization_id = employee.organization_id
                  and requirement.blocks_access
                  and requirement.state not in ('fulfilled', 'waived', 'cancelled')
              ), '[]'::jsonb)
            ))
            from public.employee_records employee
            where employee.organization_id = member.organization_id
              and employee.user_id = member.user_id
          ), '[]'::jsonb)
        )
      ) order by member.joined_at, member.organization_id)
      from public.organization_members member
      join public.organizations organization on organization.id = member.organization_id
      where member.user_id = caller.id
        and app_private.p1_24_has_effective_access(member.organization_id, caller.id)
    ), '[]'::jsonb)
  )
  from (select auth.uid() as id) caller
  where caller.id is not null;
$$;
