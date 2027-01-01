// The list of Aufträge puts a project where its jobs put it. The cases are those of the SQL test,
// so the page the database selects and the row the browser draws agree. The project's own page reads the same.
// check:changed scans supabase/tests/project_state_in_lists.sql
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  projectDates,
  projectProgress,
  workState as rowState,
} from '@/components/auftraege/list/unified-auftraege-display';
import { job } from '../../tests/ui-contracts/example-job';
import { projectStatusPill, projectStatusPills } from '@/components/auftraege/job-status';
import { projectBadges } from '@/components/auftraege/project-detail/project-detail-badges';
import { buildProjectDetailMetadataFields } from '@/components/auftraege/project-detail/project-detail-metadata-fields';
import { StatusPill } from '@/components/ui/badge';
import { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';
import {
  countProjectJobs,
  projectStatusByJobs,
  type DerivedProjectStatus,
  type Job,
  type Project,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { buildUnifiedList, getEntryUnifiedStatus, splitEntries } from '@/lib/jobs/unified-list';
import { inertRouter } from '@/lib/testing/inert-router';
import { resolveProjectHandoverExecutionState } from '@/lib/work-handover/project-state';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { z } from '@/lib/zod';

const workState = z.enum([
  'not_started',
  'in_progress',
  'interrupted',
  'execution_complete',
  'handed_over',
  'cancelled',
]);
const caseSchema = z.object({
  label: z.string(),
  ownState: workState.nullable(),
  setStatus: z.enum(['nicht_begonnen', 'in_bearbeitung', 'abgeschlossen', 'geparkt']).nullable(),
  jobs: z.array(
    z.object({
      status: z.enum(['nicht_bearbeitet', 'in_bearbeitung', 'fertig', 'geparkt']),
      state: workState.nullable(),
    }),
  ),
  workState,
  section: z.enum(['active', 'parked', 'archived']),
  listState: z.union([workState, z.literal('parked')]),
});
type Case = z.infer<typeof caseSchema>;

const sqlTest = readFileSync(
  resolve(import.meta.dir, '../../supabase/tests/project_state_in_lists.sql'),
  'utf8',
);
const cases = z.array(caseSchema).parse(JSON.parse(sqlTest.split('$cases$')[1] ?? ''));

const STAMP = '2026-08-20T08:00:00.000Z';
const shared = {
  organizationId: 'org-1',
  clientId: null,
  description: null,
  executionVersion: 0,
  siteId: null,
  contactId: null,
  createdBy: 'user-1',
  createdAt: STAMP,
  updatedAt: STAMP,
};

function jobsOf({ jobs }: Case): Job[] {
  return jobs.map(({ status, state }, index) => ({
    ...shared,
    id: `job-${index}`,
    projectId: 'project-1',
    jobNumber: null,
    title: 'Montage',
    status,
    executionState: state,
    priority: 'mittel',
    plannedDate: null,
    plannedTime: null,
    estimatedDurationMinutes: null,
    plannedWorkingMinutes: null,
    actualCompletionDate: null,
    location: null,
  }));
}

/** The project as a list shows it: the server counted all its jobs, the list holds `listed`. */
function shownProject(example: Case, listed = jobsOf(example)): ProjectWithDetails {
  const project: ProjectWithDetails = {
    ...shared,
    id: 'project-1',
    name: example.label,
    projectNumber: null,
    statusOverride: example.setStatus,
    executionStateOverride: example.ownState,
    executionOverrideReason: null,
    plannedStartDate: null,
    plannedEndDate: null,
    client: null,
    ...countProjectJobs(jobsOf(example)),
  };
  let shown: ProjectWithDetails[] = [];
  function List({ onShow }: { onShow: (projects: ProjectWithDetails[]) => void }) {
    const { projects } = useLiveAuftraegeData({
      initialJobs: listed,
      initialProjects: [project],
      initialJobAssignmentMap: {},
    });
    onShow(projects);
    return null;
  }
  renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <List
        onShow={(projects) => {
          shown = projects;
        }}
      />
    </AppRouterContext.Provider>,
  );
  const [only] = shown;
  if (!only) throw new Error('The list lost its project.');
  return only;
}

/** The project's status as its page shows it, in the header and in the field „Status“. */
function pageOf(project: Project, jobs: Job[], isAdminOrManager = false): { header: string; field: string } {
  const liveDerivedStatus: DerivedProjectStatus = {
    statusByJobs: projectStatusByJobs(countProjectJobs(jobs)),
    progress: 0,
    trafficLight: 'green',
  };
  const fields = buildProjectDetailMetadataFields({
    project,
    liveProject: project,
    liveDerivedStatus,
    isAdminOrManager,
    setLiveProject: () => {},
  });
  return {
    header: renderToStaticMarkup(projectBadges({ liveProject: project, liveDerivedStatus })),
    field: renderToStaticMarkup(fields.find((field) => field.label === 'Status')?.value),
  };
}

describe('a project in the list of Aufträge', () => {
  test('a standalone job cancelled while parked leaves the Parkplatz', () => {
    const cancelled: Job = { ...job, projectId: null, status: 'geparkt', executionState: 'cancelled' };
    const entries = buildUnifiedList([cancelled], []);
    expect(splitEntries(entries).archived).toEqual(entries);
    const pill = renderToStaticMarkup(rowState(cancelled).pill);
    expect(pill).not.toContain('Geparkt');
    expect(pill).toContain(WORK_EXECUTION_LABELS.cancelled);
  });

  test.each(cases)('with $label', (example) => {
    const jobs = jobsOf(example);
    expect(resolveProjectHandoverExecutionState(example.ownState, example.setStatus, jobs)).toBe(
      example.workState,
    );
    const project = shownProject(example);
    const entries = buildUnifiedList(jobs, [project]);
    if (example.listState === 'interrupted') expect(projectStatusPill(project).children).toBe('Unterbrochen');
    if (example.listState === 'cancelled')
      expect(renderToStaticMarkup(rowState(project).pill)).not.toContain('Geparkt');
    expect(entries.map(getEntryUnifiedStatus)).toEqual([example.listState]);
    expect(splitEntries(entries)[example.section]).toEqual(entries);
  });

  test.each(cases)('keeps its state in a list that holds one of its jobs, with $label', (example) => {
    for (const job of jobsOf(example)) {
      const entries = buildUnifiedList([job], [shownProject(example, [job])]);
      expect(entries.map(getEntryUnifiedStatus)).toEqual([example.listState]);
    }
  });

  test('names its start and its end, across the turn of the year', () => {
    const [example] = cases;
    if (!example) throw new Error('Missing project');
    const dates = { plannedStartDate: '2026-12-28', plannedEndDate: '2027-01-08' };
    expect(projectDates({ ...shownProject(example), ...dates })).toBe('28.12.2026 – 08.01.2027');
  });

  test('the progress bar leaves out cancelled jobs', () => {
    const example = cases.find((item) => item.label === 'finished and cancelled jobs');
    if (!example) throw new Error('Missing mixed project');
    const project = shownProject(example);
    expect(renderToStaticMarkup(projectProgress(project, 'green'))).toContain('1 von 1');
  });

  test('says „Storniert“ in the tone of a cancelled job once every job is cancelled', () => {
    const cancelled = cases.filter((example) => example.listState === 'cancelled');
    expect(cancelled.length).toBeGreaterThan(1);
    for (const example of cancelled)
      expect(projectStatusPill(shownProject(example))).toEqual({
        domain: 'work',
        state: 'cancelled',
        children: WORK_EXECUTION_LABELS.cancelled,
      });
  });

  test.each(cases)('reads the same on its page, with $label', (example) => {
    const project = shownProject(example);
    const listPill = projectStatusPill(project);
    const { header, field } = pageOf(project, jobsOf(example));
    // The narrow facts column may break the words onto a second line.
    expect(field).toBe(renderToStaticMarkup(<StatusPill wrap {...listPill} />));
    const { word, origin, withOrigin } = projectStatusPills(project, projectStatusByJobs(project));
    const badge = renderToStaticMarkup(<StatusPill {...word} />);
    expect(header).toContain(badge);
    expect(withOrigin).toEqual(listPill);
    const office = pageOf(project, jobsOf(example), true).field;
    if (listPill.domain === 'work') {
      expect(origin).toBeNull();
      expect(word).toEqual(listPill);
      expect(office).toBe(field);
    } else {
      const source = example.setStatus ? 'Altbestand' : 'automatisch';
      expect(origin).toBe(source);
      expect(listPill.children).toBe(`${word.children} · ${source}`);
      expect(office).toContain(badge);
      expect(office.replace(/<[^>]+>/g, '')).toBe(`${word.children} ${source}`);
    }
  });
});
