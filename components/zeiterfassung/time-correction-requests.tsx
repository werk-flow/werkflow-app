'use client';

import { useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { ListPagination } from '@/components/shared/list-pagination';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { SectionError } from '@/components/ui/section-error';
import { Textarea } from '@/components/ui/textarea';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewState, type UseLiveViewOptions } from '@/hooks/use-live-view';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { readInBackground } from '@/lib/data/background-read-client';
import type { RealtimeChangeEvent, RealtimeTable } from '@/components/realtime/realtime-provider';
import { approvalWorkWithoutEnd, type TimeCorrectionRequest } from '@/lib/time-corrections/types';
import { TimeCorrectionRequestCard } from './time-correction-requests-card';
import { TimeCorrectionRequestsSkeleton } from './time-correction-requests-skeleton';
import { useTimeCorrectionRequestActions } from './use-time-correction-requests';

type TimeCorrectionRequestsProps = {
  organizationId: string;
  mode: 'approvals' | 'history';
};

const getCorrectionRequestId = (request: TimeCorrectionRequest) => request.id;

/** The shown requests and how many match before the page boundary. */
type CorrectionList = { requests: TimeCorrectionRequest[]; total: number };

function useCorrectionListRead({ organizationId, mode }: TimeCorrectionRequestsProps, page: number) {
  const needsRecordedTime = useRef(true);
  const pending = useRef<AbortSignal | null>(null);
  useLayoutEffect(() => {
    needsRecordedTime.current = true;
  }, [organizationId, mode]);
  const eventFilter = ({ table }: RealtimeChangeEvent) =>
    pending.current !== null ||
    needsRecordedTime.current ||
    (table !== 'time_entries' && table !== 'time_segments');
  const read: UseLiveViewOptions<CorrectionList>['read'] = async ({ signal }) => {
    if (mode === 'history') {
      const result = await readInBackground('time-correction-history', { organizationId, page }, signal);
      return result.success ? { ok: true, data: result.page } : { ok: false };
    }
    const input = { organizationId, scope: mode };
    pending.current = signal;
    const result = await readInBackground('time-correction-requests', input, signal).finally(() => {
      if (pending.current === signal) pending.current = null;
    });
    if (!result.success) return { ok: false };
    return {
      ok: true,
      data: { requests: result.requests, total: result.requests.length },
      onCommit: () => {
        needsRecordedTime.current = result.requests.some(approvalWorkWithoutEnd);
      },
    };
  };
  return { read, eventFilter };
}

// Relinking a record changes which requests appear in the person's own history.
// It does not change which requests an approver may review.
const CORRECTION_LIVE_TABLES = {
  approvals: ['time_correction_requests', 'time_entries', 'time_segments'],
  history: ['time_correction_requests', 'employment_target_signals'],
} as const satisfies Record<TimeCorrectionRequestsProps['mode'], readonly RealtimeTable[]>;

// The approval queue shows only the submitted requests the caller may decide.
function visibleCorrectionRequests(
  mode: TimeCorrectionRequestsProps['mode'],
  data: CorrectionList | undefined,
): TimeCorrectionRequest[] {
  const all = data?.requests ?? [];
  return mode === 'approvals'
    ? all.filter((request) => request.canReview && request.status === 'submitted')
    : all;
}

function TimeCorrectionRequestsLoadError({
  view,
}: {
  view: Pick<LiveViewState<CorrectionList>, 'replace' | 'isRefreshing'>;
}) {
  return <SectionError title="Die Zeitkorrekturen konnten nicht geladen werden" onRetry={view.replace} />;
}

function TimeCorrectionRequestsHeading({ mode }: { mode: TimeCorrectionRequestsProps['mode'] }) {
  return (
    <div>
      <h2 id={`time-corrections-${mode}`} className="font-semibold">
        {mode === 'approvals' ? 'Zeitkorrekturen prüfen' : 'Zeitkorrekturen'}
      </h2>
      <p className="text-sm text-muted-foreground">
        Vorschläge ändern die wirksame Zeit erst nach der Freigabe.
      </p>
    </div>
  );
}

