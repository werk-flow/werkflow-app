-- Expand-only. The office issues a link independently of whether it can send it.
create table public.message_senders (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  sms_sender text check (sms_sender collate "C" ~ '^[A-Za-z0-9 ]{1,11}$' and sms_sender collate "C" ~ '[A-Za-z]'),
  whatsapp_sender text check (btrim(whatsapp_sender) <> '')
);
alter table public.message_senders enable row level security;
revoke all on public.message_senders from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.message_senders to service_role;

create table public.message_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  case_id uuid,
  channel text not null check (channel in ('sms','whatsapp')),
  purpose text not null default 'photo_link' check (purpose = 'photo_link'),
  attempt_key uuid not null,
  state text not null default 'sending' check (state in ('sending','sent','delivered','failed','unknown')),
  parts integer not null check (parts > 0 and (channel = 'sms' or parts = 1)),
  reserved_micro_usd bigint not null check (reserved_micro_usd >= 0),
  provider_id text check (provider_id ~ '^[a-zA-Z0-9_-]{1,80}$'),
  failure_code text check (failure_code in ('message_refused','message_not_configured','delivery_failed','no_answer')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (organization_id, attempt_key),
  constraint message_deliveries_identity unique (id, organization_id),
  foreign key (case_id, organization_id) references public.photo_cases (id, organization_id) on delete set null (case_id),
  check ((state in ('failed','unknown')) = (failure_code is not null)),
  check ((reserved_micro_usd = 0) = (state = 'failed' and provider_id is null))
);
create index message_deliveries_case_idx on public.message_deliveries (case_id, organization_id, created_at);
create index message_deliveries_month_idx on public.message_deliveries (created_at);
create index message_deliveries_pending_idx on public.message_deliveries (organization_id, updated_at)
  where state in ('sending','sent');

alter table public.message_deliveries enable row level security;
revoke all on public.message_deliveries from public, anon, authenticated, service_role;
grant select, insert on public.message_deliveries to service_role;
grant select (id, organization_id, case_id, state) on public.message_deliveries to authenticated;
create policy "Office sees delivery signals for released organizations" on public.message_deliveries
  for select to authenticated
  -- The membership read includes a release only for an effective office member.
  using (organization_id in (
    select (membership #>> '{organizations,automation_releases,organization_id}')::uuid
    from jsonb_array_elements((select app_private.get_caller_memberships())->'memberships') membership
  ));

alter table public.message_deliveries replica identity using index message_deliveries_identity;
alter publication supabase_realtime add table public.message_deliveries;
create trigger emit_realtime_deletion after delete on public.message_deliveries
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- Organization deletion removes every delivery. Keep just the anonymous total for the shared cap.
create table app_private.deleted_message_charges (
  month_start timestamptz primary key,
  reserved_micro_usd bigint not null check (reserved_micro_usd > 0)
);
alter table app_private.deleted_message_charges enable row level security;
revoke all on app_private.deleted_message_charges from public, anon, authenticated, service_role;
grant select on app_private.deleted_message_charges to service_role;

create function app_private.keep_deleted_message_charge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app_private.deleted_message_charges as charges (month_start,reserved_micro_usd)
    values (date_trunc('month',old.created_at,'Europe/Berlin'),old.reserved_micro_usd)
    on conflict (month_start) do update
      set reserved_micro_usd=charges.reserved_micro_usd+excluded.reserved_micro_usd;
  return old;
end;
$$;
revoke all on function app_private.keep_deleted_message_charge() from public, anon, authenticated, service_role;
create trigger keep_deleted_message_charge after delete on public.message_deliveries
  for each row when (old.reserved_micro_usd>0) execute function app_private.keep_deleted_message_charge();

-- Only the caller that inserted the row gets a sender. A replay gets a state, never permission to send.
-- retry-key: own-comparison — the global spending lock orders claims by organization and key, checking case and channel independently of each fresh link's text
create function public.reserve_message_delivery(
  p_organization_id uuid, p_actor_id uuid, p_case_id uuid, p_link_hash text,
  p_attempt_key uuid, p_channel text, p_parts integer
)
returns table (delivery_id uuid, outcome text, sender text)
language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases;
  v_previous public.message_deliveries;
  v_sender text;
  v_cost bigint;
  v_now timestamptz;
  v_month_start timestamptz;
  v_global bigint;
  v_local bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('message_deliveries:global_budget',0));
  perform app_private.require_photo_case_actor(p_organization_id,p_actor_id);
  v_case := app_private.lock_unsent_photo_case(p_organization_id,p_link_hash);
  if v_case.id is distinct from p_case_id then raise exception 'photo_link_invalid'; end if;

  select d.* into v_previous from public.message_deliveries d
    where d.organization_id=p_organization_id and d.attempt_key=p_attempt_key;
  if found then
    if v_previous.case_id is distinct from p_case_id or v_previous.channel is distinct from p_channel then
      raise exception 'attempt_changed';
    end if;
    return query select v_previous.id, v_previous.state, null::text;
    return;
  end if;
  v_cost := case when p_channel='sms' and p_parts>0 then 112000::bigint*p_parts
                 when p_channel='whatsapp' and p_parts=1 then 60000 end;
  if v_cost is null then
    return query select null::uuid, 'price_unknown'::text, null::text;
    return;
  end if;
  select case p_channel when 'sms' then s.sms_sender else s.whatsapp_sender end into v_sender
    from public.message_senders s where s.organization_id=p_organization_id for share;
  if v_sender is null then
    return query select null::uuid, 'sender_missing'::text, null::text;
    return;
  end if;
  v_now := clock_timestamp();
  if (select count(*) from public.message_deliveries d where d.organization_id=p_organization_id
      and d.case_id=p_case_id and d.created_at>v_now-interval '24 hours') >= 3 then
    return query select null::uuid, 'case_limit'::text, null::text;
    return;
  end if;
  -- One snapshot counts a concurrent deletion on exactly one side of the transfer.
  v_month_start := date_trunc('month',v_now,'Europe/Berlin');
  select coalesce(sum(d.reserved_micro_usd),0) +
    coalesce((select c.reserved_micro_usd from app_private.deleted_message_charges c where c.month_start=v_month_start),0),
    coalesce(sum(d.reserved_micro_usd) filter (where d.organization_id=p_organization_id),0)
    into v_global,v_local from public.message_deliveries d
    where d.created_at>=v_month_start;
  if v_global+v_cost>40000000 or v_local+v_cost>8000000 then
    return query select null::uuid, 'budget_exhausted'::text, null::text;
    return;
  end if;
  insert into public.message_deliveries (organization_id,case_id,channel,attempt_key,parts,reserved_micro_usd,created_at)
    values (p_organization_id,p_case_id,p_channel,p_attempt_key,p_parts,v_cost,v_now)
    returning id into delivery_id;
  return query select delivery_id, 'sending'::text, v_sender;
