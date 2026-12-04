-- @destructive: after release 55088f06f04b5edcc58f8853de54cb4f2251ae0f: that release has no offer content table yet; the rule binds only the new column, which older code never writes
alter table public.offer_positions add constraint offer_positions_price_condition_fk
  foreign key (price_condition_id, organization_id)
  references public.client_price_conditions (id, organization_id);