/** The batch comment and decision for the selected requests of the approval queue. */
function TimeCorrectionBatchBar({
  comments,
  setComments,
  reviewBatch,
  disabled,
}: {
  comments: Record<string, string>;
  setComments: Dispatch<SetStateAction<Record<string, string>>>;
  reviewBatch: (decision: 'approve' | 'reject') => Promise<void>;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-panel p-3 sm:flex-row sm:items-end">
      <Field label="Kommentar für Auswahl" htmlFor="batch-correction-comment" className="min-w-0 flex-1">
        <Textarea
          value={comments.batch ?? ''}
          onChange={(event) => setComments((current) => ({ ...current, batch: event.target.value }))}
          placeholder="Nur bei Ablehnung erforderlich"
        />
      </Field>
      <Button size="sm" onClick={() => void reviewBatch('approve')} disabled={disabled}>
        Auswahl freigeben
      </Button>
      <Button size="sm" variant="destructive" onClick={() => void reviewBatch('reject')} disabled={disabled}>
        Auswahl ablehnen
      </Button>
    </div>
  );
}

const NO_CORRECTIONS = (
  <EmptyState
    size="compact"
    title="Noch keine Zeitkorrekturen vorhanden."
    reason="Du hast noch keine Korrektur beantragt."
    nextStep="Stimmt eine Zeit nicht, korrigiere sie oben am Eintrag."
  />
);

/**
 * In the approval list a decided request leaves at once. The overlay expires
 * when the authoritative read no longer lists the request and rolls back
 * when the server refuses. The history list keeps the card and its spinner.
 */
function useCorrectionOverlay(mode: TimeCorrectionRequestsProps['mode'], data: CorrectionList | undefined) {
  const visibleRequests = useMemo(() => visibleCorrectionRequests(mode, data), [mode, data]);
  return useOptimisticList({
    items: visibleRequests,
    getId: getCorrectionRequestId,
    placement: { strategy: 'no-inserts' },
  });
}

export function TimeCorrectionRequests({ organizationId, mode }: TimeCorrectionRequestsProps) {
  const [comments, setComments] = useState<Record<string, string>>({});
  // Row-scoped pending for the actions that keep their card (history view,
  // withdraw, resubmit); the other cards keep their buttons.
  const busy = useBusyIds();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // The history pages on the server, newest first; the approval queue reads
  // only submitted requests and stays one list.
  const [page, setPage] = useState(1);
  const reader = useCorrectionListRead({ organizationId, mode }, page);
  const view = useLiveView<CorrectionList>({
    tables: CORRECTION_LIVE_TABLES[mode],
    read: reader.read,
    eventFilter: reader.eventFilter,
    resetKey: `${organizationId}:${mode}:${page}`,
  });
  const list = useCorrectionOverlay(mode, view.data);
  const requests = list.items.map((row) => row.item);
  const leavesOnDecision = mode === 'approvals';
  const selectedRequests = requests.filter((request) => selected.has(request.id));

  const { review, withdraw, resubmit, reviewBatch } = useTimeCorrectionRequestActions({
    view,
    list,
    busy,
    comments,
    selectedRequests,
    setSelected,
    leavesOnDecision,
  });

  const loadError = <TimeCorrectionRequestsLoadError view={view} />;

  if (view.isLoading) return <TimeCorrectionRequestsSkeleton />;
  // A failed first read is a failure, never an empty list.
  if (!view.data) return loadError;
  const heading = <TimeCorrectionRequestsHeading mode={mode} />;

  if (requests.length === 0 && view.data.total === 0 && !view.isStale) {
    // The history keeps its section, so the note reads as the state of the corrections.
    return mode === 'approvals' ? null : (
      <section className="space-y-3" aria-labelledby={`time-corrections-${mode}`}>
        {heading}
        {NO_CORRECTIONS}
      </section>
    );
  }

  return (
    <section className="space-y-3" aria-labelledby={`time-corrections-${mode}`}>
      {heading}

      {/* A failed refresh keeps the last list; decisions wait for a fresh read. */}
      {view.isStale ? loadError : null}

      {mode === 'approvals' && selectedRequests.length > 0 ? (
        <TimeCorrectionBatchBar
          comments={comments}
          setComments={setComments}
          reviewBatch={reviewBatch}
          disabled={busy.anyBusy || view.isStale}
        />
      ) : null}

      <div className="space-y-3">
        {requests.map((request) => (
          <TimeCorrectionRequestCard
            key={request.id}
            request={request}
            mode={mode}
            requestBusy={busy.isBusy(request.id)}
            stale={view.isStale}
            selected={selected}
            setSelected={setSelected}
            comments={comments}
            setComments={setComments}
            withdraw={withdraw}
            resubmit={resubmit}
            review={review}
          />
        ))}
      </div>
      {mode === 'history' ? (
        <ListPagination
          label="Zeitkorrekturen"
          page={page}
          total={view.data.total}
          busy={view.isRefreshing}
          onPageChange={setPage}
        />
      ) : null}
    </section>
  );
}
