import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { LIST_PAGE_SIZE, parseListPage } from '@/lib/ui/list-pagination';
import { countEntries, type SortColumn, type UnifiedListEntry } from './unified-list';
import { resolveAuftraegeSortColumn, type AuftraegeColumnId } from './auftraege-table-columns';

export const JOB_LIST_SECTIONS = ['active', 'parked', 'archived'] as const;
export type JobListSection = (typeof JOB_LIST_SECTIONS)[number];
export type ListSearchParams = Record<string, string | string[] | undefined>;
export type JobListQuery = {
  page: number;
  /** The list pages by `LIST_PAGE_SIZE`; the header search reads a shorter page. */
  pageSize: number;
  search: string;
  sort: SortColumn;
  direction: 'asc' | 'desc';
  entryType: 'alle' | 'jobs' | 'projekte';
  status: 'alle' | 'not_started' | 'in_progress' | 'interrupted';
  clientIds: string[];
  employeeIds: string[];
  dateFrom: string;
  dateTo: string;
  /** Only entries without a date (`list_job_entries_page`): a job's planned date, a project's planned start. */
  undated?: boolean;
  /** Only entries with a customer of their own: the KI start's customer card. */
  withClient?: boolean;
  enabled: boolean;
};
const single = (value: string | string[] | undefined): string => (typeof value === 'string' ? value : '');
const ids = (value: string | string[] | undefined): string[] =>
  single(value)
    .split(',')
    .filter((id) => uuidSchema.safeParse(id).success);

/**
 * The sort direction a list opens with: an employee reads the earliest date
 * first (overdue and running work, then the next visits, undated last), the
 * office the newest first.
 */
export function defaultJobListDirection(isAdminOrManager: boolean): 'asc' | 'desc' {
  return isAdminOrManager ? 'desc' : 'asc';
}

export function parseJobListQuery(
  params: ListSearchParams,
  section: JobListSection,
  visibleColumns?: AuftraegeColumnId[],
  defaultDirection: 'asc' | 'desc' = 'desc',
): JobListQuery {
  const read = (key: string): string => single(params[`${section}_${key}`]);
  const sort = z
    .enum(['nr', 'bezeichnung', 'kunde', 'status', 'prioritaet', 'datum'])
    .catch('datum')
    .parse(read('sort'));
  const direction = z.enum(['asc', 'desc']).catch(defaultDirection).parse(read('direction'));
  const entryType = z.enum(['alle', 'jobs', 'projekte']).catch('alle').parse(read('type'));
  const status = z
    .enum(['alle', 'not_started', 'in_progress', 'interrupted'])
    .catch('alle')
    .parse(read('status'));
  // Only the active list offers „Ohne Termin“, and it wins over bounds that contradict it.
  const undated = section === 'active' && read('undated') === '1';
  const date = (key: string): string =>
    !undated && z.iso.date().safeParse(read(key)).success ? read(key) : '';
  return {
    page: parseListPage(read('page')),
    pageSize: LIST_PAGE_SIZE,
    // Trimmed again after the cut: the list compares its field, trimmed, with this value.
    search: read('q').trim().slice(0, 250).trimEnd(),
    sort: visibleColumns ? resolveAuftraegeSortColumn(sort, visibleColumns) : sort,
    direction,
    entryType,
    status,
    clientIds: ids(params[`${section}_clients`]),
    employeeIds: ids(params[`${section}_employees`]),
    dateFrom: date('from'),
    dateTo: date('to'),
    undated,
    enabled: section !== 'archived' || read('open') === '1',
  };
}

type JobListLink = { search?: string; entryType?: JobListQuery['entryType'] };
/** Only the active list knows „Ohne Termin“, and only the archive starts closed. */
type JobListLinks = {
  active?: JobListLink & { undated?: true; status?: JobListQuery['status']; open?: never };
  parked?: JobListLink & { undated?: never; open?: never };
  archived?: JobListLink & { undated?: never; open?: true };
};

