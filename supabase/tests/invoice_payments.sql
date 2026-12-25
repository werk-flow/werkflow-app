-- Issue the invoices through the same calls that freeze the amounts on the originals.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('10620000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'payment-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10620000-0000-4000-8000-000000000010', 'Heizung Nord', '10620000-0000-4000-8000-000000000001', 'ZAHLSQA'),
  ('10620000-0000-4000-8000-000000000011', 'Heizung Süd', '10620000-0000-4000-8000-000000000004', 'ZAHLSQB');
insert into public.organization_members (organization_id, user_id, role) values
  ('10620000-0000-4000-8000-000000000010', '10620000-0000-4000-8000-000000000002', 'buero'),
  ('10620000-0000-4000-8000-000000000010', '10620000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
  ('10620000-0000-4000-8000-000000000020', '10620000-0000-4000-8000-000000000010',
    'Hausverwaltung Eiche', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
  ('10620000-0000-4000-8000-000000000021', '10620000-0000-4000-8000-000000000010',
    'Hausverwaltung Buche', 'gewerblich', 'Hofweg 2, 10117 Berlin');
insert into public.jobs (id, organization_id, client_id, title, job_number, status, created_by)
values ('10620000-0000-4000-8000-000000000050', '10620000-0000-4000-8000-000000000010',
  '10620000-0000-4000-8000-000000000020', 'Heizung', 'K-50', 'nicht_bearbeitet',
  '10620000-0000-4000-8000-000000000001');

insert into public.inventory_suppliers (id, organization_id, name) values
  ('10620000-0000-4000-8000-000000000071', '10620000-0000-4000-8000-000000000010', 'Rohrhandel Muster');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
values ('10620000-0000-4000-8000-000000000070', '10620000-0000-4000-8000-000000000010',
  '10620000-0000-4000-8000-000000000010/beleg.pdf', 'beleg.pdf', 'Beleg', 10, '10620000-0000-4000-8000-000000000001');

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected and sqlstate is distinct from expected then
      raise exception '% raised % (%) instead of %', label, sqlerrm, sqlstate, expected;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;
grant execute on function pg_temp.refused(text, text, text) to service_role;

-- The plain invoice has a different recipient and a shorter term. The instalments share a due date.
insert into public.invoices (id, organization_id, kind, job_id, client_id, recipient_client_id,
  service_start, service_end, payment_due_days, line_net_cents, tax_cents, gross_cents, created_by, updated_by)
select ('10620000-0000-4000-8000-00000000010' || n)::uuid, '10620000-0000-4000-8000-000000000010', kind,
  case when n in (2,3,4) then '10620000-0000-4000-8000-000000000050'::uuid end,
  '10620000-0000-4000-8000-000000000020',
  case when n = 1 then '10620000-0000-4000-8000-000000000021'::uuid else '10620000-0000-4000-8000-000000000020' end,
  '2037-01-01', '2037-01-01', days, net, tax, net + tax,
  '10620000-0000-4000-8000-000000000001', '10620000-0000-4000-8000-000000000001'
from (values (1,'rechnung',3,10000,1900), (2,'abschlagsrechnung',14,30000,5700),
  (3,'anzahlungsrechnung',14,20000,3800), (4,'schlussrechnung',21,100000,19000),
  (5,'rechnung',0,10000,1900), (6,'rechnung',30,-5000,-950)) draft(n,kind,days,net,tax);
insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit,
  unit_price_cents, tax_category, tax_rate_basis_points, net_cents)
select organization_id, id, 1, 'Heizung', sign(line_net_cents), 'flat_rate', abs(line_net_cents), 'S', 1900, line_net_cents
from public.invoices where organization_id = '10620000-0000-4000-8000-000000000010';

set local role service_role;
do $$
declare
  actor constant uuid := '10620000-0000-4000-8000-000000000002';
  org constant uuid := '10620000-0000-4000-8000-000000000010';
  today constant date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  tiers constant jsonb := '[{"prepaymentShareBasisPoints":1000,"skontoBasisPoints":200}]';
  snapshot constant jsonb := '{"organizationName":"Heizung Nord","profile":{},"files":{},"buyer":{}}';
  final_id constant uuid := '10620000-0000-4000-8000-000000000104';
  draft uuid;
begin
  perform public.record_work_charging_basis(actor, org, 'job', '10620000-0000-4000-8000-000000000050',
    0, gen_random_uuid(), 'festpreis', 'Erika Musterfrau', today, 'telefon', '', 100000, 'Heizung', null, null, tiers);
  for draft in select id from public.invoices where organization_id = org
    and (id < final_id or id = '10620000-0000-4000-8000-000000000106') order by id loop
    perform public.issue_invoice(actor, org, draft, 1, gen_random_uuid(), snapshot,
      public.get_invoice_next_number(org, draft) ->> 'nextInvoiceNumber', today);
  end loop;
  perform public.issue_final_invoice_with_work_skonto(actor, org, final_id, 1, gen_random_uuid(), snapshot,
    public.get_invoice_next_number(org, final_id) ->> 'nextInvoiceNumber', today,
    '[{"invoiceId":"10620000-0000-4000-8000-000000000102","taxCategory":"S","taxRateBasisPoints":1900,
       "netCents":30000,"taxCents":5700},
      {"invoiceId":"10620000-0000-4000-8000-000000000103","taxCategory":"S","taxRateBasisPoints":1900,
       "netCents":20000,"taxCents":3800}]',
    '{"lineNetCents":48000,"taxCents":9120,"grossCents":57120}',
    '[{"taxCategory":"S","taxRateBasisPoints":1900,"percentBasisPoints":200,"basisCents":100000,
       "amountCents":2000,"reasonCode":"95","reason":"Skonto für Anzahlung"}]', false, tiers);
