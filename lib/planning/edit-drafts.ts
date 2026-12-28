import type { ActionFailure } from '@/lib/action-result';
import { daysBetween } from '@/lib/calendar/job-changes';
import {
  addLocalDays,
  addLocalMonthsClamped,
  BERLIN_TIME_ZONE,
  formatBerlinLocalDateTime,
  getLocalWeekday,
  resolveBerlinWallTime,
} from '@werkflow/domain/berlin';
import type { Tables } from '@werkflow/database-types';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { expectedPeople, visitAssignments } from './edit-assignments';
import type { LineageOccurrence, SeriesExtensionSource } from './series-sources';
import { materializeDates, materializeSeries } from './recurrence';
import { MAX_SERIES_SPAN_DAYS, type ParsedPlanningCalendarInput } from './schemas';
import {
  RECURRENCE_FREQUENCIES,
  type MaterializedOccurrence,
  type PlanningAssignmentDraft,
  type PlanningSeriesDraft,
} from './types';

type SeriesRow = Tables<'planning_series'>;
type OccurrenceRow = Tables<'planning_occurrences'>;
type EditedOccurrence = Pick<
  OccurrenceRow,
  'time_kind' | 'start_at' | 'end_at' | 'start_date' | 'end_date_exclusive' | 'original_start_local'
>;
type RescheduleSelectedOccurrence = Pick<
  OccurrenceRow,
  'time_kind' | 'start_at' | 'end_at' | 'start_date' | 'end_date_exclusive'
>;

/** The series row as the draft its occurrences materialize from. */
function seriesDraftFromRow(series: SeriesRow, occurrenceCount: number | null): PlanningSeriesDraft {
  return {
    entryKind: series.entry_kind,
    internalType: series.internal_type,
    jobId: series.job_id,
    title: series.title,
    description: series.description,
    location: series.location,
    timeKind: series.time_kind,
    startsAtLocal: series.starts_at_local,
    durationMinutes: series.duration_minutes,
    durationDays: series.duration_days,
    timezone: BERLIN_TIME_ZONE,
    frequency: constrainedValue(RECURRENCE_FREQUENCIES, series.recurrence_frequency, 'recurrence_frequency'),
    interval: series.recurrence_interval,
    weekdays: series.weekdays,
    monthDay: series.month_day,
    occurrenceCount,
    untilLocalDate: series.until_local_date,
  };
}

function currentVisitStartLocal(visit: Pick<OccurrenceRow, 'start_at' | 'start_date'>): string {
  return visit.start_at ? formatBerlinLocalDateTime(visit.start_at) : `${visit.start_date}T00:00`;
}

function monthIndex(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
}

/** The horizon and segment boundaries are identities. Generate six months in planned dates,
 * then undo the move for each new key. A series has at most one slot per local day. */
export function seriesExtensionOccurrences({
  series,
  generatedThroughLocal,
  sourceOccurrence: source,
  remainingCount,
}: SeriesExtensionSource): MaterializedOccurrence[] {
  const identity = source.original_start_local;
  if (!identity) throw new Error('Missing series visit identity');
  const originalDate = identity.slice(0, 10);
  const plannedDate = currentVisitStartLocal(source).slice(0, 10);
  const dayShift = daysBetween(originalDate, plannedDate);
  const lastDate = addLocalDays(generatedThroughLocal.slice(0, 10), dayShift);
  const horizon = addLocalMonthsClamped(lastDate, 6);
  const additions = [];
  const draft = seriesDraftFromRow(series, remainingCount);
  // Earlier segments may have a different rhythm. Continue from the latest regular visit.
  draft.startsAtLocal = plannedDate + draft.startsAtLocal.slice(10);
  for (const slot of materializeSeries(draft, horizon, lastDate, getLocalWeekday(originalDate))) {
    const date = slot.originalStartLocal.slice(0, 10);
    const originalStartLocal = addLocalDays(date, -dayShift) + identity.slice(10, 16);
    if (originalStartLocal < series.segment_start_local.slice(0, 16)) continue;
    if (series.segment_end_before_local && originalStartLocal >= series.segment_end_before_local.slice(0, 16))
      break;
    additions.push({ ...slot, originalStartLocal });
  }
  return additions;
}