/** The one address of the job list with choices already made, in the keys `parseJobListQuery` reads. */
export function jobListHref(sections: JobListLinks): string {
  const params = new URLSearchParams();
  if (sections.active?.status) params.set('active_status', sections.active.status);
  for (const section of JOB_LIST_SECTIONS) {
    const link = sections[section];
    if (link?.search) params.set(`${section}_q`, link.search);
    if (link?.undated) params.set(`${section}_undated`, '1');
    if (link?.entryType) params.set(`${section}_type`, link.entryType);
    if (link?.open) params.set(`${section}_open`, '1');
  }
  return `/auftraege?${params}`;
}

/**
 * A query of a whole section, newest date first, with `overrides`: where a
 * reader outside the list page starts, such as WerkFlow KI's.
 */
export function jobListQuery(overrides: Partial<JobListQuery> = {}): JobListQuery {
  return {
    page: 1,
    pageSize: LIST_PAGE_SIZE,
    search: '',
    sort: 'datum',
    direction: 'desc',
    entryType: 'alle',
    status: 'alle',
    clientIds: [],
    employeeIds: [],
    dateFrom: '',
    dateTo: '',
    enabled: true,
    ...overrides,
  };
}

/** What a section holds before its search and filters. Only the office's active section counts the entries without a date. */
export type SectionCounts = Record<JobListQuery['status'], number> & { undated?: number | undefined };

const listEntryId = (entry: UnifiedListEntry): string =>
  entry.type === 'project' ? entry.project.id : entry.job.id;

/**
 * The shown entries, reduced to what the user's own changes move for certain. The rest keeps the
 * server's count until its next read: a job under a project counts through the project, a create may
 * already be in any read after the one it was made on (`createdOnRead`), and a deleted project turns its
 * jobs, which the page may not hold, into entries of their own.
 */
export function countedEntries(
  shown: UnifiedListEntry[],
  served: UnifiedListEntry[],
  createdOnRead: (id: string) => boolean,
): UnifiedListEntry[] {
  const servedIds = new Set(served.map(listEntryId));
  const shownIds = new Set(shown.map(listEntryId));
  return [
    ...shown.filter(
      (entry) =>
        !(entry.type === 'standalone-job' && entry.job.projectId) &&
        (servedIds.has(listEntryId(entry)) || createdOnRead(listEntryId(entry))),
    ),
    ...served.filter((entry) => entry.type === 'project' && !shownIds.has(listEntryId(entry))),
  ];
}

/**
 * A section's counts with the user's own changes the server does not know yet: its counts, moved by the
 * difference between the counted entries and the ones its page brought. A failed change leaves the shown
 * entries, so it goes back by itself.
 */
export function currentSectionCounts(
  shown: UnifiedListEntry[],
  served: UnifiedListEntry[],
  server: SectionCounts | undefined,
): SectionCounts {
  const { undated, ...now } = countEntries(shown);
  if (!server) return now;
  const before = countEntries(served);
  return {
    alle: server.alle + now.alle - before.alle,
    not_started: server.not_started + now.not_started - before.not_started,
    in_progress: server.in_progress + now.in_progress - before.in_progress,
    interrupted: server.interrupted + now.interrupted - before.interrupted,
    undated: server.undated === undefined ? undefined : server.undated + undated - before.undated,
  };
}

/** A section's page as the browser gets it. A project's row takes its job counts from the project. */
type JobListSectionPage = {
  entries: { id: string; type: 'standalone-job' | 'project'; assignedUserIds: string[] }[];
  total: number;
  statusCounts: SectionCounts;
};
export type JobListPages = Record<JobListSection, JobListSectionPage>;
export type JobListQueries = Record<JobListSection, JobListQuery>;
export type JobListPagination = { queries: JobListQueries; pages: JobListPages };

export const entityIdPageSchema = z.object({
  ids: z.array(uuidSchema),
  total: z.number().int().nonnegative(),
});

export function retainPageEntries(
  entries: UnifiedListEntry[],
  selectedIds: string[],
  initialIds: Set<string>,
  pendingIds: Set<string>,
): UnifiedListEntry[] {
  const positions = new Map(selectedIds.map((id, index) => [id, index]));
  return entries
    .filter(
      (entry) =>
        positions.has(listEntryId(entry)) ||
        !initialIds.has(listEntryId(entry)) ||
        pendingIds.has(listEntryId(entry)),
    )
    .sort(
      (first, second) =>
        (positions.get(listEntryId(first)) ?? -1) - (positions.get(listEntryId(second)) ?? -1),
    );
}
