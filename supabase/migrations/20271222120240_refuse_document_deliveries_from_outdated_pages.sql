-- An invoice, an offer or a Servicebericht that a colleague had already sent went out a second time from a page opened
-- before (werk-flow/werkflow-planning#1586). The office now sends and records through two functions that compare the
-- attempts its page showed. Safe for the previous release: request_document_delivery and record_manual_delivery, which
-- they call, stay as they are, and that release ignores the list's new `attempts`.

-- Refuses a delivery from a page that does not show every attempt of the document, a retry of an older delivery
-- included. The row lock excludes the one lock_delivery_document takes, so two sends, or a send and a retry, run one
-- after the other. A document that is not there has no row to lock; the caller's own read refuses it. Refusals:
-- deliveries_changed, read_committed_required.
create function app_private.refuse_unseen_deliveries(
  p_organization_id uuid, p_subject_kind text, p_subject_id uuid, p_shown_attempts bigint
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  -- Else a wait for another session would end with the old snapshot and miss the delivery that session wrote.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  if p_subject_kind = 'invoice' then
    perform 1 from public.invoices invoice
    where invoice.id = p_subject_id and invoice.organization_id = p_organization_id
    for no key update;
  elsif p_subject_kind = 'service_report' then
    perform 1 from public.maintenance_due_work due_work
    where due_work.organization_id = p_organization_id and due_work.id = (
      select report.maintenance_due_work_id from public.maintenance_service_reports report
      where report.id = p_subject_id and report.organization_id = p_organization_id)
    for no key update;
  elsif p_subject_kind = 'offer_revision' then
    perform 1 from public.offers offer
    where offer.organization_id = p_organization_id and offer.id = (
      select revision.offer_id from public.offer_revisions revision
      where revision.id = p_subject_id and revision.organization_id = p_organization_id)
    for no key update;
  end if;
  if (select coalesce(sum(delivery.attempts), 0) from public.document_deliveries delivery
    where delivery.organization_id = p_organization_id and delivery.subject_kind = p_subject_kind
      and (delivery.invoice_id = p_subject_id or delivery.service_report_id = p_subject_id
        or delivery.offer_revision_id = p_subject_id)) is distinct from p_shown_attempts
  then
    raise exception 'deliveries_changed';
  end if;
end $$;
revoke all on function app_private.refuse_unseen_deliveries(uuid, text, uuid, bigint) from public, anon, authenticated;
grant execute on function app_private.refuse_unseen_deliveries(uuid, text, uuid, bigint) to service_role;

-- request_document_delivery for a page that showed p_shown_attempts attempts. Refusals: attempt_changed and those of
-- refuse_unseen_deliveries and request_document_delivery.
create function public.request_shown_document_delivery(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_subject_kind text, p_subject_id uuid,
  p_document_id uuid, p_recipient_email text, p_email_subject text, p_message_text text, p_sender_name text,
  p_from_header text, p_reply_to text, p_shown_attempts bigint
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- The shown attempts are no part of the claimed request: a repeat answers the first send, whatever went out since.
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'request_shown_document_delivery', jsonb_build_array(p_subject_kind, p_subject_id, p_document_id,
      p_recipient_email, p_email_subject, p_message_text));
  if v_first then
    perform app_private.refuse_unseen_deliveries(p_organization_id, p_subject_kind, p_subject_id, p_shown_attempts);
  end if;
  return public.request_document_delivery(p_actor_id, p_organization_id, p_attempt_key, p_subject_kind, p_subject_id,
    p_document_id, p_recipient_email, p_email_subject, p_message_text, p_sender_name, p_from_header, p_reply_to);
end $$;
revoke all on function public.request_shown_document_delivery(
  uuid, uuid, uuid, text, uuid, uuid, text, text, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.request_shown_document_delivery(
  uuid, uuid, uuid, text, uuid, uuid, text, text, text, text, text, text, bigint) to service_role;

-- record_manual_delivery for a page that showed p_shown_attempts attempts. Refusals: attempt_changed and those of
-- refuse_unseen_deliveries and record_manual_delivery.
create function public.record_shown_manual_delivery(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_subject_kind text, p_subject_id uuid,
  p_document_id uuid, p_note text, p_shown_attempts bigint
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'record_shown_manual_delivery', jsonb_build_array(p_subject_kind, p_subject_id, p_document_id, p_note));
  if v_first then
    perform app_private.refuse_unseen_deliveries(p_organization_id, p_subject_kind, p_subject_id, p_shown_attempts);
  end if;
  return public.record_manual_delivery(
    p_actor_id, p_organization_id, p_attempt_key, p_subject_kind, p_subject_id, p_document_id, p_note);
end $$;
revoke all on function public.record_shown_manual_delivery(uuid, uuid, uuid, text, uuid, uuid, text, bigint)
  from public, anon, authenticated;
grant execute on function public.record_shown_manual_delivery(uuid, uuid, uuid, text, uuid, uuid, text, bigint)
  to service_role;

-- As in 20270602090000_send_offer_revisions_through_document_delivery.sql, with `attempts`: every attempt of the
-- document, those of deliveries beyond p_limit included.
create or replace function public.list_document_deliveries(
  p_organization_id uuid,
  p_subject_kind text,
  p_subject_id uuid,
  p_limit integer
)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.document_deliveries delivery
      where delivery.organization_id = p_organization_id and delivery.subject_kind = p_subject_kind
        and (delivery.invoice_id = p_subject_id or delivery.service_report_id = p_subject_id
          or delivery.offer_revision_id = p_subject_id)),
    'attempts', (select coalesce(sum(delivery.attempts), 0) from public.document_deliveries delivery
      where delivery.organization_id = p_organization_id and delivery.subject_kind = p_subject_kind
        and (delivery.invoice_id = p_subject_id or delivery.service_report_id = p_subject_id
          or delivery.offer_revision_id = p_subject_id)),
    'rows', coalesce((
      select jsonb_agg(row_data order by created_at desc, id desc)
      from (
        select delivery.created_at, delivery.id, jsonb_build_object(
          'id', delivery.id,
          'channel', delivery.channel,
          'state', delivery.state,
          'recipient', delivery.recipient_email,
          'subject', delivery.email_subject,
          'note', delivery.note,
          'attempts', delivery.attempts,
          'failureCode', delivery.failure_code,
          'outcomeUnknown', delivery.outcome_unknown_at is not null,
          'createdAt', delivery.created_at,
          'sentAt', delivery.dispatched_at,
          'createdBy', nullif(btrim(concat_ws(' ', profile.first_name, profile.last_name)), ''),
          'retryFrom', case
            when delivery.channel = 'email' and delivery.state = 'failed' then delivery.updated_at
            when delivery.channel = 'email' and delivery.state = 'sending'
              then delivery.updated_at + interval '10 minutes'
          end,
          'retryUntil', case
            when delivery.channel = 'email' and delivery.state <> 'sent'
              then delivery.created_at + interval '23 hours'
          end
        ) as row_data
        from public.document_deliveries delivery
        left join public.profiles profile on profile.id = delivery.created_by
        where delivery.organization_id = p_organization_id and delivery.subject_kind = p_subject_kind
          and (delivery.invoice_id = p_subject_id or delivery.service_report_id = p_subject_id
          or delivery.offer_revision_id = p_subject_id)
        order by delivery.created_at desc, delivery.id desc
        limit greatest(1, least(p_limit, 200))
      ) page
    ), '[]')
  );
$$;
revoke all on function public.list_document_deliveries(uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.list_document_deliveries(uuid, text, uuid, integer) to service_role;
