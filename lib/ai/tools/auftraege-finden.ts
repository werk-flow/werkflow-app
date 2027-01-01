import 'server-only';

import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { pageLink, type ToolCallBody } from '@/lib/ai/thread-rows';
import { type ToolValue, recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { foundLine, namedDoing } from '@/lib/ai/tools/tool-lines';
import { type JobListSection, jobListQuery } from '@/lib/jobs/list-page';
import { readJobListPage } from '@/lib/jobs/list-server';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { type Job, type Project, getJobDisplayTitle, getProjectDisplayTitle } from '@/lib/jobs/types';
import { getEntryUnifiedStatus } from '@/lib/jobs/unified-list';
import { UNIFIED_STATUS_LABELS } from '@/lib/work-lifecycle/status-labels';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { readInBatches } from '@/lib/supabase/query-batches';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

/** The entries one call returns: enough to answer, few enough to keep the context small. */
const RESULT_LIMIT = 10;

type Match = NonNullable<ToolCallBody['jobs']>['rows'][number];

function short(value: string | null | undefined, limit: number): string {
  if (!value) return '';
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit - 1);
  return (cut.isWellFormed() ? cut : cut.slice(0, -1)) + '…';
}

/** The signed-in reader can see a job without being allowed to see its site. */
async function siteCities(
  orgId: string,
  records: (Job | Project)[],
): Promise<Map<string, string | null> | null> {
  const ids = records.flatMap((row) => (row.siteId ? [row.siteId] : []));
  if (!ids.length) return new Map();
  try {
    const client = await createSupabaseServerClient();
    const result = await readInBatches(ids, (batch) =>
      client
        .from('client_sites')
        .select('id, city')
        .eq('organization_id', orgId)
        .in('id', [...batch]),
    );
    if (result.error) throw result.error;
    return new Map(result.data.map((site) => [site.id, site.city]));
  } catch (error) {
    logError('Job search could not load site cities', error);
    return null;
  }
}

function matchFor(
  record: Job | Project,
  href: string,
  display: {
    clients: Record<string, string>;
    cities: Map<string, string | null> | null;
    active: boolean;
    office: boolean;
  },
): Match {
  const { clients, cities, active, office } = display;
  const project = 'projectNumber' in record;
  const waiting = active && !(project ? record.plannedStartDate : record.plannedDate);
  // A number requiring an escape cannot be a chat link. Detail pages look up numbers, never ids.
  const number = project ? record.projectNumber : record.jobNumber;
  const place =
    !cities || (record.siteId && !cities.has(record.siteId))
      ? null
      : (record.siteId && cities.get(record.siteId)) || (project ? null : record.location);
  return {
    project,
    href: pageLink.shape.href.safeParse(href).success ? href : '/auftraege',
    label: short(project ? getProjectDisplayTitle(record) : getJobDisplayTitle(record), 200),
    number: short(number, 100),
    customer: short(record.clientId && clients[record.clientId], 100),
    place: short(place, 80),
    ...(waiting && { waitingSince: formatBerlinLocalDate(record.createdAt) }),
    ...(waiting && !project && office && { planningId: record.id }),
  };
}

/** `ohne_termin` is open work without a date: a job's planned date, a project's start. */
const SECTIONS: Readonly<Record<'offen' | 'ohne_termin' | 'geparkt' | 'abgeschlossen', JobListSection>> = {
  offen: 'active',
  ohne_termin: 'active',
  geparkt: 'parked',
  abgeschlossen: 'archived',
};

/**
 * Aufträge and Projekte through the reader of `/auftraege`: an employee finds
 * only assigned work, the office all of it.
 */
/** What a search for every job of an area does: the area names its object. */
const AREA_DOING = {
  offen: 'Sucht offene Aufträge',
  ohne_termin: 'Sucht Aufträge ohne Termin',
  geparkt: 'Sucht geparkte Aufträge',
  abgeschlossen: 'Sucht abgeschlossene Aufträge',
} as const;