/** The occurrence an edit moves or resizes, or the failure code of an unusable edit. */
export function materializeOccurrenceEdit(
  occurrence: EditedOccurrence,
  input: ParsedPlanningCalendarInput,
):
  | { success: true; materialized: MaterializedOccurrence }
  | ActionFailure<'invalid_occurrence' | 'invalid_input'> {
  if (occurrence.time_kind === 'timed') {
    if (!occurrence.start_at || !occurrence.end_at) {
      return { success: false as const, error: 'invalid_occurrence' };
    }
    const currentLocal = formatBerlinLocalDateTime(occurrence.start_at);
    const date = input.plannedDate ?? currentLocal.slice(0, 10);
    const time = input.plannedTime ?? currentLocal.slice(11, 16);
    const resolved = resolveBerlinWallTime(`${date}T${time}`);
    if (!resolved) return { success: false as const, error: 'invalid_input' };
    const durationMinutes =
      input.estimatedDurationMinutes ??
      Math.round((new Date(occurrence.end_at).getTime() - new Date(occurrence.start_at).getTime()) / 60_000);
    return {
      success: true,
      materialized: {
        originalStartLocal: occurrence.original_start_local ?? `${date}T${time}`,
        timeKind: 'timed',
        startAt: resolved.instant.toISOString(),
        endAt: new Date(resolved.instant.getTime() + durationMinutes * 60_000).toISOString(),
        startDate: null,
        endDateExclusive: null,
        dstResolution: resolved.resolution,
      },
    };
  }
  if (!occurrence.start_date || !occurrence.end_date_exclusive) {
    return { success: false as const, error: 'invalid_occurrence' };
  }
  const durationDays =
    input.durationDays ??
    Math.round(
      (new Date(`${occurrence.end_date_exclusive}T00:00:00Z`).getTime() -
        new Date(`${occurrence.start_date}T00:00:00Z`).getTime()) /
        86_400_000,
    );
  const startDate = input.plannedDate ?? occurrence.start_date;
  return {
    success: true,
    materialized: {
      originalStartLocal: occurrence.original_start_local ?? `${startDate}T00:00`,
      timeKind: 'all_day',
      startAt: null,
      endAt: null,
      startDate,
      endDateExclusive: new Date(new Date(`${startDate}T00:00:00Z`).getTime() + durationDays * 86_400_000)
        .toISOString()
        .slice(0, 10),
      dstResolution: 'exact',
    },
  };
}

function buildRescheduledSeriesDraft(input: {
  series: SeriesRow;
  selected: RescheduleSelectedOccurrence;
  request: ParsedPlanningCalendarInput;
  startsAtLocal: string;
  dayShift: number;
  remainingOccurrenceCount: number | null;
}): PlanningSeriesDraft {
  const { series, selected, startsAtLocal, remainingOccurrenceCount } = input;
  const existingDurationMinutes =
    selected.start_at && selected.end_at
      ? Math.round((new Date(selected.end_at).getTime() - new Date(selected.start_at).getTime()) / 60_000)
      : null;
  const existingDurationDays =
    selected.start_date && selected.end_date_exclusive
      ? daysBetween(selected.start_date, selected.end_date_exclusive)
      : null;
  return {
    ...seriesDraftFromRow(series, remainingOccurrenceCount),
    startsAtLocal,
    weekdays: series.weekdays?.map((day) => (day + (input.dayShift % 7) + 7) % 7) ?? null,
    monthDay:
      series.month_day && input.dayShift && input.request.plannedDate
        ? Number(input.request.plannedDate.slice(8, 10))
        : series.month_day,
    durationMinutes:
      series.time_kind === 'timed'
        ? (input.request.estimatedDurationMinutes ?? existingDurationMinutes ?? series.duration_minutes)
        : null,
    durationDays:
      series.time_kind === 'all_day'
        ? (input.request.durationDays ?? existingDurationDays ?? series.duration_days)
        : null,
  };
}

type PlannedSeriesReschedule = {
  success: true;
  targets: LineageOccurrence[];
  draft: PlanningSeriesDraft;
  generated: MaterializedOccurrence[];
};
type SeriesReschedulePlan =
  | PlannedSeriesReschedule
  | ActionFailure<'no_mutable_occurrences' | 'invalid_recurrence' | 'started_occurrence'>;

/**
 * The reschedule of a series from the selected occurrence: the lineage occurrences still in the
 * future (all of them, or those from the selection on), shifted by the selection's move.
 */
