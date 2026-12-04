-- One retry key answers one attempt (werk-flow/werkflow-planning#803). A Server
-- Action's write function that takes a retry key claims it here after its
-- actor check, with a hash of the request it carries. A retry of the same
-- request finds its claim and answers the first result; the same key with a
-- changed request, another operation or another actor is refused, so a lost
-- answer never turns a changed save into a silent success.
-- lib/conventions/database-function-races.test.ts refuses a function with a
-- retry key that does not claim it, or claims it before its actor check.

-- No role reads or writes a claim: only the helper below, as its owner. A
-- deleted actor leaves the key claimed by nobody, so no other actor's repeat
-- matches it.
create table app_private.write_attempts (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  attempt_key uuid not null,
  operation text not null,
  actor_id uuid references auth.users (id) on delete set null,
  request_hash text not null,
  primary key (organization_id, attempt_key)
);
create index write_attempts_actor_id_idx on app_private.write_attempts (actor_id);
alter table app_private.write_attempts enable row level security;
revoke all on table app_private.write_attempts from public, anon, authenticated, service_role;

-- Claims `p_attempt_key` for one call of `p_operation` by `p_actor_id` with
-- `p_request`, the call's parameters apart from actor, organization and key;
-- `p_operation` is the calling function's name, in any case. A first call inserts the
-- claim and returns true; a concurrent call under the same key waits for it
-- to commit or roll back. A refused write rolls its claim back with it, so
-- only a written attempt holds its key. A repeat with the same operation,
-- actor and request returns false, and the caller answers its stored result;
-- anything else raises `attempt_changed`. The actor must be a member of the
-- organization, whatever the caller checked before.
create function app_private.claim_write_attempt(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_operation text,
  p_request jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_claim app_private.write_attempts;
begin
  if p_organization_id is null or p_actor_id is null or p_attempt_key is null
    or lower(coalesce(p_operation, '')) !~ '^[a-z_][a-z0-9_]*$' or p_request is null
  then
    raise exception 'invalid_input';
  end if;
  if not exists (select 1 from public.organization_members member
      where member.organization_id = p_organization_id and member.user_id = p_actor_id)
  then
    raise exception 'not_authorized';
  end if;
  -- jsonb keeps one spelling of a request: key order and whitespace do not change the hash.
  v_hash := encode(extensions.digest(p_request::text, 'sha256'), 'hex');
  insert into app_private.write_attempts (organization_id, attempt_key, operation, actor_id, request_hash)
  values (p_organization_id, p_attempt_key, lower(p_operation), p_actor_id, v_hash)
  on conflict (organization_id, attempt_key) do nothing;
  if found then return true; end if;
  select * into v_claim from app_private.write_attempts claim
  where claim.organization_id = p_organization_id and claim.attempt_key = p_attempt_key;
  if v_claim.operation is distinct from lower(p_operation) or v_claim.actor_id is distinct from p_actor_id
    or v_claim.request_hash is distinct from v_hash
  then
    raise exception 'attempt_changed';
  end if;
  return false;
end;
$$;
revoke all on function app_private.claim_write_attempt(uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.claim_write_attempt(uuid, uuid, uuid, text, jsonb) to service_role;

-- A customer's conditions (20270601100000): a repeat compared only the
-- customer, so a retry with changed discounts or prices answered the first
-- version as if it had stored them. The claim now refuses it.
create or replace function public.record_client_price_condition(
  p_actor_id uuid,
  p_organization_id uuid,
  p_client_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_valid_from date,
  p_material_discount_tenths integer,
  p_arbeit_discount_tenths integer,
  p_anfahrt_discount_tenths integer,
  p_leistung_prices jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_client public.clients;
  v_earlier public.client_price_conditions;
  v_newest integer;
  v_condition_id uuid;
  v_updated_at timestamptz;
  v_first_attempt boolean;
begin
  if p_actor_id is null or p_organization_id is null or p_client_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_version < 0 or p_valid_from is null
    or jsonb_typeof(p_leistung_prices) is distinct from 'array'
  then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from jsonb_array_elements(p_leistung_prices) entry
      where coalesce(entry ->> 'leistungId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(entry -> 'salePriceCents') is distinct from 'number')
    or (select count(*) from jsonb_array_elements(p_leistung_prices))
      <> (select count(distinct lower(entry ->> 'leistungId')) from jsonb_array_elements(p_leistung_prices) entry)
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first_attempt := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'record_client_price_condition', jsonb_build_object(
      'clientId', p_client_id, 'expectedVersion', p_expected_version, 'validFrom', p_valid_from,
      'materialDiscountTenths', p_material_discount_tenths, 'arbeitDiscountTenths', p_arbeit_discount_tenths,
      'anfahrtDiscountTenths', p_anfahrt_discount_tenths, 'leistungPrices', p_leistung_prices));
  select * into v_client from public.clients client
  where client.organization_id = p_organization_id and client.id = p_client_id
  for no key update;
  if not found then raise exception 'client_not_found'; end if;

  -- A matched claim: the first call under this key committed this request's version. A version
  -- written before claims existed has no claim, so its stored values are compared instead.
  select * into v_earlier from public.client_price_conditions condition
  where condition.organization_id = p_organization_id and condition.attempt_key = p_attempt_key;
  if found then
    if v_first_attempt and (v_earlier.client_id is distinct from p_client_id
      or v_earlier.created_by is distinct from p_actor_id
      or v_earlier.version is distinct from p_expected_version + 1
      or v_earlier.valid_from is distinct from p_valid_from
      or v_earlier.material_discount_tenths is distinct from p_material_discount_tenths
      or v_earlier.arbeit_discount_tenths is distinct from p_arbeit_discount_tenths
      or v_earlier.anfahrt_discount_tenths is distinct from p_anfahrt_discount_tenths
      or exists (
        (select (entry ->> 'leistungId')::uuid, (entry ->> 'salePriceCents')::integer
          from jsonb_array_elements(p_leistung_prices) entry
        except
        select own.leistung_id, own.sale_price_cents from public.client_price_condition_leistungen own
          where own.organization_id = p_organization_id and own.condition_id = v_earlier.id)
        union all
        (select own.leistung_id, own.sale_price_cents from public.client_price_condition_leistungen own
          where own.organization_id = p_organization_id and own.condition_id = v_earlier.id
        except
        select (entry ->> 'leistungId')::uuid, (entry ->> 'salePriceCents')::integer
          from jsonb_array_elements(p_leistung_prices) entry)))
    then
      raise exception 'attempt_changed';
    end if;
    return jsonb_build_object('conditionId', v_earlier.id, 'version', v_earlier.version,
      'clientId', p_client_id, 'updatedAt', v_client.updated_at);
  end if;

  if v_client.archived_at is not null then raise exception 'client_archived'; end if;
  select coalesce(max(condition.version), 0) into v_newest from public.client_price_conditions condition
  where condition.organization_id = p_organization_id and condition.client_id = p_client_id;
  if v_newest <> p_expected_version then raise exception 'condition_changed'; end if;
  if exists (select 1 from jsonb_array_elements(p_leistung_prices) entry
      where not exists (select 1 from public.leistungen leistung
        where leistung.id = (entry ->> 'leistungId')::uuid and leistung.organization_id = p_organization_id))
  then
    raise exception 'leistung_not_found';
  end if;

  insert into public.client_price_conditions (
    organization_id, client_id, version, valid_from, material_discount_tenths, arbeit_discount_tenths,
    anfahrt_discount_tenths, attempt_key, created_by
  ) values (
    p_organization_id, p_client_id, v_newest + 1, p_valid_from, p_material_discount_tenths,
    p_arbeit_discount_tenths, p_anfahrt_discount_tenths, p_attempt_key, p_actor_id
  ) returning id into v_condition_id;
  insert into public.client_price_condition_leistungen (organization_id, condition_id, leistung_id, sale_price_cents)
  select p_organization_id, v_condition_id, (entry ->> 'leistungId')::uuid, (entry ->> 'salePriceCents')::integer
  from jsonb_array_elements(p_leistung_prices) entry;
  -- The customer's row is the published owning root: its change tells open pages of the new version.
  -- No master data field changes, so the master history records nothing.
  -- Its stamp goes back with the answer, so the saving tab knows the echo of its own save.
  update public.clients client set updated_at = now()
  where client.organization_id = p_organization_id and client.id = p_client_id
  returning client.updated_at into v_updated_at;
  return jsonb_build_object('conditionId', v_condition_id, 'version', v_newest + 1,
    'clientId', p_client_id, 'updatedAt', v_updated_at);
end;
$$;
