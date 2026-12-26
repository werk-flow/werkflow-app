import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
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

export type LineageOccurrence = VisitWithCrew & Pick<OccurrenceRow, 'is_exception'>;

/** The series a horizon extension continues, and its latest regular occurrence, whose assignments it copies. */
export async function loadSeriesExtensionSource(
  admin: AdminClient,
  orgId: string,
  seriesId: string,
): Promise<
  | { success: true; series: SeriesRow; generatedThroughLocal: string; sourceOccurrence: VisitWithCrew }
  | ActionFailure<'series_not_found' | 'series_not_materialized' | 'load_failed'>
> {
  const { data: series, error: seriesError } = await admin
    .from('planning_series')
    .select('*')
    .eq('organization_id', orgId)
    .eq('id', seriesId)
    .single();
  if (seriesError || !series) {
    return { success: false, error: 'series_not_found' };
  }
  if (!series.generated_through_local) {
    return { success: false, error: 'series_not_materialized' };
  }

  const { data: sourceOccurrence, error: sourceError } = await admin
    .from('planning_occurrences')
    .select(`id, version, original_start_local, start_at, start_date, ${CREW}`)
    .eq('organization_id', orgId)
    .eq('series_id', series.id)
    .eq('is_exception', false)
    .neq('status', 'cancelled')
    .order('original_start_local', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (sourceError) {
    logError('Failed to load series source and assignments', sourceError);
    return { success: false, error: 'load_failed' };
  }
  if (!sourceOccurrence) {
    return { success: false, error: 'series_not_materialized' };
  }
  return {
    success: true,
    series,
    generatedThroughLocal: series.generated_through_local,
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
): Promise<({ success: true } & RescheduleVisit) | ActionFailure<'series_not_found' | 'invalid_occurrence'>> {
  const { data: selected, error: selectedError } = await admin
    .from('planning_occurrences')
    .select(
      'id, series_id, series_lineage_id, original_start_local, job_id, time_kind, start_at, end_at, start_date, end_date_exclusive, version',
    )
    .eq('organization_id', orgId)
    .eq('id', occurrenceId)
    .single();
  if (
    selectedError ||
    !selected?.series_id ||
    !selected.series_lineage_id ||
    !selected.original_start_local
  ) {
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
  const [{ data: series, error: seriesError }, { data: lineageOccurrences, error: lineageError }] =
    await Promise.all([
      admin.from('planning_series').select('*').eq('organization_id', orgId).eq('id', seriesId).single(),
      readCompleteRows(
        (from, to) =>
          admin
            .from('planning_occurrences')
            .select(`id, version, original_start_local, start_at, start_date, is_exception, ${CREW}`)
            .eq('organization_id', orgId)
            .eq('series_lineage_id', seriesLineageId)
            .not('original_start_local', 'is', null)
            .order('original_start_local', { ascending: true })
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ]);
  if (seriesError || !series) {
    return { success: false as const, error: 'series_not_found' };
  }
  if (lineageError) {
    logError('Failed to load the series lineage', lineageError);
    return { success: false as const, error: 'load_failed' };
  }
  return { success: true as const, series, lineageOccurrences: lineageOccurrences ?? [] };
}
