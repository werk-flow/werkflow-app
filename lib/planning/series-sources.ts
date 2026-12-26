import 'server-only';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@werkflow/database-types';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import type { SourceAssignmentRow } from './edit-assignments';

type SeriesRow = Tables<'planning_series'>;
type OccurrenceRow = Tables<'planning_occurrences'>;
type RescheduleSelection = Pick<
  OccurrenceRow,
  | 'id'
  | 'series_id'
  | 'series_lineage_id'
  | 'original_start_local'
  | 'job_id'
  | 'time_kind'
  | 'start_at'
  | 'end_at'
  | 'start_date'
  | 'end_date_exclusive'
  | 'version'
>;
type VisitWithCrew = Pick<
  OccurrenceRow,
  'id' | 'version' | 'original_start_local' | 'start_at' | 'start_date'
> & { assignments: SourceAssignmentRow[] };
const CREW =
  'assignments:planning_occurrence_assignments!planning_occurrence_assignments_occurrence_id_fkey(employee_record_id, team_source_id)';

export type LineageOccurrence = VisitWithCrew & Pick<OccurrenceRow, 'is_exception' | 'status'>;
export type SeriesExtensionSource = {
  series: SeriesRow;
  generatedThroughLocal: string;
  sourceOccurrence: VisitWithCrew;
  remainingCount: number | null;
};

async function loadPlanningSeries(
  admin: AdminClient,
  orgId: string,
  seriesId: string,
): Promise<ActionResult<{ series: SeriesRow }, 'load_failed' | 'series_not_found'>> {
  const { data: series, error } = await admin
    .from('planning_series')
    .select('*')
    .eq('organization_id', orgId)
    .eq('id', seriesId)
    .maybeSingle();
  if (error) {
    logError('Failed to load planning series', error);
    return { success: false, error: 'load_failed' };
  }
  if (!series) return { success: false, error: 'series_not_found' };
  return { success: true, series };
}

/** The series a horizon extension continues, and its latest regular occurrence, whose assignments it copies. */
export async function loadSeriesExtensionSource(
  admin: AdminClient,
  orgId: string,
  seriesId: string,
): Promise<
  | ({ success: true } & SeriesExtensionSource)
  | ActionFailure<'series_not_found' | 'series_not_materialized' | 'load_failed'>
> {
  const result = await loadPlanningSeries(admin, orgId, seriesId);
  if (!result.success) return result;
  const { series } = result;
  if (!series.generated_through_local) {
    return { success: false, error: 'series_not_materialized' };
  }

  // Saved visits can now fall outside the recurrence pattern. Count their original
  // keys, including exceptions that stayed on another segment after a split.
  const [{ data: sourceOccurrence, error: sourceError }, generated] = await Promise.all([
    admin
      .from('planning_occurrences')
      .select(`id, version, original_start_local, start_at, start_date, ${CREW}`)
      .eq('organization_id', orgId)
      .eq('series_id', series.id)
      .eq('is_exception', false)
      .neq('status', 'cancelled')
      .order('original_start_local', { ascending: false })
      .limit(1)
      .maybeSingle(),
    series.occurrence_count === null
      ? null
      : admin
          .from('planning_occurrences')
          .select('id', { count: 'exact' })
          .eq('organization_id', orgId)
          .eq('series_lineage_id', series.lineage_id)
          .gte('original_start_local', series.segment_start_local)
          .lte('original_start_local', series.generated_through_local)
          .limit(1),
  ]);
  if (sourceError) {
    logError('Failed to load series source and assignments', sourceError);
    return { success: false, error: 'load_failed' };
  }
  let remainingCount = null;
  if (series.occurrence_count !== null) {
    if (!generated || generated.error || generated.count === null) {
      logError('Failed to count generated series visits', generated?.error);
      return { success: false, error: 'load_failed' };
    }
    remainingCount = Math.max(0, series.occurrence_count - generated.count);
  }
  if (!sourceOccurrence) {
    return { success: false, error: 'series_not_materialized' };
  }
  return {
    success: true,
    series,
    generatedThroughLocal: series.generated_through_local,
    remainingCount,
    sourceOccurrence,
  };
}

type RescheduleVisit = {
  selected: RescheduleSelection;
  selectedOriginalStartLocal: string;
  seriesId: string;
  seriesLineageId: string;
};

/** The selected occurrence of a series, with the version its reschedule expects. */
export async function loadRescheduleVisit(
  admin: AdminClient,
  orgId: string,
  occurrenceId: string,
): Promise<
  | ({ success: true } & RescheduleVisit)
  | ActionFailure<'series_not_found' | 'invalid_occurrence' | 'load_failed'>
> {
  const { data: selected, error: selectedError } = await admin
    .from('planning_occurrences')
    .select(
      'id, series_id, series_lineage_id, original_start_local, job_id, time_kind, start_at, end_at, start_date, end_date_exclusive, version',
    )
    .eq('organization_id', orgId)
    .eq('id', occurrenceId)
    .maybeSingle();
  if (selectedError) {
    logError('Failed to load selected series visit', selectedError);
    return { success: false, error: 'load_failed' };
  }
  if (!selected?.series_id || !selected.series_lineage_id || !selected.original_start_local) {
    return { success: false as const, error: 'series_not_found' };
  }
  if (!selected.start_at && !selected.start_date) {
    return { success: false as const, error: 'invalid_occurrence' };
  }
  return {
    success: true as const,
    selected,
    selectedOriginalStartLocal: selected.original_start_local,
    seriesId: selected.series_id,
    seriesLineageId: selected.series_lineage_id,
  };
}

/** The series and the series lineage a reschedule starts from. */
export async function loadRescheduleSeries(
  admin: AdminClient,
  orgId: string,
  { seriesId, seriesLineageId }: Pick<RescheduleVisit, 'seriesId' | 'seriesLineageId'>,
): Promise<
  | { success: true; series: SeriesRow; lineageOccurrences: LineageOccurrence[] }
  | ActionFailure<'series_not_found' | 'load_failed'>
> {
  const [result, { data: lineageOccurrences, error: lineageError }] = await Promise.all([
    loadPlanningSeries(admin, orgId, seriesId),
    readCompleteRows(
      (from, to) =>
        admin
          .from('planning_occurrences')
          .select(`id, version, original_start_local, start_at, start_date, is_exception, status, ${CREW}`)
          .eq('organization_id', orgId)
          .eq('series_lineage_id', seriesLineageId)
          .not('original_start_local', 'is', null)
          .order('original_start_local', { ascending: true })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  if (!result.success) return result;
  if (lineageError) {
    logError('Failed to load the series lineage', lineageError);
    return { success: false as const, error: 'load_failed' };
  }
  return { ...result, lineageOccurrences: lineageOccurrences ?? [] };
}
