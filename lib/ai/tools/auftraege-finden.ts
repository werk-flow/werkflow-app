import 'server-only';

import { type ToolValue, recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { foundLine, namedDoing } from '@/lib/ai/tools/tool-lines';
import { type JobListSection, jobListQuery } from '@/lib/jobs/list-page';
import { readJobListPage } from '@/lib/jobs/list-server';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { UNIFIED_STATUS_LABELS, getEntryUnifiedStatus } from '@/lib/jobs/unified-list';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

/** The entries one call returns: enough to answer, few enough to keep the context small. */
const RESULT_LIMIT = 10;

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
  label: 'Aufträge finden',
  doing: (input) =>
    namedDoing(
      input.suche || undefined,
      (suche) => `Sucht Aufträge zu „${suche}“`,
      AREA_DOING[input.bereich],
    ),
  description:
    'Findet Aufträge und Projekte nach Nummer, Titel oder Kunde; ein Auftrag in einem Projekt erscheint als sein Projekt. Gibt höchstens 10 Treffer mit Nummer, Titel, Status, Kunde, Terminen und Link zurück. Handwerker sehen nur ihre zugewiesene Arbeit.',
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
    const auftraege = section.entries.flatMap((entry): ToolValue[] => {
      const project = entry.type === 'project' ? projects.get(entry.id) : undefined;
      if (project) {
        return [
          {
            art: 'Projekt',
            nummer: recordText(project.projectNumber),
            titel: recordText(project.name),
            status: UNIFIED_STATUS_LABELS[getEntryUnifiedStatus({ type: 'project', project, childJobs: [] })],
            auftraege: entry.jobCount,
            kunde: customer(project.clientId),
            beginn: project.plannedStartDate,
            ende: project.plannedEndDate,
            // The link holds the editable number, so it is record text too.
            link: recordText(projectDetailHref(project)),
          },
        ];
      }
      const job = jobs.get(entry.id);
      if (!job) return [];
      return [
        {
          art: 'Auftrag',
          nummer: recordText(job.jobNumber),
          titel: recordText(job.title),
          status: UNIFIED_STATUS_LABELS[getEntryUnifiedStatus({ type: 'standalone-job', job })],
          kunde: customer(job.clientId),
          termin: job.plannedDate,
          link: recordText(jobDetailHref(job)),
        },
      ];
    });
    return {
      status: 'ok',
      value: { auftraege, gesamt: section.total },
      shown: foundLine(section.total, 'Auftrag', 'Aufträge'),
    };
  },
});