export function planSeriesReschedule(input: {
  series: SeriesRow;
  selected: RescheduleSelectedOccurrence;
  selectedOriginalStartLocal: string;
  lineageOccurrences: LineageOccurrence[];
  scope: 'future' | 'series';
  request: ParsedPlanningCalendarInput;
  now: number;
  today: string;
}): SeriesReschedulePlan {
  const { series, selected, lineageOccurrences, request } = input;
  const started = (visit: RescheduleSelectedOccurrence | LineageOccurrence) =>
    visit.start_at
      ? new Date(visit.start_at).getTime() <= input.now
      : !visit.start_date || visit.start_date <= input.today;
  if (started(selected)) return { success: false, error: 'started_occurrence' };
  const mutable = (visit: LineageOccurrence) =>
    visit.status === 'scheduled' && !visit.is_exception && !started(visit);
  // A future segment starts at the selected identity even when that visit is an exception.
  const first = lineageOccurrences.findIndex(
    (visit) =>
      visit.original_start_local &&
      (input.scope === 'series'
        ? mutable(visit)
        : visit.original_start_local >= input.selectedOriginalStartLocal),
  );
  const selectedCurrentLocal = currentVisitStartLocal(selected);
  const selectedDate = selectedCurrentLocal.slice(0, 10);
  const requestedDate = request.plannedDate ?? selectedDate;
  const requestedTime =
    selected.time_kind === 'timed' ? (request.plannedTime ?? selectedCurrentLocal.slice(11, 16)) : '00:00';
  const dayShift = daysBetween(selectedDate, requestedDate);
  const positions = first < 0 ? [] : lineageOccurrences.slice(first);
  const targets = positions.filter(mutable);
  // Earlier segments may follow a different pattern. Move the visits where they are.
  const dates = targets.map((visit) => {
    const date = currentVisitStartLocal(visit).slice(0, 10);
    if (!dayShift) return date;
    return series.recurrence_frequency === 'monthly'
      ? addLocalMonthsClamped(requestedDate, monthIndex(date) - monthIndex(selectedDate))
      : addLocalDays(date, dayShift);
  });
  const start = dates[0];
  if (!start) return { success: false, error: 'no_mutable_occurrences' };
  if (
    new Set(dates).size !== dates.length ||
    (series.until_local_date && daysBetween(start, series.until_local_date) > MAX_SERIES_SPAN_DAYS)
  )
    return { success: false, error: 'invalid_recurrence' };
  // A whole-series move can include earlier segments. Only the ungenerated
  // remainder comes from the selected segment's count.
  const generatedSinceSegmentStart = lineageOccurrences.filter(
    (visit) => visit.original_start_local && visit.original_start_local >= series.segment_start_local,
  ).length;
  const draft = buildRescheduledSeriesDraft({
    series,
    selected,
    request,
    startsAtLocal: `${start}T${requestedTime}`,
    dayShift,
    remainingOccurrenceCount: series.occurrence_count
      ? positions.length + Math.max(0, series.occurrence_count - generatedSinceSegmentStart)
      : null,
  });
  if (draft.untilLocalDate && draft.untilLocalDate < start) draft.untilLocalDate = start;
  return { success: true, targets, draft, generated: materializeDates(draft, dates) };
}

/** Assess the moved dates, but write each crew under the visit's original identity. */
export function seriesReschedulePayload(
  plan: PlannedSeriesReschedule,
  selectedId: string,
  replacement: PlanningAssignmentDraft[] | undefined,
): {
  occurrences: Array<
    MaterializedOccurrence & {
      identityOriginalStartLocal: string;
      expectedVersion?: number;
      expectedEmployeeRecordIds?: string[];
    }
  >;
  assignments: Array<PlanningAssignmentDraft & { occurrenceOriginalStartLocal: string }>;
  assignmentsByOriginalStartLocal: Map<string, PlanningAssignmentDraft[]>;
} {
  const assignmentsByOriginalStartLocal = new Map<string, PlanningAssignmentDraft[]>();
  const assignments = [];
  const occurrences = [];
  for (const [index, occurrence] of plan.generated.entries()) {
    const target = plan.targets[index];
    if (!target?.original_start_local) throw new Error('Missing series visit identity');
    const crew = replacement ?? visitAssignments(target.assignments);
    assignmentsByOriginalStartLocal.set(occurrence.originalStartLocal, crew);
    occurrences.push({
      ...occurrence,
      identityOriginalStartLocal: target.original_start_local,
      // The selected visit already has its own version and people in the request.
      ...(target.id === selectedId
        ? {}
        : { expectedVersion: target.version, ...expectedPeople(target.assignments) }),
    });
    for (const person of crew)
      assignments.push({ ...person, occurrenceOriginalStartLocal: target.original_start_local });
  }
  return { occurrences, assignments, assignmentsByOriginalStartLocal };
}
