import 'server-only';

import { createHash } from 'node:crypto';

import type { AdminClient } from '@/lib/supabase/admin';
import type { Json } from '@werkflow/database-types';
import { toJson } from '@/lib/supabase/json';
import { readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { readCorrectedJobTime } from '@/lib/time-tracking/job-entry-read';
import { collectJobWorkSessions, type JobWorkSession } from '@/lib/time-tracking/job-work-sessions';

import { MAX_HANDOVER_SOURCE_ROWS } from './sources';
import type { WorkHandoverTarget } from './types';

// The time and material summaries a handover release freezes. The actions in
// actions.ts establish the handover holder before they load them.

const MAX_HANDOVER_SUMMARY_ROWS = 5_000;
const MATERIAL_SELECTION = 'id, planned_quantity, taken_quantity, returned_quantity, status';

type MaterialRow = {
  id: string;
  planned_quantity: number;
  taken_quantity: number;
  returned_quantity: number;
};

async function readTargetJobIds(
  admin: AdminClient,
  organizationId: string,
  target: WorkHandoverTarget,
): Promise<string[]> {
  if (target.targetType === 'job') return [target.targetId];
  const projectJobsResult = await admin
    .from('jobs')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('project_id', target.targetId)
    .limit(MAX_HANDOVER_SOURCE_ROWS + 1);
  if (projectJobsResult.error) throw new Error('work_handover_summary_load_failed');
  if ((projectJobsResult.data?.length ?? 0) > MAX_HANDOVER_SOURCE_ROWS) {
    throw new Error('work_handover_sources_overflow');
  }
  return (projectJobsResult.data ?? []).map((job) => job.id);
}

// Read in pages: `.limit()` alone stops at PostgREST's 1,000 rows without
// an error, so the overflow check below never saw a longer result.
function readMaterialRows(
  admin: AdminClient,
  organizationId: string,
  target: WorkHandoverTarget,
  jobIds: string[],
) {
  return Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('job_material_lines')
          .select(MATERIAL_SELECTION)
          .eq('organization_id', organizationId)
          .eq(target.targetType === 'job' ? 'job_id' : 'project_id', target.targetId)
          .order('id')
          .range(from, to),
      MAX_HANDOVER_SUMMARY_ROWS,
    ),
    ...(target.targetType === 'project'
      ? [
          readInBatches(jobIds, (batch) =>
            readCompleteRows(
              (from, to) =>
                admin
                  .from('job_material_lines')
                  .select(MATERIAL_SELECTION)
                  .eq('organization_id', organizationId)
                  .in('job_id', [...batch])
                  .order('id')
                  .range(from, to),
              MAX_HANDOVER_SUMMARY_ROWS,
            ),
          ),
        ]
      : []),
  ]);
}

/**
 * The work sessions of the jobs as their time cards list them, oldest first: live, added and
 * corrected time. The caller established that the reader may review handovers: the summary covers
 * everyone's time for them, also when they may not see it elsewhere.
 */
async function readWorkSessions(
  admin: AdminClient,
  organizationId: string,
  jobIds: readonly string[],
): Promise<JobWorkSession[]> {
  const jobs = await readCorrectedJobTime(admin, { organizationId, jobIds, onlyUserId: null });
  if (!jobs) throw new Error('work_handover_summary_load_failed');
  return jobs
    .flatMap(({ jobId, entries }) => collectJobWorkSessions(entries, jobId))
    .toSorted(
      (left, right) =>
        Date.parse(left.clockIn.timestamp) - Date.parse(right.clockIn.timestamp) ||
        left.clockIn.id.localeCompare(right.clockIn.id),
    );
}

/** The latest instant of the sessions: an end, or the start of one that has none. */
const lastInstant = (sessions: readonly JobWorkSession[]): string | null =>
  sessions
    .map(({ clockIn, clockOut }) => (clockOut ?? clockIn).timestamp)
    .toSorted((left, right) => Date.parse(left) - Date.parse(right))
    .at(-1) ?? null;

function fingerprint(rows: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(rows), 'utf8').digest('hex');
}

function summarize(
  sessions: JobWorkSession[],
  materialRows: MaterialRow[],
): { timeSummary: Json; materialSummary: Json } {
  return {
    timeSummary: toJson({
      'Erfasste Buchungen': sessions.length,
      'Erste Buchung': sessions[0]?.clockIn.timestamp ?? null,
      'Letzte Buchung': lastInstant(sessions),
      Quellenfingerabdruck: fingerprint(
        sessions.map(({ clockIn, clockOut }) => [
          clockIn.id,
          clockIn.timestamp,
          clockOut?.id ?? null,
          clockOut?.timestamp ?? null,
        ]),
      ),
      Hinweis: 'Die Vollständigkeit der Zeitsegmente ist in Phase 1 nicht automatisch bewertet.',
    }),
    materialSummary: toJson({
      Materialpositionen: materialRows.length,
      'Geplante Menge': materialRows.reduce((sum, row) => sum + row.planned_quantity, 0),
      'Entnommene Menge': materialRows.reduce((sum, row) => sum + row.taken_quantity, 0),
      'Zurückgegebene Menge': materialRows.reduce((sum, row) => sum + row.returned_quantity, 0),
      Quellenfingerabdruck: fingerprint(materialRows),
      Hinweis: 'Verbrauch und Abrechenbarkeit werden in Phase 1 nicht automatisch bewertet.',
    }),
  };
}

export async function loadFrozenSummaries(
  admin: AdminClient,
  organizationId: string,
  target: WorkHandoverTarget,
): Promise<{ timeSummary: Json; materialSummary: Json }> {
  const jobIds = await readTargetJobIds(admin, organizationId, target);
  const [sessions, materialResults] = await Promise.all([
    readWorkSessions(admin, organizationId, jobIds),
    readMaterialRows(admin, organizationId, target, jobIds),
  ]);
  const materialError = materialResults.find((result) => result.error)?.error;
  if (materialError) {
    throw new Error(
      materialError.code === 'row_overflow'
        ? 'work_handover_summary_overflow'
        : 'work_handover_summary_load_failed',
    );
  }
  const materialRows = [
    ...new Map(materialResults.flatMap((result) => result.data).map((row) => [row.id, row])).values(),
  ].toSorted((left, right) => left.id.localeCompare(right.id));
  if (materialRows.length > MAX_HANDOVER_SUMMARY_ROWS) {
    throw new Error('work_handover_summary_overflow');
  }
  return summarize(sessions, materialRows);
}