end;
$$;
revoke all on function public.reserve_message_delivery(uuid,uuid,uuid,text,uuid,text,integer)
  from public, anon, authenticated;
grant execute on function public.reserve_message_delivery(uuid,uuid,uuid,text,uuid,text,integer) to service_role;

-- The server records what happened even if the actor or release has gone away in the meantime.
-- Only this transition can free money. A refusal after acceptance is never a refund.
create function public.record_message_result(
  p_organization_id uuid, p_delivery_id uuid, p_outcome text, p_provider_id text, p_failure_code text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_row public.message_deliveries;
begin
  select * into strict v_row from public.message_deliveries
    where organization_id=p_organization_id and id=p_delivery_id for update;
  if v_row.state in ('delivered','failed','unknown') then return v_row.state; end if;
  if v_row.state='sent' and (p_outcome not in ('delivered','failed') or p_provider_id is distinct from v_row.provider_id)
    then return v_row.state; end if;
  if (case p_outcome
    when 'refused' then p_provider_id is null and p_failure_code in ('message_refused','message_not_configured')
    when 'unknown' then p_provider_id is null and p_failure_code='no_answer'
    when 'failed' then p_provider_id is not null and p_failure_code='delivery_failed'
    else p_outcome in ('sent','delivered') and p_provider_id is not null and p_failure_code is null
  end) is not true then raise exception 'invalid_message_result'; end if;
  update public.message_deliveries set
    state=case when p_outcome='refused' then 'failed' else p_outcome end,
    provider_id=p_provider_id, failure_code=p_failure_code, updated_at=clock_timestamp(),
    reserved_micro_usd=case when p_outcome='refused' then 0 else reserved_micro_usd end
    where organization_id=p_organization_id and id=p_delivery_id returning state into v_row.state;
  return v_row.state;
end;
$$;
revoke all on function public.record_message_result(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.record_message_result(uuid,uuid,text,text,text) to service_role;

-- A dead worker cannot schedule its own recovery. The clock only settles existing rows and never sends.
create function app_private.advance_message_deliveries(p_organization_id uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.message_deliveries set state='unknown',failure_code='no_answer',updated_at=clock_timestamp()
    where organization_id=p_organization_id and state='sending' and updated_at<=now()-interval '15 minutes';
  update public.message_deliveries set state='delivered',updated_at=clock_timestamp()
    where organization_id=p_organization_id and state='sent' and provider_id like 'simulated-%'
      and updated_at<=now()-interval '1 minute';
$$;
revoke all on function app_private.advance_message_deliveries(uuid) from public, anon, authenticated, service_role;
select cron.schedule('werkflow-message-results','* * * * *',$job$
  select app_private.advance_message_deliveries(pending.organization_id)
  from (select distinct organization_id from public.message_deliveries where state in ('sending','sent')) pending
$job$);