end $$;

do $$
declare
  office constant uuid := '10620000-0000-4000-8000-000000000002';
  org constant uuid := '10620000-0000-4000-8000-000000000010';
  plain constant uuid := '10620000-0000-4000-8000-000000000101';
  part constant uuid := '10620000-0000-4000-8000-000000000102';
  deposit constant uuid := '10620000-0000-4000-8000-000000000103';
  final_id constant uuid := '10620000-0000-4000-8000-000000000104';
  issued date := (select issue_date from public.invoices where id = plain);
  page uuid[];
  detail jsonb;
begin
  detail := app_private.get_invoice_payments(office, org, plain, issued + 3);
  if (detail @> jsonb_build_object('owed_cents',11900,'paid_cents',0,'open_cents',11900,'credit_cents',0,
    'recipient_client_id','10620000-0000-4000-8000-000000000021','due_date',issued + 3,'days_overdue',0))
    is distinct from true or detail -> 'facts' is distinct from '[]'::jsonb then
    raise exception 'plain invoice must use its recipient, issued gross and own term, due today: %', detail;
  end if;
  if app_private.get_invoice_payments(office, org, part) ->> 'owed_cents' is distinct from '35700' then
    raise exception 'Abschlagsrechnung must owe its issued gross';
  end if;
  if app_private.get_invoice_payments(office, org, final_id) ->> 'owed_cents' is distinct from '57120' then
    raise exception 'Schlussrechnung must deduct instalments and Skonto für Anzahlung exactly once';
  end if;
  select array_agg(invoice_id) into page from app_private.list_open_receivables(office, org, false, 2);
  if page is distinct from array[plain,part] then raise exception 'wrong first receivables page: %', page; end if;
  select array_agg(invoice_id) into page from app_private.list_open_receivables(office, org, false, 2, issued + 14, part);
  if page is distinct from array[deposit,final_id] then raise exception 'cursor lost or repeated a tie: %', page; end if;
  select array_agg(invoice_id) into page from app_private.list_open_receivables(office, org, true, 10, null, null, issued + 14)
    where days_overdue = 11 and open_cents = 11900 and recipient_client_id = '10620000-0000-4000-8000-000000000021';
  if page is distinct from array[plain] or
    (select count(*) from app_private.list_open_receivables(office, org, true, 10, null, null, issued + 14)) <> 1 then
    raise exception 'only positive amounts past the due date belong in the overdue list';
  end if;
end $$;

do $$
declare
  admin_id constant uuid := '10620000-0000-4000-8000-000000000001';
  office constant uuid := '10620000-0000-4000-8000-000000000002';
  org constant uuid := '10620000-0000-4000-8000-000000000010';
  plain constant uuid := '10620000-0000-4000-8000-000000000101';
  draft constant uuid := '10620000-0000-4000-8000-000000000105';
  day_paid constant date := '2037-01-20';
  attempt constant uuid := gen_random_uuid();
  undo_key constant uuid := gen_random_uuid();
  cash uuid;
  reduction uuid;
  undo uuid;
  detail jsonb;
  storno uuid;
  target uuid;
  refund uuid;
  credit_invoice constant uuid := '10620000-0000-4000-8000-000000000106';
