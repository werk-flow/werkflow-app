-- Admin and Büro issue an Anzahlungsrechnung or an Abschlagsrechnung for an
-- Auftrag or Projekt and see every instalment of that work in one place
-- (werk-flow/werkflow-planning#461, E2c W1a).
--
-- 1. invoices.kind: a plain Rechnung (every existing row, and the default),
--    an Anzahlungsrechnung (before the work) or an Abschlagsrechnung (a part
--    of work done).
-- 2. guard_invoice_kind: the kind never changes after insert, so it is frozen
--    from issue on. A Stornorechnung and a correction take the kind of the
--    invoice they refer to. An instalment names exactly one Auftrag or
--    Projekt of its customer when it is created and when it is issued; that
--    work is its chain, whose instalments the Schlussrechnung deducts later
--    (werk-flow/werkflow-planning#649). Only a deleted work clears it, as
--    for any invoice; such a draft is then refused at issue, and so is a
--    correction of such an issued instalment, while its Storno stands.
-- 3. create_invoice takes the kind in a new signature; the earlier one, as
--    the previous release calls it, creates a plain Rechnung through it.
-- 4. get_invoice_with_line_sources answers the kind and, for an instalment,
--    the issued instalments of its work (up to 200, with their count): number,
--    Rechnungsdatum, kind, net, gross and status, Stornorechnungen aside.
--    list_invoice_page answers the kind of each row.
--
-- The server actions in lib/invoices/ establish identity, role and
-- organization and refuse an instalment without a job or project before the
-- call; create_invoice checks the actor again and that the work belongs to
-- the customer. The server maps the kind to its UNTDID 1001 type code
-- (lib/invoices/issue-model.ts); no SQL here knows a type code.
--
-- Expand-only: a new column with a default and a check, a new trigger, a new
-- create_invoice signature with the old one kept as a wrapper, and two
-- readers whose answers gain keys. Not rollback-safe for instalments: the
-- previous release reads no kind, so after a rollback it would issue an
-- instalment draft, or render a pending instalment original, as type 380.
--
-- Prevention: Tier 1 (the check and the guard), Tier 2
-- supabase/tests/invoice_kinds.sql.

-- 1. The kind.
alter table public.invoices add column kind text not null default 'rechnung';
-- @destructive: after release f5a7807b: the check binds only the new column, which that release never writes and whose default it meets
alter table public.invoices add constraint invoices_kind_check
  check (kind in ('rechnung', 'anzahlungsrechnung', 'abschlagsrechnung')) not valid;

-- 2. The guard. Security definer: it reads the referred invoice and the work whatever the caller reads.
create function app_private.guard_invoice_kind()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    -- A Stornorechnung or a correction is of its invoice's kind and copies its work as it stands.
    if coalesce(new.cancels_invoice_id, new.corrects_invoice_id) is not null then
      new.kind := coalesce((
        select referred.kind from public.invoices referred
        where referred.id = coalesce(new.cancels_invoice_id, new.corrects_invoice_id)
          and referred.organization_id = new.organization_id
      ), new.kind);
      -- A correction is a new draft to issue, so an instalment's needs its work: Korrigieren is refused,
      -- Stornieren stays.
      if new.corrects_invoice_id is not null and new.kind <> 'rechnung'
        and num_nonnulls(new.job_id, new.project_id) <> 1
      then
        raise exception 'invoice_work_required';
      end if;
      return new;
    end if;
  elsif new.kind is distinct from old.kind then
    raise exception 'invoice_kind_fixed';
  end if;
  if new.kind = 'rechnung' or num_nonnulls(new.job_id, new.project_id) = 1 or new.cancels_invoice_id is not null then
    return new;
  end if;
  -- Without its work: never created so, and never issued so.
  if tg_op = 'UPDATE' and not (old.status = 'entwurf' and new.status <> 'entwurf') then
    -- A row whose work stays as it was, such as an issued instalment turning Storniert after its work was deleted.
    if (new.job_id, new.project_id, new.service_case_id)
      is not distinct from (old.job_id, old.project_id, old.service_case_id)
    then
      return new;
    end if;
    -- A deleted work clears its invoices' link, as for any invoice.
    if new.service_case_id is null
      and (old.job_id is null or not exists (
        select 1 from public.jobs job where job.id = old.job_id and job.organization_id = old.organization_id))
      and (old.project_id is null or not exists (
        select 1 from public.projects project
        where project.id = old.project_id and project.organization_id = old.organization_id))
    then
      return new;
    end if;
  end if;
  raise exception 'invoice_work_required';
end;
$$;
revoke all on function app_private.guard_invoice_kind() from public, anon, authenticated;

create trigger guard_invoice_kind before insert or update on public.invoices
  for each row execute function app_private.guard_invoice_kind();

-- 3. A draft of a kind. As in 20270205090000_issue_invoices_with_gapless_numbers.sql, and the kind.
create function public.create_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_kind text
)
returns uuid
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.invoice_events;
  v_archived boolean;
  v_work_client_id uuid;
  v_parties public.work_billing_parties;
  v_invoice_id uuid;
  v_settings public.invoice_settings;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null or p_client_id is null
    or (p_work_kind is null) <> (p_work_id is null)
    or p_work_kind not in ('job', 'project', 'service_case')
    or p_kind is null or p_kind not in ('rechnung', 'anzahlungsrechnung', 'abschlagsrechnung')
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'created' then raise exception 'invalid_input'; end if;
    return v_earlier.invoice_id;
  end if;

  select client.archived_at is not null into v_archived from public.clients client
  where client.id = p_client_id and client.organization_id = p_organization_id
  for share;
  if not found then raise exception 'client_not_found'; end if;
  if v_archived then raise exception 'client_archived'; end if;
  if p_work_kind = 'job' then
    select job.client_id into v_work_client_id from public.jobs job
    where job.id = p_work_id and job.organization_id = p_organization_id for share;
  elsif p_work_kind = 'project' then
    select project.client_id into v_work_client_id from public.projects project
    where project.id = p_work_id and project.organization_id = p_organization_id for share;
  elsif p_work_kind = 'service_case' then
    select service_case.client_id into v_work_client_id from public.service_cases service_case
    where service_case.id = p_work_id and service_case.organization_id = p_organization_id for share;
  end if;
  if p_work_kind is not null and (not found or v_work_client_id is distinct from p_client_id) then
    raise exception 'work_not_found';
  end if;
  if p_work_id is not null then
    v_parties := app_private.current_work_billing_parties(p_organization_id, p_work_id);
  end if;

  select * into v_settings from public.invoice_settings settings
  where settings.organization_id = p_organization_id;

  insert into public.invoices (
    organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id, kind,
    payment_due_days, discount_days, discount_basis_points, created_by, updated_by
  ) values (
    p_organization_id, p_client_id,
    case when v_parties.client_id = p_client_id then v_parties.recipient_client_id else p_client_id end,
    case when p_work_kind = 'job' then p_work_id end,
    case when p_work_kind = 'project' then p_work_id end,
    case when p_work_kind = 'service_case' then p_work_id end,
    p_kind,
    coalesce(v_settings.payment_due_days, 14), v_settings.discount_days, v_settings.discount_basis_points,
    p_actor_id, p_actor_id
  )
  returning id into v_invoice_id;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, actor_id, attempt_key
  ) values (p_organization_id, v_invoice_id, 'created', 'entwurf', 1, p_actor_id, p_attempt_key);
  return v_invoice_id;
