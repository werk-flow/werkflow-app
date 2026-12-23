-- list_document_page reads the page it shows, not the whole library (werk-flow/werkflow-planning#1150).
--
-- The function collected and sorted every document of the organization for 50 rows, and asked a function
-- once per document whether it is a protected personnel document. Now the page in name order comes from
-- an index and stops when it is full. The exact total stays, because the screen shows it: it reads one
-- index entry per document of the library or the folder, and only when the page does not already tell it.
-- A search and the other orders still read the library, once for the page and once for the total.
--
-- Signature, result, owner, security and grants stay as before. The body moves from SQL to PL/pgSQL so
-- that each call is planned with its filters: a filter that is not set disappears from the plan, and the
-- order is one an index holds. That is what lets one statement serve every view.
--
-- The plan must not depend on statistics, which are young on a new stack and after an import:
-- - One key names the place read, the library, one folder or the trash, and one index holds it. With
--   separate columns the planner found several indexes equally cheap and read every organization's entries.
--   `is not distinct from` checks the organization and the folder again without offering their indexes:
--   `folder_id is null` would offer the index of every organization's documents outside folders.
-- - `offset 0` keeps the link check a lookup per document, and num_nonnulls hides the link's kind from
--   the planner: `client_id is not null` would offer the index of every customer link.
-- - Sequential scans and sorts are off, so an order an index holds is read from it. An order without an
--   index is still sorted. Incremental sorts are off, because documents_created_at_idx, which holds
--   every organization's documents, would serve one.
--
-- Proven by supabase/tests/operational_list_pages.sql and hot_read_volume.sql.

-- The three places the function reads, each in name order: the library, one folder and the trash. A
-- document outside every folder carries its organization as the folder's key. The function repeats the
-- expressions; PostgreSQL uses an index only while both are the same. The included columns let a count or
-- a category's view skip the table; the condition keeps a read that does not ask for the key from
-- scanning every organization's entries. An upload has no entry in the trash's index.
create index documents_library_name_idx on public.documents
  ((case when deleted_at is null then organization_id end), display_name collate "de-DE-x-icu", id)
  include (organization_id, deleted_at, category)
  where (case when deleted_at is null then organization_id end) is not null;
create index documents_folder_name_idx on public.documents
  ((case when deleted_at is null then coalesce(folder_id, organization_id) end), display_name collate "de-DE-x-icu", id)
  include (organization_id, folder_id, deleted_at, category)
  where (case when deleted_at is null then coalesce(folder_id, organization_id) end) is not null;
create index documents_trash_name_idx on public.documents
  ((case when deleted_at is not null then organization_id end), display_name collate "de-DE-x-icu", id)
  where (case when deleted_at is not null then organization_id end) is not null;

create or replace function public.list_document_page(p_organization_id uuid, p_filters jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
set enable_seqscan = off
set enable_sort = off
set enable_incremental_sort = off
as $$
declare
  v_view constant text := p_filters->>'view';
  v_folder constant text := coalesce(p_filters->>'folderId', '');
  v_in_folder constant boolean := v_view in ('folders', 'unorganized') or (v_view <> 'trash' and v_folder <> '');
  v_search constant text := lower(coalesce(p_filters->>'searchQuery', ''));
  v_category constant text := coalesce(p_filters->>'category', 'all');
  v_link constant text := coalesce(p_filters->>'linkFilter', 'all');
  v_sort constant text := p_filters->>'sort';
  v_size constant integer := least(greatest(coalesce((p_filters->>'pageSize')::integer, 50), 1), 100);
  v_offset constant bigint := (greatest(coalesce((p_filters->>'page')::bigint, 1), 1) - 1) * v_size;
begin return (
  with matching as not materialized (
    select d.*
    from public.documents d
    where case when v_view = 'trash' then case when d.deleted_at is not null then d.organization_id end
          when v_in_folder then case when d.deleted_at is null then coalesce(d.folder_id, d.organization_id) end
          else case when d.deleted_at is null then d.organization_id end end
        = case when v_in_folder then coalesce(nullif(v_folder, '')::uuid, p_organization_id) else p_organization_id end
      and d.organization_id is not distinct from p_organization_id
      -- The rows public.ordinary_documents leaves out. The library compares with the organization's protected
      -- documents as a set, because a lookup per document costs more than the count; a folder and the trash
      -- look up only their own. A personnel document always has its document's organization
      -- (personnel_documents_document_org_fkey).
      and case when v_folder = '' and v_view <> 'trash'
        then d.id not in (select protected.document_id from public.personnel_documents protected where protected.organization_id = p_organization_id)
        else not exists (select 1 from public.personnel_documents protected where protected.document_id = d.id offset 0) end
      -- The key above decides between the trash and the rest. Without a view nothing matches, as before.
      and v_view is not null
      and (not v_in_folder or d.folder_id is not distinct from nullif(v_folder, '')::uuid)
      -- Unorganized documents lie outside every folder, as the line above checks without a folder.
      and (v_view <> 'unorganized' or v_folder = '')
      and (v_search = '' or strpos(lower(d.display_name), v_search) > 0 or strpos(lower(d.original_file_name), v_search) > 0
        or starts_with(lower(d.source_reference), v_search))
      and (v_category = 'all' or d.category = v_category)
      and (v_category <> 'all' or v_view not in ('photos','contracts','invoices','offers','reports','other')
        or d.category = case v_view when 'photos' then 'photo' when 'contracts' then 'contract' when 'invoices' then 'invoice'
          when 'offers' then 'offer' when 'reports' then 'report' else 'other' end)
      and ((v_view <> 'unorganized' and v_link <> 'unlinked')
        or not exists (select 1 from public.document_links l where l.document_id = d.id and l.organization_id is not distinct from p_organization_id offset 0))
      and (v_view not in ('work', 'jobs', 'projects', 'clients', 'employees')
        or exists (select 1 from public.document_links l where l.document_id = d.id and l.organization_id is not distinct from p_organization_id
          and num_nonnulls(case when v_view in ('work', 'jobs') then l.job_id end, case when v_view in ('work', 'projects') then l.project_id end,
            case when v_view in ('work', 'clients') then l.client_id end, case when v_view in ('work', 'employees') then l.employee_id end) > 0 offset 0))
      and (v_link in ('all', 'unlinked')
        or exists (select 1 from public.document_links l where l.document_id = d.id and l.organization_id is not distinct from p_organization_id
          and num_nonnulls(case when v_link = 'jobs' then l.job_id end, case when v_link = 'projects' then l.project_id end,
            case when v_link = 'clients' then l.client_id end, case when v_link = 'employees' then l.employee_id end) > 0 offset 0))
  ), page as (
    select coalesce(jsonb_agg(row.id), '[]') ids, count(*) size
    from (
      select id from matching order by
        case when v_sort = 'name' then display_name end collate "de-DE-x-icu",
        case when v_sort = 'type' then mime_type end nulls last,
        case when v_sort = 'category' then category end,
        case when v_sort = 'size_bytes' then size_bytes end desc,
        case when v_sort = 'updated_at' then updated_at end desc,
        case when v_sort = 'created_at' then created_at end desc,
        id
      limit v_size offset v_offset
    ) row
  )
  -- A page that is not full is the last one, so it already tells the total.
  select jsonb_build_object('ids', page.ids, 'total',
    case when page.size < v_size and (page.size > 0 or v_offset = 0) then v_offset + page.size
      else (select count(*) from matching) end)
  from page
); end $$;
