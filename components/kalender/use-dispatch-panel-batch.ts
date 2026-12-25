'use client';

import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';

import { usePendingTask } from '@/hooks/use-server-action';
import { REASON_MIN_8_MESSAGE } from '@/lib/ui/planning-field-validation';
import type { useBanner } from '@/components/ui/banner';
import { batchReschedule, previewBatchReschedule } from '@/lib/dispatch/actions';
import {
  dispatchErrorMessage,
  type BatchPreviewItem,
  type DispatchOverview,
  type DispatchOverviewOccurrence,
} from '@/lib/dispatch/types';
import type { usePlanningWarningConfirmation } from './use-planning-warning-confirmation';

export type DispatchPanelBatchPreview = {
  itemCount: number;
  items: BatchPreviewItem[];
  commitmentMismatchTitles: string[];
  invalidatedAcknowledgementCount: number;
  conflictCount: number;
};

export type DispatchPanelBatch = {
  batchMode: boolean;
  toggleBatchMode: () => void;
  selectedIds: Set<string>;
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>;
  eligibleForBatch: DispatchOverviewOccurrence[];
  dayShiftText: string;
  setDayShiftText: Dispatch<SetStateAction<string>>;
  newTime: string;
  setNewTime: Dispatch<SetStateAction<string>>;
  batchReason: string;
  setBatchReason: Dispatch<SetStateAction<string>>;
  batchPreview: DispatchPanelBatchPreview | null;
  setBatchPreview: Dispatch<SetStateAction<DispatchPanelBatchPreview | null>>;
  isBatchWorking: boolean;
  batchError: string | null;
  batchAttempted: boolean;
  setBatchAttempted: Dispatch<SetStateAction<boolean>>;
  batchFieldErrors: {
    'batch-day-shift': string | undefined;
    'batch-reason': string | undefined;
  };
  runBatchPreview: () => Promise<void>;
  runBatchCommit: () => Promise<void>;
};