end;
$$;
revoke all on function public.create_invoice(uuid, uuid, uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.create_invoice(uuid, uuid, uuid, uuid, text, uuid, text) to service_role;

-- The earlier signature, as the previous release calls it, creates a plain Rechnung.
create or replace function public.create_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_attempt_key uuid,
  p_client_id uuid,
  p_work_kind text,
  p_work_id uuid
)
returns uuid
language sql
security invoker
set search_path to ''
as $$
  select public.create_invoice(p_actor_id, p_organization_id, p_attempt_key, p_client_id, p_work_kind, p_work_id,
    'rechnung');
$$;
revoke all on function public.create_invoice(uuid, uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.create_invoice(uuid, uuid, uuid, uuid, text, uuid) to service_role;

-- 4. The kind and the instalments of the work. As in
-- 20270112100000_keep_the_catalog_source_of_invoice_lines.sql, and both keys.
create or replace function public.get_invoice_with_line_sources(p_organization_id uuid, p_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with own as (
    select invoice.kind, invoice.job_id, invoice.project_id from public.invoices invoice
    where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
  ),
  -- The issued instalments of the same work; none for a plain Rechnung.
  instalments as materialized (
    select instalment.* from public.invoices instalment, own
    where own.kind <> 'rechnung' and instalment.organization_id = p_organization_id
      and instalment.kind <> 'rechnung' and instalment.status <> 'entwurf'
      and instalment.cancels_invoice_id is null
      and (instalment.job_id = own.job_id or instalment.project_id = own.project_id)
  )
  select invoice.answer || jsonb_build_object('lineSources', coalesce((
    select jsonb_agg(case
        when leistung.id is not null then jsonb_build_object('kind', 'leistung', 'id', leistung.id,
          'number', leistung.leistung_number, 'name', leistung.name,
          'archived', leistung.archived_at is not null)
        when item.id is not null then jsonb_build_object('kind', 'article', 'id', item.id,
          'number', item.internal_sku, 'name', item.name, 'archived', not item.is_active)
      end order by line.position)
    from public.invoice_lines line
    left join public.leistungen leistung
      on leistung.id = line.leistung_id and leistung.organization_id = p_organization_id
    left join public.inventory_items item
      on item.id = line.item_id and item.organization_id = p_organization_id
    where line.invoice_id = p_invoice_id and line.organization_id = p_organization_id
  ), '[]'),
  'kind', own.kind,
  -- Oldest first, up to 200, and how many there are, so the page names the ones it leaves out.
  'instalmentCount', (select count(*) from instalments),
  'instalments', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', page.id,
        'invoiceNumber', page.invoice_number,
        'issueDate', page.issue_date,
        'kind', page.kind,
        'status', page.status,
        'lineNetCents', page.line_net_cents,
        'grossCents', page.gross_cents
      ) order by page.issued_at, page.id)
    from (select * from instalments order by issued_at, id limit 200) page
  ), '[]'))
  from (select public.get_invoice(p_organization_id, p_invoice_id) as answer) invoice, own
  where invoice.answer is not null;
