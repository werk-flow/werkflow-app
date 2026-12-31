-- Preserve invoker rights, empty search paths and office-only execution through service_role.
alter function app_private.assign_supplier_credit_note(uuid, uuid, uuid, uuid, integer, uuid, bigint, bigint, bigint, boolean) set schema public;
alter function app_private.expect_supplier_credit(uuid, uuid, uuid, uuid, integer, bigint, text, boolean) set schema public;
alter function app_private.get_credit_notes_for_expected_credit(uuid, uuid, uuid) set schema public;
alter function app_private.get_expected_credits_for_note(uuid, uuid, uuid) set schema public;
alter function app_private.list_expected_supplier_credits(uuid, uuid, uuid) set schema public;
alter function app_private.settle_expected_supplier_credit(uuid, uuid, uuid, uuid, text, bigint, uuid, integer, text) set schema public;

-- Claim the request before the write and require exactly one persisted id on replay.

create or replace function public.assign_supplier_credit_note(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_credit_note_version integer,
  p_expected_credit_id uuid, p_expected_open_cents bigint, p_expected_covered_cents bigint,
  p_expected_set_off_cents bigint, p_approve boolean default false
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'assign_supplier_credit_note',
    jsonb_build_array(p_credit_note_id, p_credit_note_version, p_expected_credit_id, p_expected_open_cents,
      p_expected_covered_cents, p_expected_set_off_cents, p_approve)) then
    select entry.id into strict v_id from public.supplier_expected_credit_entries entry
    where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_supplier_credit_assignment(p_actor_id, p_organization_id, p_attempt_key, p_credit_note_id,
    p_credit_note_version, p_expected_credit_id, p_expected_open_cents, p_expected_covered_cents,
    p_expected_set_off_cents, p_approve);
end $$;

create or replace function public.expect_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_expected_version integer,
  p_gross_cents bigint, p_reason text, p_approve boolean default false
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_version integer := p_expected_version;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'expect_supplier_credit',
    jsonb_build_array(p_supplier_invoice_id, p_expected_version, p_gross_cents, p_reason, p_approve)) then
    select credit.id into strict v_id from public.supplier_expected_credits credit
    where credit.organization_id = p_organization_id and credit.attempt_key = p_attempt_key;
    return v_id;
  end if;
  if p_approve then
    v_version := app_private.write_supplier_invoice_decision(p_actor_id, p_organization_id, p_supplier_invoice_id,
      p_expected_version, p_attempt_key, 'approve', null);
  end if;
  return app_private.write_expected_supplier_credit(p_actor_id, p_organization_id, p_attempt_key,
    p_supplier_invoice_id, v_version, p_gross_cents, p_reason);
end $$;

create or replace function public.settle_expected_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_expected_credit_id uuid, p_kind text,
  p_expected_open_cents bigint, p_credit_note_id uuid default null, p_credit_note_version integer default null,
  p_reason text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'settle_expected_supplier_credit',
    jsonb_build_array(p_expected_credit_id, p_kind, p_expected_open_cents, p_credit_note_id, p_credit_note_version,
      p_reason)) then
    select entry.id into strict v_id from public.supplier_expected_credit_entries entry
    where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_expected_supplier_credit_entry(p_actor_id, p_organization_id, p_attempt_key,
    p_expected_credit_id, p_kind, p_expected_open_cents, p_credit_note_id, p_credit_note_version, p_reason);
end $$;