type DispatchPanelBatchOptions = {
  overview: DispatchOverview | null;
  today: string;
  requestApproval: ReturnType<typeof usePlanningWarningConfirmation>['requestApproval'];
  afterMutation: () => Promise<void>;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

type BatchInputs = {
  selectedIds: Set<string>;
  dayShiftText: string;
  newTime: string;
};

/** The visits that can still move: a future start, or a future day for one without a time. */
function eligibleBatchEntries(
  overview: DispatchOverview | null,
  today: string,
  batchNow: number,
): DispatchOverviewOccurrence[] {
  return (overview?.occurrences ?? []).filter((entry) => {
    const startMs = entry.startAt ? new Date(entry.startAt).getTime() : null;
    return startMs !== null ? startMs > batchNow : Boolean(entry.startDate && entry.startDate > today);
  });
}

function batchInputErrors(
  dayShiftText: string,
  newTime: string,
  batchReason: string,
): DispatchPanelBatch['batchFieldErrors'] {
  return {
    'batch-day-shift':
      dayShiftText.trim() === '' || !Number.isInteger(Number(dayShiftText))
        ? 'Bitte gib eine ganze Zahl an Tagen an.'
        : Number(dayShiftText) === 0 && newTime === ''
          ? 'Gib eine Verschiebung in Tagen oder eine neue Uhrzeit an.'
          : undefined,
    'batch-reason': batchReason.trim().length < 8 ? REASON_MIN_8_MESSAGE : undefined,
  };
}

function batchMovedMessage(movedCount: number): string {
  return movedCount === 1 ? 'Der Besuch wurde verschoben.' : `${movedCount} Besuche wurden verschoben.`;
}

/** Asks the server what the move would change; a rejected action reports the unexpected error. */
async function previewBatch(
  { selectedIds, newTime }: Pick<BatchInputs, 'selectedIds' | 'newTime'>,
  dayShift: number,
  onPreview: (preview: DispatchPanelBatchPreview) => void,
  onError: (message: string) => void,
): Promise<void> {
  try {
    const result = await previewBatchReschedule({
      occurrenceIds: [...selectedIds],
      dayShift,
      newTime: newTime || null,
    });
    if (!result.success) {
      onError(dispatchErrorMessage(result.error));
      return;
    }
    onPreview({
      itemCount: result.itemCount,
      items: result.items,
      commitmentMismatchTitles: result.commitmentMismatchTitles,
      invalidatedAcknowledgementCount: result.invalidatedAcknowledgementCount,
      conflictCount: result.conflicts.length,
    });
  } catch {
    onError(dispatchErrorMessage('unexpected_error'));
  }
}

/** The batch move; a planning warning asks for an approved reason, then the move runs once more with it. */
async function commitBatchMove(
  { selectedIds, dayShiftText, newTime }: BatchInputs,
  batchReason: string,
  requestApproval: DispatchPanelBatchOptions['requestApproval'],
  onError: (message: string) => void,
): Promise<boolean> {
  const baseInput = {
    occurrenceIds: [...selectedIds],
    dayShift: Number(dayShiftText),
    newTime: newTime || null,
    reason: batchReason.trim(),
    requestId: crypto.randomUUID(),
  };
  let result = await batchReschedule({
    ...baseInput,
    overrideReason: null,
    assessmentFingerprint: null,
  });
  if (
    !result.success &&
    result.error === 'planning_warning' &&
    'conflicts' in result &&
    result.conflicts &&
    'fingerprint' in result &&
    result.fingerprint
  ) {
    const approval = await requestApproval(result.conflicts, result.fingerprint);
    if (!approval) return false;
    result = await batchReschedule({
      ...baseInput,
      overrideReason: approval.reason,
      assessmentFingerprint: approval.fingerprint,
    });
  }
  if (!result.success) {
    onError(dispatchErrorMessage(result.error));
    return false;
  }
  return true;
}

/** Batch rescheduling of the dispatch panel: selection, inputs, server preview and commit. */
export function useDispatchPanelBatch(options: DispatchPanelBatchOptions): DispatchPanelBatch {
  const { overview, today, requestApproval, afterMutation, showBanner } = options;
  // Batch rescheduling. batchNow is snapshotted when batch mode starts so the
  // eligibility memo stays pure during render; the RPC re-validates anyway.
  const [batchMode, setBatchMode] = useState(false);
  const [batchNow, setBatchNow] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dayShiftText, setDayShiftText] = useState('1');
  const [newTime, setNewTime] = useState('');
  const [batchReason, setBatchReason] = useState('');
  const [batchPreview, setBatchPreview] = useState<DispatchPanelBatchPreview | null>(null);
  const { run: runBatchWork, isPending: isBatchWorking } = usePendingTask();
  const [batchError, setBatchError] = useState<string | null>(null);

  const eligibleForBatch = useMemo(
    () => eligibleBatchEntries(overview, today, batchNow),
    [overview, today, batchNow],
  );

  const [batchAttempted, setBatchAttempted] = useState(false);
  const batchFieldErrors = batchInputErrors(dayShiftText, newTime, batchReason);

  // A rejected Server Action reports the unexpected error and frees the panel's buttons.
  const runBatchPreview = useCallback(async () => {
    const dayShift = Number(dayShiftText);
    setBatchError(null);
    await runBatchWork(() =>
      previewBatch({ selectedIds, newTime }, dayShift, setBatchPreview, setBatchError),
    );
  }, [dayShiftText, newTime, selectedIds, runBatchWork]);

  const commitBatch = useCallback(
    (): Promise<boolean> =>
      commitBatchMove({ selectedIds, dayShiftText, newTime }, batchReason, requestApproval, setBatchError),
    [dayShiftText, newTime, selectedIds, batchReason, requestApproval],
  );

  const runBatchCommit = useCallback(async () => {
    setBatchError(null);
    let committed = false;
    await runBatchWork(async () => {
      try {
        committed = await commitBatch();
      } catch {
        setBatchError(dispatchErrorMessage('unexpected_error'));
      }
    });
    if (!committed) return;
    const movedCount = selectedIds.size;
    setBatchPreview(null);
    setBatchMode(false);
    setSelectedIds(new Set());
    setBatchReason('');
    showBanner({ variant: 'success', message: batchMovedMessage(movedCount) });
    await afterMutation();
  }, [commitBatch, selectedIds, afterMutation, showBanner, runBatchWork]);

  const toggleBatchMode = () => {
    setBatchNow(Date.now());
    setBatchMode((value) => !value);
    setSelectedIds(new Set());
    setBatchPreview(null);
  };

  return {
    batchMode,
    toggleBatchMode,
    selectedIds,
    setSelectedIds,
    eligibleForBatch,
    dayShiftText,
    setDayShiftText,
    newTime,
    setNewTime,
    batchReason,
    setBatchReason,
    batchPreview,
    setBatchPreview,
    isBatchWorking,
    batchError,
    batchAttempted,
    setBatchAttempted,
    batchFieldErrors,
    runBatchPreview,
    runBatchCommit,
  };
}
