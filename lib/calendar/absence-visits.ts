import 'server-only';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { addLocalDays, formatBerlinLocalDateTime, resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { loadOccurrenceDispatchStates } from '@/lib/dispatch/server';
import { readVisitsInPeriod } from '@/lib/planning/period-visits';
import type { AdminClient } from '@/lib/supabase/admin';
import { mapInWindows } from '@/lib/supabase/query-batches';
import { z } from '@/lib/zod';
import type { AbsenceAffectedVisit } from './absence-visits-types';
import { isNoteEntry } from './board';

// Boundary schema of the read below: the embeds are selected as a string, so
// the rows are parsed instead of cast.
const affectedOccurrenceRowSchema = z.object({
  id: z.string(),
  entry_kind: z.enum(['job_visit', 'internal']),
  internal_type: z.enum(['internal_work', 'meeting', 'training', 'other']).nullable(),
  time_kind: z.enum(['timed', 'all_day']),
  title: z.string().nullable(),
  start_at: z.string().nullable(),
  end_at: z.string().nullable(),
  start_date: z.string().nullable(),
  end_date_exclusive: z.string().nullable(),
  assignments: z.array(z.object({ id: z.string(), employee_record_id: z.string() })),
  job: z
    .object({
      title: z.string(),
      description: z.string().nullable(),
      job_number: z.string().nullable(),
      status: z.enum(['nicht_bearbeitet', 'in_bearbeitung', 'fertig', 'geparkt']),
    })
    .nullable(),
});
type AffectedOccurrenceRow = z.infer<typeof affectedOccurrenceRowSchema>;

const AFFECTED_OCCURRENCE_SELECT: string = [
  'id, entry_kind, internal_type, time_kind, title, start_at, end_at, start_date, end_date_exclusive',
  'assignments:planning_occurrence_assignments(id, employee_record_id, person:employee_records!inner(id))',
  'job:jobs!planning_occurrences_job_id_fkey(title, description, job_number, status)',
].join(', ');

/** One person's absence over inclusive Berlin dates. */
export type AbsenceVisitWindow = { employeeRecordId: string; from: string; to: string };

/** One affected visit with the assignment that puts the absent person on it. */
export type AbsenceAffectedAssignment = { assignmentId: string; visit: AbsenceAffectedVisit };

type InstantWindow = { from: string; to: string; fromInstant: string; toInstant: string };
type AbsenceInstantWindow = InstantWindow & { employeeRecordId: string };

/**
 * Absences per read. A read returns each person's visits in every window of its
 * batch, so the batch bounds the rows nobody asked for.
 */
const ABSENCE_BATCH_SIZE = 15;

/** The Berlin dates as the instants the timed visits compare with; null for a date that does not exist. */
function toInstantWindow(absence: AbsenceVisitWindow): AbsenceInstantWindow | null {
  const fromInstant = resolveBerlinWallTime(`${absence.from}T00:00`);
  const toInstant = resolveBerlinWallTime(`${addLocalDays(absence.to, 1)}T00:00`);
  if (!fromInstant || !toInstant) return null;
  return {
    ...absence,
    fromInstant: fromInstant.instant.toISOString(),
    toInstant: toInstant.instant.toISOString(),
  };
}

/** The absences in reads of at most ABSENCE_BATCH_SIZE, one person's together. */
function absenceBatches(absences: readonly AbsenceInstantWindow[]): AbsenceInstantWindow[][] {
  const ordered = absences.toSorted((left, right) =>
    `${left.employeeRecordId} ${left.from}`.localeCompare(`${right.employeeRecordId} ${right.from}`),
  );
  const batches: AbsenceInstantWindow[][] = [];
  for (let index = 0; index < ordered.length; index += ABSENCE_BATCH_SIZE) {
    batches.push(ordered.slice(index, index + ABSENCE_BATCH_SIZE));
  }
  return batches;
}

function overlaps(row: AffectedOccurrenceRow, window: InstantWindow): boolean {
  if (row.start_at && row.end_at) {
    return (
      Date.parse(row.start_at) < Date.parse(window.toInstant) &&
      Date.parse(row.end_at) > Date.parse(window.fromInstant)
    );
  }
  return (
    row.start_date !== null &&
    row.end_date_exclusive !== null &&
    row.start_date <= window.to &&
    row.end_date_exclusive > window.from
  );
}

/**
 * The scheduled visits of one batch's people over its windows in one paged
 * read; 'overflow' past the row bound, null when the read fails.
 */
async function readAffectedOccurrences(
  admin: AdminClient,
  orgId: string,
  batch: readonly AbsenceInstantWindow[],
): Promise<AffectedOccurrenceRow[] | 'overflow' | null> {
  const employeeRecordIds = [...new Set(batch.map((absence) => absence.employeeRecordId))];
  const rows = await readVisitsInPeriod<unknown, { message: string; code?: string }>(
    admin,
    { orgId, periods: batch, people: employeeRecordIds },
    (visits, from, to) =>
      visits
        .select(AFFECTED_OCCURRENCE_SELECT)
        .in('assignments.person.id', employeeRecordIds)
        .eq('status', 'scheduled')
        .order('id')
        .range(from, to),
  );
  if (rows.error?.code === 'row_overflow') return 'overflow';
  if (rows.error) {
    logReadFailure('loadAbsenceAffectedVisits: occurrences failed', { code: rows.error.code ?? 'unknown' });
    return null;
  }
  const parsed = z.array(affectedOccurrenceRowSchema).safeParse(rows.data);
  if (!parsed.success) {
    logReadFailure('loadAbsenceAffectedVisits: occurrences failed', { code: 'unexpected_shape' });
    return null;
  }
  // Parked jobs and notes are not work an absence takes away, as on the Plantafel.
  return parsed.data.filter(
    (row) =>
      row.job?.status !== 'geparkt' &&
      !isNoteEntry({ entryKind: row.entry_kind, internalType: row.internal_type, timeKind: row.time_kind }),
  );
}

function toAffectedVisit(row: AffectedOccurrenceRow, dispatchState: AbsenceAffectedVisit['dispatchState']) {
  const startLocal = row.start_at ? formatBerlinLocalDateTime(row.start_at) : null;
  const date = startLocal?.slice(0, 10) ?? row.start_date;
  if (!date) return null;
  return {
    occurrenceId: row.id,
    date,
    time: startLocal?.slice(11, 16) ?? null,
    title: row.job?.title.trim() || row.job?.description?.trim() || row.title || '—',
    jobNumber: row.job?.job_number ?? null,
    dispatchState,
  } satisfies AbsenceAffectedVisit;
}

/**
 * The scheduled visits of a batch. A batch's windows span every absence in
 * it, so other people's visits inside another person's window fill the read:
 * a read past the row bound splits the batch until each part fits. A single
 * absence past the bound fails; null then or when a read fails.
 */
async function readBatchOccurrences(
  admin: AdminClient,
  orgId: string,
  batch: readonly AbsenceInstantWindow[],
): Promise<AffectedOccurrenceRow[] | null> {
  const rows: AffectedOccurrenceRow[] = [];
  const parts = [batch];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const read = await readAffectedOccurrences(admin, orgId, part);
    if (read === null) return null;
    if (read !== 'overflow') {
      rows.push(...read);
    } else if (part.length === 1) {
      logReadFailure('loadAbsenceAffectedVisits: occurrences failed', { code: 'row_overflow' });
      return null;
    } else {
      const half = Math.ceil(part.length / 2);
      parts.push(part.slice(half), part.slice(0, half));
    }
  }
  return rows;
}

