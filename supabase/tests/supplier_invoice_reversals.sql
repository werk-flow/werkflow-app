-- Only an office actor on the document can take back an original. Reversals survive a lost answer
-- and change neither approval nor a closed accounting export (werk-flow/werkflow-planning#1071).
begin;

create function pg_temp.id(n integer) returns uuid language sql as $$
  select ('10713000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select pg_temp.id(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'reversal-' || n || '@example.test', '', now(), '{}',
  jsonb_build_object('first_name', case n when 1 then 'Anna' else 'Kai' end, 'last_name', 'Muster'), now(), now()
from generate_series(1, 5) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  (pg_temp.id(10), 'North Heating', pg_temp.id(1), 'REVERSAA'),
  (pg_temp.id(11), 'South Heating', pg_temp.id(4), 'REVERSAB');
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id(10), pg_temp.id(2), 'buero'), (pg_temp.id(10), pg_temp.id(3), 'employee'),
  (pg_temp.id(10), pg_temp.id(5), 'employee');
insert into public.projects (id, organization_id, name, project_number, created_by)
values (pg_temp.id(12), pg_temp.id(10), 'Sample project', 'P-12', pg_temp.id(1));
select public.name_work_lead(pg_temp.id(10), pg_temp.id(1), pg_temp.id(12), null, pg_temp.id(5), null);
insert into public.inventory_suppliers (id, organization_id, name) values
  (pg_temp.id(20), pg_temp.id(10), 'Sample Pipes');
insert into public.inventory_locations (id, organization_id, name, location_type) values
  (pg_temp.id(21), pg_temp.id(10), 'Storage', 'storage');
insert into public.inventory_purchase_orders (id, organization_id, supplier_id, location_id, state, operation_id,
  request, created_by, supplier_order_number) values
  (pg_temp.id(22), pg_temp.id(10), pg_temp.id(20), pg_temp.id(21), 'bestellt', gen_random_uuid(), '{}', pg_temp.id(1), 'B-22');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select pg_temp.id(n), pg_temp.id(10), pg_temp.id(10) || '/' || n, 'sample.pdf', 'Sample ' || n, 'invoice',
  'application/pdf', 10, pg_temp.id(1) from generate_series(101, 103) n;

create function pg_temp.approved(n integer, kind text) returns uuid language plpgsql as $$
declare
  invoice uuid;
begin
  invoice := public.register_supplier_invoice(pg_temp.id(1), pg_temp.id(10), gen_random_uuid(), pg_temp.id(n),
    pg_temp.id(10) || '/' || n, encode(sha256(n::text::bytea), 'hex'), 'typed',
    jsonb_build_object('kind', kind, 'supplier_id', pg_temp.id(20), 'invoice_number', 'R-' || n,
      'issue_date', '2026-01-08', 'net_cents', 10000, 'tax_cents', 1900, 'gross_cents', 11900,
      'taxes', '[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":10000,"tax_cents":1900}]'::jsonb));
  perform public.decide_supplier_invoice(pg_temp.id(1), pg_temp.id(10), invoice, 1, gen_random_uuid(), 'approve', null);
  return invoice;
end $$;

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected then raise exception '%: expected %, got %', label, expected, sqlerrm; end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;

create function pg_temp.history(document uuid) returns jsonb language sql as $$
  select public.get_supplier_invoice_reversals(pg_temp.id(2), pg_temp.id(10), document)
$$;
create function pg_temp.blocked(document uuid, expected jsonb) returns void language plpgsql as $$
declare
  actual constant jsonb := pg_temp.history(document) -> 'reopen_blocker';
begin
  if actual is distinct from expected then raise exception 'wrong blocker: expected %, got %', expected, actual; end if;
  perform pg_temp.refused('reopening a blocked document', format(
    'select public.decide_supplier_invoice(%L, %L, %L, 2, gen_random_uuid(), ''reopen'', ''Review'')',
    pg_temp.id(2), pg_temp.id(10), document), expected ->> 'code');
end $$;

create function pg_temp.originals(org uuid, link uuid, receipt uuid, offset_id uuid) returns jsonb language sql as $$
  select jsonb_build_array(
    (select to_jsonb(l) from public.supplier_invoice_orders l where l.organization_id = org and l.id = link),
    (select to_jsonb(e) from public.supplier_expected_credit_entries e where e.organization_id = org and e.id = receipt),
    (select to_jsonb(s) from public.supplier_credit_set_offs s where s.organization_id = org and s.id = offset_id));
$$;

grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

do $$
declare
  admin_id constant uuid := pg_temp.id(1);
  office constant uuid := pg_temp.id(2);
  org constant uuid := pg_temp.id(10);
  invoice constant uuid := pg_temp.approved(101, 'invoice');
  note constant uuid := pg_temp.approved(102, 'credit_note');
  unrelated constant uuid := pg_temp.approved(103, 'invoice');
  link constant uuid := public.link_supplier_invoice_order(admin_id, org, gen_random_uuid(), invoice, pg_temp.id(22));
  credit uuid := public.expect_supplier_credit(admin_id, org, gen_random_uuid(), invoice, 2, 4000, 'Short delivery');
  receipt uuid := public.settle_expected_supplier_credit(admin_id, org, gen_random_uuid(), credit, 'received', 4000, note, 2);
  offset_id uuid := public.set_off_supplier_credit(admin_id, org, gen_random_uuid(), note, invoice, 3000);
  reason constant text := E'Wrong document.\nPlease check again.';
  originals constant jsonb := pg_temp.originals(org, link, receipt, offset_id);
  target record;
  request text;
  attempt uuid;
  reversal uuid;
  replay uuid;
  given_up uuid;
  batch uuid;
  closed jsonb;
  history jsonb;
  original jsonb;
  blocker jsonb;
  document uuid;
begin
  if exists (select 1 from pg_proc p where p.oid in (
      'public.get_supplier_invoice_reversals(uuid,uuid,uuid)'::regprocedure,
      'public.unlink_supplier_invoice_order(uuid,uuid,uuid,uuid,uuid,text)'::regprocedure,
      'public.reverse_expected_supplier_credit_entry(uuid,uuid,uuid,uuid,uuid,text)'::regprocedure,
      'public.reverse_supplier_credit_set_off(uuid,uuid,uuid,uuid,uuid,text)'::regprocedure,
      'app_private.supplier_invoice_reopen_blocker(uuid,uuid)'::regprocedure)
    and (p.prosecdef or (p.proconfig @> array['search_path=""']) is not true
      or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
      or not has_function_privilege('service_role', p.oid, 'execute'))) then
    raise exception 'history, blocker and reversals must be service-only invokers with empty search paths';
  end if;
  perform pg_temp.refused('employee reads history', format('select public.get_supplier_invoice_reversals(%L, %L, %L)',
    pg_temp.id(3), org, invoice), 'not_authorized');
  perform pg_temp.refused('project lead reads history', format('select public.get_supplier_invoice_reversals(%L, %L, %L)',
    pg_temp.id(5), org, invoice), 'not_authorized');
  perform pg_temp.refused('foreign history', format('select public.get_supplier_invoice_reversals(%L, %L, %L)',
    pg_temp.id(4), pg_temp.id(11), invoice), 'supplier_invoice_not_found');
  perform pg_temp.refused('missing document', format('select public.get_supplier_invoice_reversals(%L, %L, null)',
    office, org), 'invalid_input');
  if public.get_supplier_invoice_reversals(admin_id, org, unrelated) is distinct from
    '{"order_links":[],"assignments":[],"reopen_blocker":null}'::jsonb then
    raise exception 'another invoice inherited history or a blocker';
  end if;

  history := pg_temp.history(invoice);
  if history -> 'order_links' @> jsonb_build_array(jsonb_build_object('id', link, 'order_id', pg_temp.id(22),
      'order_number', 'B-22', 'recorded_by_name', 'Anna Muster', 'reversal', null)) is not true
    or history #>> '{order_links,0,recorded_at}' is null then
    raise exception 'a manual link without matched lines must have its own history';
  end if;
  original := history #> '{assignments,0}';
  if original @> jsonb_build_object('id', receipt, 'expected_credit_id', credit, 'expected_reason', 'Short delivery',
      'amount_cents', 4000, 'supplier_invoice_id', invoice, 'invoice_number', 'R-101', 'credit_note_id', note,
      'credit_note_number', 'R-102', 'recorded_by_name', 'Anna Muster', 'reversal', null) is not true
    or original ->> 'recorded_at' is null or original ->> 'expected_at' is null
    or pg_temp.history(note) -> 'assignments' is distinct from jsonb_build_array(original)
    or pg_temp.history(note) -> 'order_links' is distinct from '[]'::jsonb then
    raise exception 'a fully received expectation must show the same assignment on both documents';
  end if;
  blocker := jsonb_build_object('code', 'credit_still_expected', 'expected_credit_ids', array[credit],
    'open_expected_credit_ids', '[]'::jsonb);
  perform pg_temp.blocked(invoice, blocker);
  perform pg_temp.blocked(note, jsonb_build_object('code', 'credit_note_in_use', 'entry_ids', array[receipt]));

  perform public.save_accounting_mapping(office, org, 0, gen_random_uuid(),
    '{"chart":"SKR03","adviser_number":1234567,"client_number":42,"account_length":4,"fiscal_year_start_month":1,
      "reversal_style":"general_reversal","supplier_invoices_from":"2026-01-01","supplier_payments_from":"2026-01-01"}',
    '[{"purpose":"expense","tax_category":"S","tax_rate_basis_points":1900,"account_number":"3200","tax_key":"9"},
      {"purpose":"money","account_number":"1200"}]');
  perform public.save_accounting_partner_account(office, org, null, pg_temp.id(20), 0,
    gen_random_uuid(), '{"account_number":"70001","holder_kind":"company"}');
  batch := public.close_accounting_export(office, org, gen_random_uuid(), '2026-01-01', '2026-01-31',
    public.preview_accounting_export(office, org, '2026-01-01', '2026-01-31') ->> 'fingerprint');
  closed := public.get_accounting_export(office, org, batch);
  if closed #>> '{totals,supplier_invoice,documents}' is distinct from '3' then
    raise exception 'the closed export must include both sides';
  end if;

  -- Each row is a separate action. Reverse the assignment on the note before the set-off on the invoice.
  for target in select * from (values
    (1, 'unlink_supplier_invoice_order', invoice, link, 'link_not_found'),
    (2, 'reverse_expected_supplier_credit_entry', note, receipt, 'entry_not_found'),
    (3, 'reverse_supplier_credit_set_off', invoice, offset_id, 'set_off_not_found')
  ) actions(step, operation, page, entry_id, unavailable) order by step loop
    request := 'select public.' || target.operation || '(%L, %L, %L, %L, %L, %L)';
    attempt := gen_random_uuid();
    perform pg_temp.refused('employee ' || target.operation, format(request, pg_temp.id(3), org, attempt,
      target.page, target.entry_id, reason), 'not_authorized');
    perform pg_temp.refused('project lead ' || target.operation, format(request, pg_temp.id(5), org, attempt,
      target.page, target.entry_id, reason), 'not_authorized');
    perform pg_temp.refused('foreign ' || target.operation, format(request, pg_temp.id(4), pg_temp.id(11), attempt,
      target.page, target.entry_id, reason), target.unavailable);
    perform pg_temp.refused('wrong document ' || target.operation, format(request, office, org, attempt,
      unrelated, target.entry_id, reason), target.unavailable);
    perform pg_temp.refused('unknown entry ' || target.operation, format(request, office, org, attempt,
      target.page, gen_random_uuid(), reason), target.unavailable);
    perform pg_temp.refused('missing entry ' || target.operation, format(request, office, org, attempt,
      target.page, null, reason), 'invalid_input');
    perform pg_temp.refused('missing document ' || target.operation, format(request, office, org, attempt,
      null, target.entry_id, reason), 'invalid_input');
    perform pg_temp.refused('missing key ' || target.operation, format(request, office, org, null,
      target.page, target.entry_id, reason), 'invalid_input');
    perform pg_temp.refused('blank reason ' || target.operation, format(request, office, org, attempt,
      target.page, target.entry_id, '  '), 'reason_required');

    execute format(request, office, org, attempt, target.page, target.entry_id, reason) into reversal;
    execute format(request, office, org, attempt, target.page, target.entry_id, reason) into replay;
    if reversal is null or replay is distinct from reversal then
      raise exception '% must replay the reversal id', target.operation;
    end if;
    perform pg_temp.refused('changed retry ' || target.operation, format(request, office, org, attempt,
      target.page, target.entry_id, 'Other reason'), 'attempt_changed');
    perform pg_temp.refused('changed original ' || target.operation, format(request, office, org, attempt,
      target.page, gen_random_uuid(), reason), 'attempt_changed');
    perform pg_temp.refused('changed page ' || target.operation, format(request, office, org, attempt,
      unrelated, target.entry_id, reason), 'attempt_changed');
    if target.entry_id is distinct from link then
      perform pg_temp.refused('retry on the other side ' || target.operation, format(request, office, org, attempt,
        case target.page when invoice then note else invoice end, target.entry_id, reason), 'attempt_changed');
    end if;
    perform pg_temp.refused('already reversed ' || target.operation, format(request, office, org, gen_random_uuid(),
      target.page, target.entry_id, reason), target.unavailable);
    perform pg_temp.refused('reversal of reversal ' || target.operation, format(request, office, org, gen_random_uuid(),
      target.page, reversal, reason), target.unavailable);

    history := jsonb_build_object('id', reversal, 'reverses_id', target.entry_id, 'recorded_by_name', 'Kai Muster',
      'reason', reason);
    if target.entry_id = link then
      if pg_temp.history(invoice) #> '{order_links,0,reversal}' @> history is not true
        or pg_temp.history(invoice) #>> '{order_links,0,reversal,recorded_at}' is null
        or jsonb_array_length(pg_temp.history(invoice) -> 'order_links') is distinct from 1 then
        raise exception 'the link must retain its reversal exactly once';
      end if;
    elsif target.entry_id = receipt then
      foreach document in array array[invoice, note] loop
        if pg_temp.history(document) #> '{assignments,0,reversal}' @> history is not true
          or pg_temp.history(document) #>> '{assignments,0,reversal,recorded_at}' is null
          or (pg_temp.history(document) #> '{assignments,0}') - 'reversal' is distinct from original - 'reversal' then
          raise exception 'assignment history must preserve both authors, times and the full reason';
        end if;
      end loop;
      perform pg_temp.blocked(invoice, blocker || jsonb_build_object('open_expected_credit_ids', array[credit]));
      given_up := public.settle_expected_supplier_credit(office, org, gen_random_uuid(), credit, 'given_up', 4000,
        p_reason => 'Settled');
      perform pg_temp.refused('taking back a waiver', format(request, office, org, gen_random_uuid(),
        invoice, given_up, reason), 'entry_not_found');
      blocker := jsonb_build_object('code', 'supplier_invoice_set_off', 'entry_ids', array[offset_id]);
      perform pg_temp.blocked(invoice, blocker);
      perform pg_temp.blocked(note, blocker);
    else
      foreach document in array array[invoice, note] loop
        if public.get_supplier_invoice_payments(office, org, document) -> 'set_offs' @>
          jsonb_build_array(history || '{"amount_cents":3000}') is not true
          or pg_temp.history(document) -> 'reopen_blocker' is distinct from 'null'::jsonb
          or jsonb_array_length(pg_temp.history(document) -> 'assignments') is distinct from 1 then
          raise exception 'the set-off reversal must clear both blockers and preserve only receipt history';
        end if;
      end loop;
    end if;
  end loop;
  if public.get_accounting_export(office, org, batch) is distinct from closed
    or exists (select 1 from public.invoice_payments where organization_id = org)
    or pg_temp.originals(org, link, receipt, offset_id) is distinct from originals
    or exists (select 1 from public.supplier_invoices where organization_id = org and (state <> 'approved' or version <> 2)) then
    raise exception 'a reversal changed a closed batch, an original or an approval, or posted money';
  end if;

  -- The other document can also start each reversal. A manual link alone never prevents reopening.
  credit := public.expect_supplier_credit(admin_id, org, gen_random_uuid(), invoice, 2, 2000, 'Price');
  receipt := public.settle_expected_supplier_credit(admin_id, org, gen_random_uuid(), credit, 'received', 2000, note, 2);
  offset_id := public.set_off_supplier_credit(admin_id, org, gen_random_uuid(), note, invoice, 2000);
  perform public.reverse_supplier_credit_set_off(admin_id, org, gen_random_uuid(), note, offset_id, reason);
  perform pg_temp.blocked(note, jsonb_build_object('code', 'credit_note_in_use', 'entry_ids', array[receipt]));
  perform public.reverse_expected_supplier_credit_entry(admin_id, org, gen_random_uuid(), invoice, receipt, reason);
  perform public.unlink_supplier_invoice_order(admin_id, org, gen_random_uuid(), unrelated,
    public.link_supplier_invoice_order(office, org, gen_random_uuid(), unrelated, pg_temp.id(22)), reason);
  perform public.link_supplier_invoice_order(office, org, gen_random_uuid(), unrelated, pg_temp.id(22));
  if pg_temp.history(unrelated) -> 'reopen_blocker' is distinct from 'null'::jsonb then
    raise exception 'an active order link alone must allow reopening';
  end if;
  perform public.decide_supplier_invoice(office, org, unrelated, 2, gen_random_uuid(), 'reopen', 'Review');
end $$;

set constraints all immediate;
rollback;