begin
  perform pg_temp.refused('draft payment', format(
    'select app_private.record_invoice_payment(%L,%L,%L,%L,''payment'',1,%L)', office,org,draft,attempt,day_paid),
    'invoice_not_issued');
  perform pg_temp.refused('reduction with blank reason', format(
    'select app_private.record_invoice_payment(%L,%L,%L,%L,''reduction'',1,%L,%L)', office,org,plain,attempt,day_paid,E' \t'),
    'invalid_input');
  perform pg_temp.refused('negative cash', format(
    'select app_private.record_invoice_payment(%L,%L,%L,%L,''payment'',-1,%L)', office,org,plain,attempt,day_paid),
    'invalid_input');
  cash := app_private.record_invoice_payment(office,org,plain,attempt,'payment',9000,day_paid,'Überweisung');
  if app_private.record_invoice_payment(office,org,plain,attempt,'payment',9000,day_paid,'Überweisung')
    is distinct from cash then raise exception 'retry returned another payment'; end if;
  perform pg_temp.refused('retry with different cents', format(
    'select app_private.record_invoice_payment(%L,%L,%L,%L,''payment'',9001,%L,%L)',
    office,org,plain,attempt,day_paid,'Überweisung'), 'attempt_changed');
  perform pg_temp.refused('retry by another actor', format(
    'select app_private.record_invoice_payment(%L,%L,%L,%L,''payment'',9000,%L,%L)',
    admin_id,org,plain,attempt,day_paid,'Überweisung'), 'attempt_changed');
  perform app_private.record_invoice_payment(admin_id,org,plain,gen_random_uuid(),'skonto',200,day_paid);
  reduction := app_private.record_invoice_payment(office,org,plain,gen_random_uuid(),'reduction',700,day_paid,'Mangel');
  detail := app_private.get_invoice_payments(admin_id,org,plain);
  if (detail @> '{"paid_cents":9000,"skonto_cents":200,"reduction_cents":700,"open_cents":2000,
      "credit_cents":0}') is distinct from true or jsonb_array_length(detail -> 'facts') is distinct from 3
    or not exists (select 1 from jsonb_array_elements(detail -> 'facts') f
      where f @> jsonb_build_object('id',cash,'kind','payment','amount_cents',9000,'payment_date',day_paid,
        'note','Überweisung','recorded_by',office,'attempt_key',attempt) and f ->> 'recorded_at' is not null)
    or (select open_cents from app_private.list_open_receivables(office,org) where invoice_id = plain)
       is distinct from 2000 then
    raise exception 'partial payment, Skonto and reduction must each count once and keep their audit trail: %', detail;
  end if;

  perform pg_temp.refused('reversal without reason', format(
    'select app_private.reverse_invoice_payment(%L,%L,%L,%L,%L,null)',admin_id,org,reduction,undo_key,day_paid),
    'invalid_input');
  undo := app_private.reverse_invoice_payment(admin_id,org,reduction,undo_key,day_paid,'Fehler');
  if app_private.reverse_invoice_payment(admin_id,org,reduction,undo_key,day_paid,'Fehler') is distinct from undo then
    raise exception 'retry returned another reversal';
  end if;
  perform pg_temp.refused('changed reversal reason', format(
    'select app_private.reverse_invoice_payment(%L,%L,%L,%L,%L,''Anders'')',admin_id,org,reduction,undo_key,day_paid),
    'attempt_changed');
  foreach target in array array[reduction,undo] loop
    perform pg_temp.refused('second reversal or reversal of reversal', format(
      'select app_private.reverse_invoice_payment(%L,%L,%L,gen_random_uuid(),%L,''Fehler'')',office,org,target,day_paid),
      'payment_not_reversible');
  end loop;
  detail := app_private.get_invoice_payments(office,org,plain);
  if detail ->> 'open_cents' is distinct from '2700' or jsonb_array_length(detail -> 'facts') is distinct from 4
    or not exists (select 1 from jsonb_array_elements(detail -> 'facts') f
      where f @> jsonb_build_object('id',undo,'reverses_payment_id',reduction,'amount_cents',700,
        'note','Fehler','recorded_by',admin_id,'payment_date',day_paid) and f ->> 'recorded_at' is not null) then
    raise exception 'a reversal must undo exactly its fact and preserve both rows: %', detail;
  end if;
  perform app_private.record_invoice_payment(office,org,plain,gen_random_uuid(),'payment',2700,day_paid);
  if exists (select 1 from app_private.list_open_receivables(office,org) where invoice_id = plain) then
    raise exception 'settled invoice is still open';
  end if;
  perform app_private.record_invoice_payment(office,org,plain,gen_random_uuid(),'payment',101,day_paid);
  detail := app_private.get_invoice_payments(office,org,plain,day_paid + 36500);
  if (detail @> '{"paid_cents":11801,"open_cents":0,"credit_cents":101,"days_overdue":0}') is distinct from true
    or (select credit_cents from app_private.list_open_receivables(office,org) where invoice_id = plain)
      is distinct from 101 then
    raise exception 'overpayment must show the credit and stop aging: %', detail;
  end if;
  storno := (public.cancel_invoice(admin_id,org,plain,gen_random_uuid(),'Doppelt',false,
    public.get_invoice_next_number(org,plain) ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date) ->> 'stornoId')::uuid;
  detail := app_private.get_invoice_payments(admin_id,org,plain);
  if (detail @> '{"owed_cents":0,"paid_cents":11801,"open_cents":0,"credit_cents":11801}') is distinct from true
    or (app_private.get_invoice_payments(office,org,storno) @> '{"owed_cents":0,"open_cents":0,"credit_cents":0}')
      is distinct from true
    or (select credit_cents from app_private.list_open_receivables(office,org) where invoice_id = plain)
      is distinct from 11801
    or exists (select 1 from app_private.list_open_receivables(office,org,true,10,null,null,day_paid + 36500)
      where invoice_id in (plain,storno)) then
    raise exception 'Storno must leave only cash to refund on the original: %', detail;
  end if;
  if app_private.record_invoice_payment(office,org,plain,attempt,'payment',9000,day_paid,'Überweisung')
    is distinct from cash then raise exception 'cancellation broke a payment retry'; end if;
  foreach target in array array[plain,storno] loop
    perform pg_temp.refused('new payment after Storno', format(
      'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''payment'',1,%L)',office,org,target,day_paid),
      case when target = plain then 'payment_exceeds_claim' else 'invoice_not_issued' end);
  end loop;
  perform app_private.reverse_invoice_payment(office,org,cash,gen_random_uuid(),day_paid,'Falsch zugeordnet');
  if app_private.get_invoice_payments(office,org,plain) ->> 'credit_cents' is distinct from '2801' then
    raise exception 'a mistaken receipt must remain reversible after cancellation';
  end if;

  -- Money paid back settles a credit, also after a Storno, and never exceeds it.
  perform pg_temp.refused('refund beyond the credit', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''refund'',2802,%L)',office,org,plain,day_paid),
    'refund_exceeds_credit');
  perform pg_temp.refused('refund on an invoice without a credit', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''refund'',1,%L)',office,org,
    '10620000-0000-4000-8000-000000000102',day_paid), 'refund_exceeds_credit');
  perform pg_temp.refused('refund on a draft', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''refund'',1,%L)',office,org,draft,day_paid),
    'invoice_not_issued');
  refund := app_private.record_invoice_payment(office,org,plain,gen_random_uuid(),'refund',2801,day_paid);
  if (app_private.get_invoice_payments(office,org,plain)
      @> '{"paid_cents":2801,"refunded_cents":2801,"open_cents":0,"credit_cents":0}') is distinct from true
    or exists (select 1 from app_private.list_open_receivables(office,org) where invoice_id = plain) then
    raise exception 'a refund must settle the credit';
  end if;
  perform app_private.reverse_invoice_payment(office,org,refund,gen_random_uuid(),day_paid,'Nicht überwiesen');
  if app_private.get_invoice_payments(office,org,plain) ->> 'credit_cents' is distinct from '2801' then
    raise exception 'a reversed refund must bring the credit back';
  end if;

  -- A receipt that bounces after its refund leaves money to claim back. The
  -- cancelled invoice's due date does not make that claim overdue.
  perform app_private.record_invoice_payment(office,org,plain,gen_random_uuid(),'refund',2801,day_paid);
  select id into strict target from public.invoice_payments
  where invoice_id = plain and kind = 'payment' and amount_cents = 2700;
  perform app_private.reverse_invoice_payment(office,org,target,gen_random_uuid(),day_paid,'Rücklastschrift');
  detail := app_private.get_invoice_payments(office,org,plain,day_paid + 36500);
  if (detail @> '{"owed_cents":0,"open_cents":2700,"credit_cents":0,"days_overdue":0}') is distinct from true
    or (select open_cents from app_private.list_open_receivables(office,org) where invoice_id = plain)
      is distinct from 2700
    or exists (select 1 from app_private.list_open_receivables(office,org,true,10,null,null,day_paid + 36500)
      where invoice_id = plain) then
    raise exception 'a refund to claim back must be open but never overdue: %', detail;
  end if;
  perform pg_temp.refused('payment beyond the claim', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''payment'',2701,%L)',office,org,plain,day_paid),
    'payment_exceeds_claim');
  perform pg_temp.refused('Skonto after Storno', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''skonto'',1,%L)',office,org,plain,day_paid),
    'invoice_not_issued');
  perform app_private.record_invoice_payment(office,org,plain,gen_random_uuid(),'payment',2700,day_paid);
  if exists (select 1 from app_private.list_open_receivables(office,org) where invoice_id = plain) then
    raise exception 'money claimed back must settle the claim';
  end if;

  -- An issued invoice with a negative total is money the company owes.
  detail := app_private.get_invoice_payments(office,org,credit_invoice,day_paid + 36500);
  if (detail @> '{"owed_cents":-5950,"open_cents":0,"credit_cents":5950,"days_overdue":0}') is distinct from true
    or (select credit_cents from app_private.list_open_receivables(office,org) where invoice_id = credit_invoice)
      is distinct from 5950 then
    raise exception 'an invoice with a negative total must show as a credit: %', detail;
  end if;
  perform app_private.record_invoice_payment(office,org,credit_invoice,gen_random_uuid(),'refund',5950,day_paid);
  if exists (select 1 from app_private.list_open_receivables(office,org) where invoice_id = credit_invoice) then
    raise exception 'a paid credit invoice is still open';
  end if;