/**
 * A visit two batches both reach comes back twice, each copy with only its
 * batch's people: one row per visit, with every person either copy carries.
 */
function mergeBatchRows(rows: readonly AffectedOccurrenceRow[]): AffectedOccurrenceRow[] {
  const byId = new Map<string, AffectedOccurrenceRow>();
  for (const row of rows) {
    const assignments = [...(byId.get(row.id)?.assignments ?? []), ...row.assignments];
    byId.set(row.id, {
      ...row,
      assignments: [...new Map(assignments.map((entry) => [entry.id, entry])).values()],
    });
  }
  return [...byId.values()];
}

/**
 * The scheduled visits each absence takes its person away from, in the
 * calendar's order and in the order of the absences, each with that person's
 * dispatch state and assignment. The reads follow the number of absences in
 * batches, never the number of visits. Null when a read fails or overflows, or
 * a date does not exist: a missing list is never „nothing affected“.
 */
export async function loadAbsencesAffectedVisits(input: {
  admin: AdminClient;
  orgId: string;
  absences: readonly AbsenceVisitWindow[];
}): Promise<AbsenceAffectedAssignment[][] | null> {
  const { admin, orgId, absences } = input;
  const known = absences.flatMap((absence) => {
    const window = toInstantWindow(absence);
    return window ? [window] : [];
  });
  if (known.length !== absences.length) return null;
  const batches = await mapInWindows(
    absenceBatches(known),
    (batch) => readBatchOccurrences(admin, orgId, batch),
    (rows) => rows === null,
  );
  if (batches.some((rows) => rows === null)) return null;
  const occurrences = mergeBatchRows(batches.flatMap((rows) => rows ?? []));
  const dispatch = await loadOccurrenceDispatchStates(
    admin,
    orgId,
    occurrences.map((row) => row.id),
  );
  if (!dispatch) return null;
  const stateByAssignment = new Map(
    dispatch.map((entry) => [`${entry.occurrenceId}:${entry.employeeRecordId}`, entry.state] as const),
  );
  return absences.map((absence, index) => {
    const window = known[index];
    if (!window) return [];
    return occurrences
      .flatMap((row): AbsenceAffectedAssignment[] => {
        const assignment = row.assignments.find(
          (entry) => entry.employee_record_id === absence.employeeRecordId,
        );
        if (!assignment || !overlaps(row, window)) return [];
        const visit = toAffectedVisit(
          row,
          stateByAssignment.get(`${row.id}:${absence.employeeRecordId}`) ?? 'nicht_gesendet',
        );
        return visit ? [{ assignmentId: assignment.id, visit }] : [];
      })
      .sort((left, right) =>
        `${left.visit.date} ${left.visit.time ?? ''}`.localeCompare(
          `${right.visit.date} ${right.visit.time ?? ''}`,
        ),
      );
  });
}

/** The scheduled visits of one person that overlap the Berlin dates, in the calendar's order. */
export async function loadAbsenceAffectedVisits(input: {
  admin: AdminClient;
  orgId: string;
  employeeRecordId: string;
  from: string;
  to: string;
}): Promise<AbsenceAffectedVisit[] | null> {
  const { admin, orgId, ...absence } = input;
  const affected = await loadAbsencesAffectedVisits({ admin, orgId, absences: [absence] });
  return affected?.[0]?.map((entry) => entry.visit) ?? null;
}
