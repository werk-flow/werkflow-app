-- Drops the unused table public.organization_join_attempts
-- (werk-flow/werkflow-planning#311). The shared rate limiter counts the join
-- attempts (public.consume_rate_limit, limit `organization_join_per_user`).

-- As in delete_the_login_of_a_former_member, without the delete from this
-- table. The owner, the grants and the trigger stay.
create or replace function app_private.erase_deleted_login()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_rule text;
begin
  -- The row lock of the update that fired this holds off every new access.
  v_rule := public.read_login_deletion_rule(new.id);
  if v_rule not in ('keep_record', 'erase') then
    raise exception 'login_deletion_refused' using detail = v_rule;
  end if;

  -- The app ends what Stripe bills before it asks for the deletion. A payment
  -- recorded since then refuses it, and the retry ends that one too. Whoever
  -- needs both rows locks the login first, so this wait ends.
  perform 1 from public.werkflow_subscriptions where reserved_by = new.id for update;
  if exists (
    select 1 from public.werkflow_subscriptions
    where reserved_by = new.id and linked_at is null and runs_subscription
  ) then
    raise exception 'login_deletion_refused' using detail = 'runs_subscription';
  end if;

  delete from public.organization_user_preferences where user_id = new.id;
  delete from public.organization_join_requests where user_id = new.id;
  delete from public.account_deletion_requests where user_id = new.id;
  delete from public.email_change_challenges where user_id = new.id;
  delete from app_private.email_change_send_windows where user_id = new.id;
  delete from public.attention_read_states where user_id = new.id;
  delete from public.attention_events where user_id = new.id;
  delete from public.problem_report_signals where user_id = new.id;
  delete from public.field_sync_refusals where user_id = new.id;
  delete from public.subscriptions where user_id = new.id;
  -- Outside the retention run a report goes only with its reporter's account:
  -- this is that case, though the profile stays.
  perform pg_catalog.set_config('app.problem_report_retention', 'on', true);
  delete from public.problem_reports where reporter_id = new.id;
  perform pg_catalog.set_config('app.problem_report_retention', '', true);
  -- The chats take their items, sent files and approvals along. What a run
  -- cost stays with the company, without the person.
  delete from public.ai_thread_files where user_id = new.id;
  delete from public.ai_memory_proposals where proposed_by = new.id;
  delete from public.ai_memories where user_id = new.id;
  delete from public.ai_threads where user_id = new.id;
  update public.ai_runs set user_id = null where user_id = new.id;
  -- Without its person a reservation takes no late subscription: billing refunds and cancels it.
  update public.werkflow_subscriptions set reserved_by = null where reserved_by = new.id;

  update public.profiles set
    email = null,
    avatar_path = null,
    login_deleted_at = new.deleted_at
  where id = new.id;
  return null;
end;
$$;

-- @destructive: after release baca968a2a70e696becf48f64def69c6c250b053: that release counts join attempts through consume_rate_limit and neither reads nor writes this table
drop table public.organization_join_attempts;
