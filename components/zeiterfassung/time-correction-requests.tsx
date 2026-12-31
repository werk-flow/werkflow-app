'use client';

import { useEmptyQueue } from './use-empty-queue';

import { Check, MessageSquare, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { BulkBar } from '@/components/shared/bulk-bar';
import { ListPagination } from '@/components/shared/list-pagination';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewState, type UseLiveViewOptions } from '@/hooks/use-live-view';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { readInBackground } from '@/lib/data/background-read-client';
import type { RealtimeChangeEvent, RealtimeTable } from '@/components/realtime/realtime-provider';
import { approvalWorkWithoutEnd, type TimeCorrectionRequest } from '@/lib/time-corrections/types';
import { DecisionReasonDialog } from './decision-reason-dialog';
import { TimeCorrectionRequestCard } from './time-correction-requests-card';
import {
  CORRECTION_HEADINGS,
  CorrectionHistoryBody,
  TimeCorrectionRequestsSkeleton,
  type CorrectionMode,
  type ReviewAction,
} from './time-correction-requests-skeleton';
import { useTimeCorrectionRequestActions } from './use-time-correction-requests';

type TimeCorrectionRequestsProps = {
  organizationId: string;
  mode: CorrectionMode;
  onEmptyChange?: (empty: boolean) => void;
  barSlot?: HTMLDivElement | null;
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

type CommentPrompt = {
  action: Exclude<ReviewAction, 'approve'>;
  description: string;
  draftKey: string;
  batch: boolean;
  confirm: (text: string) => void;
};

const commentCopy = {
  clarify: { title: 'Rückfrage stellen', confirmLabel: 'Rückfrage stellen' },
  reject: { title: 'Zeitkorrektur ablehnen', confirmLabel: 'Ablehnen' },
  comment: { title: 'Mit Kommentar freigeben', confirmLabel: 'Freigeben' },
};

function revisionKey(request: TimeCorrectionRequest) {
  return `${request.id}:${request.currentRevision}`;
}

function toggleRequest(selected: Set<string>, key: string) {
  const next = new Set(selected);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/**
 * In the approval list a decided request leaves at once. The overlay expires
 * when the authoritative read no longer lists the request and rolls back
 * when the server refuses. The history list keeps the row and its spinner.
 */
function useCorrectionOverlay(mode: TimeCorrectionRequestsProps['mode'], data: CorrectionList | undefined) {
  const visibleRequests = useMemo(() => visibleCorrectionRequests(mode, data), [mode, data]);
  const list = useOptimisticList({
    items: visibleRequests,
    getId: getCorrectionRequestId,
    placement: { strategy: 'no-inserts' },
  });
  return { list, empty: data !== undefined && visibleRequests.length === 0 };
}

const PHONE_PREVIEW = 3;

function HistoryRows({ children }: { children: ReactElement[] }) {
  const wide = useMediaQuery('(min-width: 48rem)');
  const [expanded, setExpanded] = useState(false);
  if (wide || children.length <= PHONE_PREVIEW) return children;

  // Keep the toggle before the revealed rows so Tab goes to the first new answer or action.
  return [
    ...children.slice(0, PHONE_PREVIEW),
    <li key="disclosure" role="presentation">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? 'Weniger anzeigen' : 'Alle anzeigen'}
      </Button>
    </li>,
    ...(expanded ? children.slice(PHONE_PREVIEW) : []),
  ];
}

function useCorrectionRows(
  view: LiveViewState<CorrectionList>,
  list: ReturnType<typeof useCorrectionOverlay>['list'],
  mode: CorrectionMode,
) {
  const [comments, setComments] = useState<Record<string, string>>({});
  // In history a pending row stays in place. Other rows remain usable.
  const busy = useBusyIds();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const requests = list.items;
  const leavesOnDecision = mode === 'approvals';
  const selectedRequests = requests
    .filter(({ item }) => selected.has(revisionKey(item)))
    .map(({ item }) => item);

  const actions = useTimeCorrectionRequestActions({
    view,
    list,
    busy,
    comments,
    selectedRequests,
    setSelected,
    leavesOnDecision,
  });

  const { decide, bar, dialog } = useReviewControls(view, actions, selectedRequests, busy.anyBusy, () =>
    setSelected(new Set()),
  );

  const rows = requests.map((row) => {
    const request = row.item;
    const id = request.id;
    return (
      <TimeCorrectionRequestCard
        key={id}
        row={row}
        busy={busy.isBusy(id)}
        selection={
          leavesOnDecision
            ? {
                checked: selected.has(revisionKey(request)),
                toggle: () => setSelected((current) => toggleRequest(current, revisionKey(request))),
              }
            : undefined
        }
        answer={comments[id] ?? ''}
        onAnswer={(text) => setComments((current) => ({ ...current, [id]: text }))}
        withdraw={() => void actions.withdraw(request)}
        resubmit={() => void actions.resubmit(request)}
        review={(action) => decide(request, action)}
      />
    );
  });
  return { rows, bar, dialog };
}

export function TimeCorrectionRequests({
  organizationId,
  mode,
  barSlot,
  onEmptyChange,
}: TimeCorrectionRequestsProps) {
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
  const { list, empty } = useCorrectionOverlay(mode, view.data);
  useEmptyQueue(empty && !view.isStale, onEmptyChange);
  const { rows, bar, dialog } = useCorrectionRows(view, list, mode);

  if (view.isLoading) return <TimeCorrectionRequestsSkeleton mode={mode} />;
  const heading = CORRECTION_HEADINGS[mode];
  if (!view.data) {
    const failure: RegionState = {
      kind: 'failed',
      message: 'Die Zeitkorrekturen konnten nicht geladen werden',
      retry: view.replace,
    };
    if (mode === 'approvals') return <Section {...heading} state={failure} />;
    const content = (
      <CorrectionHistoryBody>
        <RegionContent state={failure} />
      </CorrectionHistoryBody>
    );
    return <Section {...heading} state={{ kind: 'ready', content }} />;
  }

  // Hidden while empty: the time entries section covers an empty approval queue.
  if (mode === 'approvals' && !list.items.length && !view.isStale && !dialog) return null;
  const count = mode === 'approvals' ? list.items.length : view.data.total;
  const content = (
    <StaleRegion stale={view.isStale} onRetry={view.replace}>
      {mode === 'history' ? (
        <CorrectionHistoryBody interactive={count > 0}>
          {count === 0 && (
            <EmptyState
              size="compact"
              className="[&>span]:text-inherit"
              title="Noch keine Zeitkorrekturen vorhanden."
              reason="Du hast noch keine Korrektur beantragt."
              nextStep="Stimmt eine Zeit nicht, korrigiere sie am Eintrag."
            />
          )}
          <ul className="divide-y">
            <HistoryRows key={page}>{rows}</HistoryRows>
          </ul>
          {(count > LIST_PAGE_SIZE || page > 1) && (
            <ListPagination
              label="Zeitkorrekturen"
              page={page}
              total={count}
              busy={view.isRefreshing}
              onPageChange={setPage}
            />
          )}
        </CorrectionHistoryBody>
      ) : (
        <ul className="divide-y">{rows}</ul>
      )}
    </StaleRegion>
  );

  return (
    <>
      <Section {...heading} count={count} state={{ kind: 'ready', content }} />
      {!view.isStale && bar && (barSlot ? createPortal(bar, barSlot) : bar)}
      {dialog}
    </>
  );
}

// Keep the exact requests and revisions from the click. A later read must not change the decision's target.
function useReviewControls(
  view: LiveViewState<CorrectionList>,
  { review, reviewBatch }: ReturnType<typeof useTimeCorrectionRequestActions>,
  selection: TimeCorrectionRequest[],
  disabled: boolean,
  clear: () => void,
) {
  const count = selection.length;
  const [prompt, setPrompt] = useState<CommentPrompt>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  function decide(request: TimeCorrectionRequest, action: ReviewAction) {
    if (action === 'approve') return void review(request, action);
    setPrompt({
      action,
      batch: false,
      description: `${request.subjectName} · Version ${request.currentRevision}`,
      draftKey: `${revisionKey(request)}:${action}`,
      confirm: (text) => void review(request, action === 'comment' ? 'approve' : action, text),
    });
  }

  function batch(action: 'reject' | 'comment') {
    setPrompt({
      action,
      batch: true,
      description: `${count} ausgewählt`,
      draftKey: JSON.stringify([action, selection.map(revisionKey)]),
      confirm: (text) => void reviewBatch(action === 'comment' ? 'approve' : action, text),
    });
  }

  const bar = count > 0 && (
    <BulkBar
      label="Ausgewählte Zeitkorrekturen"
      onClear={clear}
      state={{
        kind: 'ready',
        count,
        actions: [
          {
            label: 'Auswahl freigeben',
            icon: Check,
            disabled,
            onClick: () => void reviewBatch('approve'),
          },
          { label: 'Auswahl ablehnen', icon: X, disabled, onClick: () => batch('reject') },
          { label: 'Kommentar', icon: MessageSquare, disabled, onClick: () => batch('comment') },
        ],
      }}
    />
  );
  const dialog = prompt && (
    <DecisionReasonDialog
      {...commentCopy[prompt.action]}
      {...(prompt.batch && prompt.action === 'reject' && { title: 'Auswahl ablehnen' })}
      description={prompt.description}
      fieldId="correction-decision-comment"
      label={prompt.batch ? 'Kommentar für Auswahl' : 'Kommentar'}
      missing="Bitte gib einen Kommentar ein."
      initialReason={drafts[prompt.draftKey] ?? ''}
      maxLength={prompt.batch ? 4000 : 2000}
      read={{ stale: view.isStale, onRetry: view.replace }}
      isBusy={false}
      submitError={null}
      onClose={() => setPrompt(undefined)}
      onConfirm={(text) => {
        setDrafts((current) => ({ ...current, [prompt.draftKey]: text }));
        setPrompt(undefined);
        prompt.confirm(text);
      }}
    />
  );
  return { decide, bar, dialog };
}
