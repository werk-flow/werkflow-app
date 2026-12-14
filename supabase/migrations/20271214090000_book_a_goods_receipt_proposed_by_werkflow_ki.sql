-- WerkFlow KI proposes a goods receipt from a read Lieferschein (KI-18,
-- werk-flow/werkflow-planning#544). Its card waits for the person, who may
-- correct quantity and unit per line, and decide_ai_card books it once
-- through E1's public.book_goods_receipt (20271204110003), which stays as it is.

-- `wareneingang_vorschlagen`'s write. p_decision is {arguments, correction}:
-- the arguments the approval binds (the file, the order, its lines with
-- quantity and unit `bestellt` or `basis`, and what each had received when
-- the card showed it), and null or the person's correction of exactly those
-- lines in their order, each with only a quantity and a unit. The receipt
-- runs under the approval's id as its operation id, with the file as its
-- source, so a second approve and a second card of the same file book once.
-- One card books one receipt: two receipts in one transaction would take the
-- inventory locks in no fixed order. Refusals: those of
-- app_private.lock_ai_approval and book_goods_receipt, ai_correction_invalid,
-- ai_receipt_per_card and receipt_unit_unknown, which close the change as failed.
create function app_private.book_goods_receipt_from_ai_approval(
  p_organization_id uuid,
  p_actor_id uuid,
  p_approval_id uuid,
  p_decision jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_arguments jsonb := p_decision -> 'arguments';
  v_correction jsonb := p_decision -> 'correction';
  v_approval public.ai_approvals;
  v_lines jsonb;
  v_booked jsonb;
  v_order public.inventory_purchase_orders;
begin
  v_approval := app_private.lock_ai_approval(p_organization_id, p_actor_id, p_approval_id,
    'wareneingang_vorschlagen', v_arguments);
  if v_approval.status = 'executed' then return false; end if;
  if exists (
    select 1 from public.ai_approvals sibling
    where sibling.thread_id = v_approval.thread_id and sibling.organization_id = p_organization_id
      and pg_catalog.split_part(sibling.item_key, ':tool:', 1) = pg_catalog.split_part(v_approval.item_key, ':tool:', 1)
      and sibling.id <> v_approval.id and sibling.tool_name = 'wareneingang_vorschlagen'
  ) then
    raise exception 'ai_receipt_per_card';
  end if;

  -- The correction names the bound lines in their order and changes only quantity and unit.
  v_lines := v_arguments -> 'positionen';
  if v_correction is not null and pg_catalog.jsonb_typeof(v_correction) <> 'null' then
    -- OR does not stop at its first true operand: each check that would raise on
    -- a wrong JSON type runs only once that type is known.
    if pg_catalog.jsonb_typeof(v_correction) <> 'array' then raise exception 'ai_correction_invalid'; end if;
    if pg_catalog.jsonb_array_length(v_correction) <> pg_catalog.jsonb_array_length(v_lines)
      or exists (
        select 1
        from pg_catalog.jsonb_array_elements(v_lines) with ordinality bound(value, position)
        left join pg_catalog.jsonb_array_elements(v_correction) with ordinality corrected(value, position)
          on corrected.position = bound.position
        cross join lateral (select case when pg_catalog.jsonb_typeof(corrected.value -> 'menge') = 'number'
          then (corrected.value ->> 'menge')::numeric end as quantity) corrected_quantity
        where pg_catalog.jsonb_typeof(corrected.value) is distinct from 'object'
          or (select pg_catalog.array_agg(key order by key) from pg_catalog.jsonb_object_keys(
              case when pg_catalog.jsonb_typeof(corrected.value) = 'object' then corrected.value else '{}' end) key)
            is distinct from array['bestellpositionId', 'einheit', 'menge']
          or corrected.value ->> 'bestellpositionId' is distinct from bound.value ->> 'bestellpositionId'
          or coalesce(corrected.value ->> 'einheit', '') not in ('bestellt', 'basis')
          or corrected_quantity.quantity is null
          or corrected_quantity.quantity not between 0.001 and 999999999.999
          or corrected_quantity.quantity <> round(corrected_quantity.quantity, 3)
      )
    then
      raise exception 'ai_correction_invalid';
    end if;
    v_lines := v_correction;
  end if;

  -- Each line in the order unit or the base unit it names; book_goods_receipt checks both under its lock.
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'orderLineId', line.id, 'quantity', (entry.value -> 'menge'),
      'unit', case entry.value ->> 'einheit' when 'bestellt' then line.unit else line.base_unit end)
      order by entry.position)
    into v_booked
  from pg_catalog.jsonb_array_elements(v_lines) with ordinality entry(value, position)
  left join public.inventory_purchase_order_lines line
    on line.id = (entry.value ->> 'bestellpositionId')::uuid and line.organization_id = p_organization_id
      and line.order_id = (v_arguments ->> 'bestellungId')::uuid;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_booked) booked where booked.value ->> 'orderLineId' is null) then
    raise exception 'order_line_not_found';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_booked) booked where booked.value ->> 'unit' is null) then
    raise exception 'receipt_unit_unknown';
  end if;

  perform public.book_goods_receipt(
    p_organization_id, p_actor_id, (v_arguments ->> 'bestellungId')::uuid, v_approval.id, v_booked,
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'orderLineId', shown.value ->> 'bestellpositionId', 'receivedBaseQuantity', shown.value -> 'menge')
        order by shown.position)
      from pg_catalog.jsonb_array_elements(v_arguments -> 'erhalten') with ordinality shown(value, position)),
    null, v_arguments ->> 'lieferscheinnummer', null, 'lieferschein', (v_arguments ->> 'dateiId')::uuid
  );
  -- The booking's locks may have waited: access and the approval must still hold on the wall clock now.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'ai_actor_without_access';
  end if;
  if v_approval.expires_at <= pg_catalog.clock_timestamp() then raise exception 'ai_approval_expired'; end if;

  select * into v_order from public.inventory_purchase_orders purchase_order
  where purchase_order.id = (v_arguments ->> 'bestellungId')::uuid and purchase_order.organization_id = p_organization_id;
  update public.ai_approvals approval set status = 'executed', decided_at = now()
  where approval.id = v_approval.id
  returning * into v_approval;
  -- The card shows what was booked: a corrected line its quantity and unit, and what was proposed.
  update public.ai_thread_items item
  set body = pg_catalog.jsonb_set(item.body, '{approval,receipt,lines}', (
    select pg_catalog.jsonb_agg(case
        when booked.value is null or booked.value = proposed.value then shown.value
        else shown.value || pg_catalog.jsonb_build_object(
          'quantity', booked.value -> 'menge', 'unit', booked.value -> 'einheit',
          'marks', pg_catalog.jsonb_build_array('Korrigiert. Vorgeschlagen: '
            || pg_catalog.replace(pg_catalog.trim_scale((proposed.value ->> 'menge')::numeric)::text, '.', ',')
            || ' ' || coalesce(case when proposed.value ->> 'einheit' = 'bestellt'
              then shown.value #>> '{orderUnit,label}' end, shown.value ->> 'baseUnit')))
      end order by shown.position)
    from pg_catalog.jsonb_array_elements(item.body #> '{approval,receipt,lines}') with ordinality shown(value, position)
    left join pg_catalog.jsonb_array_elements(v_lines) booked(value)
      on booked.value ->> 'bestellpositionId' = shown.value ->> 'orderLineId'
    left join pg_catalog.jsonb_array_elements(v_arguments -> 'positionen') proposed(value)
      on proposed.value ->> 'bestellpositionId' = shown.value ->> 'orderLineId'))
  where v_lines is distinct from v_arguments -> 'positionen'
    and item.thread_id = v_approval.thread_id and item.organization_id = p_organization_id
    and item.idempotency_key = v_approval.item_key and item.kind = 'tool_call'
    and pg_catalog.jsonb_typeof(item.body #> '{approval,receipt,lines}') = 'array';
  perform app_private.show_ai_approval(v_approval, pg_catalog.jsonb_build_object(
    'label', 'Bestellung ' || coalesce(v_order.supplier_order_number, 'öffnen'),
    'href', '/inventar/bestellungen/' || v_order.id
  ));
  return true;
end;
$$;
revoke all on function app_private.book_goods_receipt_from_ai_approval(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- decide_ai_card of 20271021090000, with `wareneingang_vorschlagen` dispatched to its write.
create or replace function public.decide_ai_card(
  p_organization_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_decision text,
  p_arguments jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_card jsonb;
  v_approval jsonb;
  v_id uuid;
  v_closing public.ai_approval_status;
  v_written jsonb := '[]'::jsonb;
begin
  if p_decision is null or p_decision not in ('approve', 'deny')
    or jsonb_typeof(p_arguments) is distinct from 'object' then
    raise exception 'ai_approval_invalid';
  end if;
  v_card := public.read_ai_card(p_organization_id, p_user_id, p_thread_id,
    array(select key::uuid from pg_catalog.jsonb_object_keys(p_arguments) key));
  if v_card ->> 'verdict' is distinct from 'ok' then return v_card; end if;
  -- A card with a change that ran is not denied, even when that was its only change.
  if p_decision = 'deny' and exists (
    select 1 from pg_catalog.jsonb_array_elements(v_card -> 'approvals') approval
    where approval.value ->> 'status' = 'executed'
  ) then
    raise exception 'ai_card_approved';
  end if;
  for v_approval in
    select approval.value from pg_catalog.jsonb_array_elements(v_card -> 'approvals') approval
    where approval.value ->> 'status' = 'pending'
  loop
    v_id := (v_approval ->> 'id')::uuid;
    if p_decision = 'deny' then
      perform app_private.close_ai_approval(p_organization_id, p_user_id, v_id, 'denied');
      continue;
    end if;
    v_closing := null;
    begin
      if v_approval ->> 'tool_name' = 'anfrage_anlegen' then
        if (app_private.create_client_request_from_ai_approval(p_organization_id, p_user_id, v_id,
            p_arguments -> v_id::text) ->> 'created')::boolean then
          v_written := v_written || pg_catalog.jsonb_build_array(v_approval ->> 'tool_name');
        end if;
      elsif v_approval ->> 'tool_name' = 'merken' then
        if app_private.change_person_memory_from_ai_approval(p_organization_id, p_user_id, v_id,
            p_arguments -> v_id::text) then
          v_written := v_written || pg_catalog.jsonb_build_array(v_approval ->> 'tool_name');
        end if;
      elsif v_approval ->> 'tool_name' = 'wareneingang_vorschlagen' then
        if app_private.book_goods_receipt_from_ai_approval(p_organization_id, p_user_id, v_id,
            p_arguments -> v_id::text) then
          v_written := v_written || pg_catalog.jsonb_build_array(v_approval ->> 'tool_name');
        end if;
      else
        v_closing := 'failed';
      end if;
    -- A customer deleted after its check fails only its own change, as a refused one does.
    exception when raise_exception or foreign_key_violation then
      -- These refuse the whole decision and leave the card waiting: the person may decide again
      -- once the switch, their access or their role is back.
      if sqlerrm in ('ai_disabled', 'ai_actor_without_access', 'not_authorized') then raise; end if;
      v_closing := case sqlerrm
        when 'ai_approval_closed' then null
        when 'ai_approval_expired' then 'expired'
        when 'ai_card_denied' then 'denied'
        else 'failed'
      end;
    end;
    if v_closing is not null then
      perform app_private.close_ai_approval(p_organization_id, p_user_id, v_id, v_closing);
    end if;
  end loop;
  return v_card || pg_catalog.jsonb_build_object('written', v_written);
end;
$$;