$$;
revoke all on function public.get_invoice_with_line_sources(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_with_line_sources(uuid, uuid) to service_role;

-- A row names its kind. As in 20270310090000_cancel_and_correct_issued_invoices.sql, and the kind.
create or replace function public.list_invoice_page(
  p_organization_id uuid,
  p_status text default null,
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matching as materialized (
    select invoice.id, invoice.updated_at
    from public.invoices invoice
    join public.clients client on client.id = invoice.client_id and client.organization_id = p_organization_id
    join public.clients recipient
      on recipient.id = invoice.recipient_client_id and recipient.organization_id = p_organization_id
    left join public.invoices referred
      on referred.id = coalesce(invoice.cancels_invoice_id, invoice.corrects_invoice_id)
      and referred.organization_id = p_organization_id
    where invoice.organization_id = p_organization_id
      and (p_status is null or invoice.status = p_status)
      and (
        coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', invoice.invoice_number, client.name, recipient.name,
          referred.invoice_number)), lower(p_search)) > 0
      )
  ), page as (
    select * from matching order by updated_at desc, id desc
    limit least(greatest(p_page_size, 1), 100)
    offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'hasAny', exists (select 1 from public.invoices invoice where invoice.organization_id = p_organization_id),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', invoice.id,
        'invoiceNumber', invoice.invoice_number,
        'status', invoice.status,
        'kind', invoice.kind,
        'clientName', client.name,
        'recipientName', case when invoice.recipient_client_id <> invoice.client_id then recipient.name end,
        'grossCents', invoice.gross_cents,
        'updatedAt', invoice.updated_at,
        'refersTo', case when referred.id is not null then jsonb_build_object(
          'kind', case when invoice.cancels_invoice_id is not null then 'storno' else 'korrektur' end,
          'invoiceNumber', referred.invoice_number) end
      ) order by page.updated_at desc, page.id desc)
      from page
      join public.invoices invoice on invoice.id = page.id and invoice.organization_id = p_organization_id
      join public.clients client on client.id = invoice.client_id and client.organization_id = p_organization_id
      join public.clients recipient
        on recipient.id = invoice.recipient_client_id and recipient.organization_id = p_organization_id
      left join public.invoices referred
        on referred.id = coalesce(invoice.cancels_invoice_id, invoice.corrects_invoice_id)
        and referred.organization_id = p_organization_id
    ), '[]')
  );
$$;
revoke all on function public.list_invoice_page(uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_invoice_page(uuid, text, text, integer, integer) to service_role;