end $$;

-- An entry belongs to one invoice: a customer's or a supplier's, never both and never none. A supplier invoice and
-- its payment change nothing a customer's side answers (werk-flow/werkflow-planning#1065).
do $$
declare
  office constant uuid := '10620000-0000-4000-8000-000000000002';
  org constant uuid := '10620000-0000-4000-8000-000000000010';
  issued constant uuid := '10620000-0000-4000-8000-000000000102';
  before constant jsonb := (select jsonb_agg(b) from app_private.list_open_receivables(office, org) b);
  detail constant jsonb := app_private.get_invoice_payments(office, org, issued);
  received uuid;
  paid uuid;
  given record;
begin
  received := public.register_supplier_invoice(office, org, gen_random_uuid(), '10620000-0000-4000-8000-000000000070',
    org || '/beleg.pdf', repeat('a', 64), 'typed', '{"kind":"invoice","supplier_id":"10620000-0000-4000-8000-000000000071",
      "net_cents":500,"tax_cents":0,"gross_cents":500,"taxes":[{"tax_category":"O","net_cents":500,"tax_cents":0}]}');
  perform app_private.decide_supplier_invoice(office, org, received, 1, gen_random_uuid(), 'approve');
  for given in select * from (values ('both', issued, received), ('none', null, null)) entry(label, invoice, supplier_invoice) loop
    perform pg_temp.refused('an entry on ' || given.label, format(
      'insert into public.invoice_payments (organization_id,invoice_id,supplier_invoice_id,kind,amount_cents,payment_date,recorded_by,attempt_key)
       values (%L,%L,%L,''payment'',1,''2037-01-01'',%L,gen_random_uuid())',org,given.invoice,given.supplier_invoice,office),'23514');
  end loop;
  paid := app_private.record_supplier_invoice_payment(office,org,received,gen_random_uuid(),'payment',200,'2037-01-01');
  if (select jsonb_agg(b) from app_private.list_open_receivables(office,org) b) is distinct from before
    or app_private.get_invoice_payments(office,org,issued) is distinct from detail then
    raise exception 'a payment to a supplier must change no customer balance';
  end if;
  perform pg_temp.refused('a supplier invoice paid as a customer''s', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''payment'',1,''2037-01-01'')',office,org,received),
    'invoice_not_found');
  perform pg_temp.refused('a customer''s invoice paid as a supplier''s', format(
    'select app_private.record_supplier_invoice_payment(%L,%L,%L,gen_random_uuid(),''payment'',1,''2037-01-01'')',office,org,issued),
    'supplier_invoice_not_found');
  perform app_private.reverse_invoice_payment(office,org,paid,gen_random_uuid(),'2037-01-02','Fehler');
  if app_private.get_supplier_invoice_payments(office,org,received) ->> 'open_cents' is distinct from '500'
    or (select jsonb_agg(b) from app_private.list_open_receivables(office,org) b) is distinct from before then
    raise exception 'a reversal must undo its own entry on its own side';
  end if;
end $$;

do $$
declare
  org constant uuid := '10620000-0000-4000-8000-000000000010';
  other_org constant uuid := '10620000-0000-4000-8000-000000000011';
  actor uuid;
  invoice constant uuid := '10620000-0000-4000-8000-000000000102';
  payment uuid := app_private.record_invoice_payment('10620000-0000-4000-8000-000000000001',org,invoice,
    gen_random_uuid(),'payment',1,'2037-01-01');
  other_admin constant uuid := '10620000-0000-4000-8000-000000000004';
begin
  foreach actor in array array['10620000-0000-4000-8000-000000000003'::uuid,other_admin] loop
    perform pg_temp.refused('unauthorized receipt', format(
      'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''payment'',1,''2037-01-01'')',
      actor,org,invoice),'not_authorized');
    -- The server role may insert directly, so the trigger checks the actor again.
    perform pg_temp.refused('unauthorized direct entry', format(
      'insert into public.invoice_payments (organization_id,invoice_id,kind,amount_cents,payment_date,recorded_by,attempt_key)
       values (%L,%L,''payment'',1,''2037-01-01'',%L,gen_random_uuid())',org,invoice,actor),'not_authorized');
    perform pg_temp.refused('unauthorized reversal', format(
      'select app_private.reverse_invoice_payment(%L,%L,%L,gen_random_uuid(),''2037-01-01'',''Fehler'')',
      actor,org,payment),'not_authorized');
    perform pg_temp.refused('unauthorized detail', format('select app_private.get_invoice_payments(%L,%L,%L)',
      actor,org,invoice),'not_authorized');
    perform pg_temp.refused('unauthorized list', format('select app_private.list_open_receivables(%L,%L)',
      actor,org),'not_authorized');
  end loop;
  perform pg_temp.refused('foreign invoice', format(
    'select app_private.record_invoice_payment(%L,%L,%L,gen_random_uuid(),''payment'',1,''2037-01-01'')',
    other_admin,other_org,invoice),'invoice_not_found');
  perform pg_temp.refused('foreign payment', format(
    'select app_private.reverse_invoice_payment(%L,%L,%L,gen_random_uuid(),''2037-01-01'',''Fehler'')',
    other_admin,other_org,payment),'payment_not_reversible');
  perform pg_temp.refused('foreign detail', format('select app_private.get_invoice_payments(%L,%L,%L)',
    other_admin,other_org,invoice),'invoice_not_found');
  if exists (select 1 from app_private.list_open_receivables(other_admin,other_org)) then
    raise exception 'foreign organization sees open invoices';
  end if;
end $$;
reset role;

do $$
declare
  client text;
begin
  foreach client in array array['anon','authenticated'] loop
    if has_any_column_privilege(client,'public.invoice_payments','SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege(client,'public.invoice_payments','DELETE,TRUNCATE')
      or exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
        and proname in ('invoice_balances','record_invoice_payment','reverse_invoice_payment','list_open_receivables','get_invoice_payments')
        and has_function_privilege(client,oid,'EXECUTE')) then
      raise exception '% can reach invoice payments', client;
    end if;
  end loop;
  if has_table_privilege('service_role','public.invoice_payments','UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('service_role','public.invoice_payments','UPDATE') then
    raise exception 'server can rewrite payment history';
  end if;
end $$;

set constraints all immediate;
rollback;