export const auftraegeFinden = defineTool({
  name: 'auftraege_finden',
  label: 'Aufträge',
  doing: (input) =>
    namedDoing(
      input.suche || undefined,
      (suche) => `Sucht Aufträge zu „${suche}“`,
      AREA_DOING[input.bereich],
    ),
  description:
    'Findet bis zu 10 Aufträge nach Nummer, Titel oder Kunde, Projektaufträge als Projekt. Handwerker sehen nur zugewiesene Arbeit. Der Chat zeigt die Treffer als Liste. Fasse sie kurz zusammen, ohne sie aufzuzählen.',
  input: z.strictObject({
    suche: z.string().trim().max(100).default('').describe('Nummer, Titel oder Kundenname; leer für alle'),
    bereich: z.enum(['offen', 'ohne_termin', 'geparkt', 'abgeschlossen']).default('offen'),
    kundeId: uuidSchema.optional().describe('Nur Aufträge dieses Kunden, aus kunden_finden'),
  }),
  roles: ['admin', 'buero', 'employee'],
  control: 'read',
  audit: 'ledger',
  idempotency: 'not_needed',
  dataClasses: ['work', 'customer'],
  writesMemory: false,
  async execute(input, ctx) {
    const asked = SECTIONS[input.bereich];
    const query = (section: JobListSection) =>
      jobListQuery({
        pageSize: RESULT_LIMIT,
        search: input.suche,
        clientIds: input.kundeId ? [input.kundeId] : [],
        undated: input.bereich === 'ohne_termin',
        enabled: section === asked,
      });
    const page = await readJobListPage(ctx, {
      active: query('active'),
      parked: query('parked'),
      archived: query('archived'),
    });
    if (page === 'load_failed') return { status: 'failed' };
    const jobs = new Map(page.jobs.map((job) => [job.id, job]));
    const projects = new Map(page.projects.map((project) => [project.id, project]));
    const customer = (clientId: string | null) =>
      recordText(clientId ? (page.clientMap[clientId] ?? null) : null);
    const section = page.pagination.pages[asked];
    const display = {
      clients: page.clientMap,
      cities: await siteCities(ctx.orgId, [...page.jobs, ...page.projects]),
      active: asked === 'active',
      office: ctx.isManagerOrAbove,
    };
    const rows: Match[] = [];
    const auftraege = section.entries.flatMap((entry): ToolValue[] => {
      const project = entry.type === 'project' ? projects.get(entry.id) : undefined;
      if (project) {
        const href = project.projectNumber ? projectDetailHref(project) : '/auftraege';
        rows.push(matchFor(project, href, display));
        return [
          {
            art: 'Projekt',
            nummer: recordText(project.projectNumber),
            titel: recordText(project.name),
            status: UNIFIED_STATUS_LABELS[getEntryUnifiedStatus({ type: 'project', project, childJobs: [] })],
            auftraege: project.jobCount,
            kunde: customer(project.clientId),
            beginn: project.plannedStartDate,
            ende: project.plannedEndDate,
            // The link holds the editable number, so it is record text too.
            link: recordText(href),
          },
        ];
      }
      const job = entry.type === 'standalone-job' ? jobs.get(entry.id) : undefined;
      if (!job) return [];
      const href = job.jobNumber ? jobDetailHref(job) : '/auftraege';
      rows.push(matchFor(job, href, display));
      return [
        {
          art: 'Auftrag',
          nummer: recordText(job.jobNumber),
          titel: recordText(job.title),
          status: UNIFIED_STATUS_LABELS[getEntryUnifiedStatus({ type: 'standalone-job', job })],
          kunde: customer(job.clientId),
          termin: job.plannedDate,
          link: recordText(href),
        },
      ];
    });
    return {
      status: 'ok',
      value: { auftraege, gesamt: section.total },
      shown: {
        ...foundLine(section.total, 'Auftrag', 'Aufträge', input),
        ...(rows.length > 0 && {
          source: {
            label: input.bereich === 'ohne_termin' ? 'Aufträge · Ohne Termin' : 'Aufträge',
            href: '/auftraege',
          },
          jobs: { total: section.total, rows },
        }),
      },
    };
  },
});
