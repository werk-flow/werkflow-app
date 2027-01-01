-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: that release and every later one only read when Inventar opens; the trigger organizations_seed_inventory_defaults creates the categories
drop function public.ensure_inventory_defaults(uuid, uuid);
