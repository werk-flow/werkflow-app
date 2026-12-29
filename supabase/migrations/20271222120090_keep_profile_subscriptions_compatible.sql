-- Older tabs still subscribe to profiles by name. Removing it would reject their whole channel.
alter table public.profiles
  add column organization_id uuid;

-- @destructive: after release 1481a597e: earlier builds omit the new column, so their profile writes always satisfy this check.
alter table public.profiles
  add constraint profiles_organization_id_empty check (organization_id is null) not valid;

grant select (organization_id) on public.profiles to authenticated;

comment on column public.profiles.organization_id is
  'Always NULL so the organization filter can bind without matching global profiles. Remove with profiles from Realtime once no open tab or rollback build subscribes to it.';

-- Keep the generic export reader restricted to tenant tables. Profiles export by membership.
create or replace function app_private.read_organization_export_page(
  p_organization_id uuid,
  p_table text,
  p_after jsonb,
  p_limit integer,
  p_invoice_delivery boolean
)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_relation regclass := to_regclass(format('public.%I', p_table));
  v_keys text[];
  v_order text;
  v_page_order text;
  v_after text := '';
  v_rows jsonb;
  v_excluded text[] := case when p_table = 'clients' and not p_invoice_delivery
    then array['invoice_email', 'invoice_delivery'] else array[]::text[] end;
begin
  if v_relation is null or v_relation = 'public.profiles'::regclass or not exists (
    select 1 from pg_catalog.pg_attribute attribute
    where attribute.attrelid = v_relation and attribute.attname = 'organization_id' and not attribute.attisdropped
  ) then
    raise exception 'export_table_unknown';
  end if;
  select array_agg(attribute.attname::text order by key.ordinality) into v_keys
  from pg_catalog.pg_index index_row
  cross join lateral unnest(index_row.indkey) with ordinality as key(attnum, ordinality)
  join pg_catalog.pg_attribute attribute
    on attribute.attrelid = index_row.indrelid and attribute.attnum = key.attnum
  where index_row.indrelid = v_relation and index_row.indisprimary;
  if v_keys is null then raise exception 'export_table_without_key'; end if;

  select string_agg(format('source.%I', key_name), ', '), string_agg(format('page.%I', key_name), ', ')
  into v_order, v_page_order from unnest(v_keys) key_name;
  if p_after is not null then
    select format('and (%s) > (select %s from jsonb_populate_record(null::%s, $2) after_row)',
      v_order, string_agg(format('after_row.%I', key_name), ', '), v_relation)
    into v_after from unnest(v_keys) key_name;
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(page) - $4 order by %s), ''[]''::jsonb)
     from (select source.* from %s source where source.organization_id = $1 %s order by %s limit $3) page',
    v_page_order, v_relation, v_after, v_order
  ) into v_rows using p_organization_id, p_after, greatest(least(p_limit, 5000), 1), v_excluded;
  return jsonb_build_object(
    'columns', (
      select jsonb_agg(attribute.attname order by attribute.attnum)
      from pg_catalog.pg_attribute attribute
      where attribute.attrelid = v_relation and attribute.attnum > 0 and not attribute.attisdropped
        and not (attribute.attname = any(v_excluded))
    ),
    'rows', v_rows
  );
end;
$$;
