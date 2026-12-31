'use client';

import type { ComponentProps } from 'react';
import { Clock, Lock, Pencil, Undo2 } from 'lucide-react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { INLINE_FILTER_ICON } from '@/components/shared/list-filter-buttons';
import { Button } from '@/components/ui/button';
import { TableActionsCell } from '@/components/ui/row-actions';
import { InlinePending } from '@/components/ui/inline-pending';
import { isEntryInClosedPeriod, type ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import { recordedTypeOf, type SplitInterval } from '@/lib/time-corrections/entry-source';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { cn, formatBerlin, formatBerlinDateTime } from '@/lib/utils';
import { getEntryTypeLabel } from './entry-history-labels';

// The actions of a row in the Verlauf: „Korrigieren“ on accepted time,
// „Zurückziehen“ on the viewer's own pending manual submission, or why
// neither applies.

// Keep the button's full icon space so adjacent targets stay put.
const PENCIL_STYLE = { ...INLINE_FILTER_ICON, marginInlineEnd: 'calc(var(--spacing) / 4)' };

export type HistoryCorrection = {
  entry: TimeEntry;
  timeOnly: boolean;
  interval: SplitInterval | null;
};

export type EntryHistoryRowActionProps = {
  entry: TimeEntry;
  /** `anyBusy`: one withdrawal at a time, since a submission spans several rows. */
  settling: { isBusy: (id: string) => boolean; anyBusy: boolean };
  hydrated: boolean;
  closedPeriods: readonly ClosedTimePeriod[];
  /** `timeOnly`: the action corrects one boundary, so only its time changes. */
  setCorrectionEntry: (target: HistoryCorrection) => void;
  interval?: SplitInterval | null | undefined;
  /** The viewer's user id: only the author of a pending submission withdraws it. */
  currentUserId: string | null;
  withdraw: (entry: TimeEntry) => void;
  align?: 'start' | 'end';
  /** The correction's label: an activity row offers „Ende korrigieren“ on its end. */
  correctLabel?: string;
  /** The action corrects one boundary on its own: only its time changes, so no kind is chosen. */
  timeOnly?: boolean;
};

/** In place of „Korrigieren“ on an entry of a closed month: the server would refuse the correction. */
function ClosedMonthLabel({ className }: { className?: string | undefined }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-action text-muted-foreground', className)}>
      <Lock className="shrink-0" style={INLINE_FILTER_ICON} aria-hidden="true" /> Monat abgeschlossen
    </span>
  );
}

/** A pending manual entry the viewer submitted and an approver has not decided yet. */
function isOwnPendingSubmission(entry: TimeEntry, currentUserId: string | null): boolean {
  return entry.status === 'pending' && entry.isManual && entry.userId === currentUserId;
}

// A projected ID includes the row's position among all employees' entries.
// Keep the correction and its saving indicator on one boundary through a refresh.
export function historyBoundaryId(entry: TimeEntry) {
  if (!entry.canonicalSegmentId || entry.correctionApplicationId || entry.status !== 'approved')
    return entry.id;
  return `${entry.canonicalSegmentId}:${entry.entryType}:${entry.timestamp}`;
}

export function EntryHistoryRowAction({
  entry,
  settling,
  hydrated,
  closedPeriods,
  setCorrectionEntry,
  currentUserId,
  withdraw,
  align = 'start',
  correctLabel = 'Korrigieren',
  timeOnly = false,
  interval,
}: EntryHistoryRowActionProps) {
  const inClosedMonth = isEntryInClosedPeriod(entry, closedPeriods);
  if (settling.isBusy(historyBoundaryId(entry))) {
    return <InlinePending active className={align === 'end' ? 'ml-auto' : undefined} />;
  }
  if (entry.pendingCorrectionRequestId) {
    return (
      <span className="inline-flex items-center gap-1.5 text-action text-muted-foreground">
        <Clock className="shrink-0" style={INLINE_FILTER_ICON} aria-hidden /> Korrektur in Prüfung
      </span>
    );
  }
  if (inClosedMonth && (entry.status === 'approved' || isOwnPendingSubmission(entry, currentUserId))) {
    return <ClosedMonthLabel className={align === 'end' ? 'justify-end' : undefined} />;
  }
  if (isOwnPendingSubmission(entry, currentUserId)) {
    return (
      <WithdrawSubmissionButton entry={entry} disabled={!hydrated || settling.anyBusy} withdraw={withdraw} />
    );
  }
  if (entry.status !== 'approved') return null;
  const correct = (label: string, boundary: boolean) => (
    <Button
      variant="ghost"
      size="sm"
      className={align === 'end' ? 'whitespace-normal' : undefined}
      style={align === 'end' ? { minHeight: 'min-content' } : undefined}
      disabled={!hydrated}
      onClick={() =>
        setCorrectionEntry({ entry, timeOnly: boundary, interval: boundary ? null : (interval ?? null) })
      }
    >
      <Pencil style={PENCIL_STYLE} aria-hidden /> {label}
    </Button>
  );
  if (timeOnly && recordedTypeOf(entry) === 'break_end' && interval?.start.id === entry.id) {
    return (
      <div className={cn('flex flex-col gap-1', align === 'end' ? 'items-end' : 'items-start')}>
        {correct(correctLabel, true)}
        {correct('Tätigkeit danach korrigieren', false)}
      </div>
    );
  }
  return correct(correctLabel, timeOnly || (!!entry.correctionApplicationId && interval === undefined));
}

/**
 * „Zurückziehen“ removes the whole pending submission of that day, every row
 * of it, so the author confirms first.
 */
function WithdrawSubmissionButton({
  entry,
  disabled,
  withdraw,
}: {
  entry: TimeEntry;
  disabled: boolean;
  withdraw: (entry: TimeEntry) => void;
}) {
  const day = formatBerlin(entry.timestamp, 'weekdayDate');
  return (
    <ConfirmActionDialog
      trigger={
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={`Nachtrag vom ${day} zurückziehen (${getEntryTypeLabel(entry)}, ${formatBerlinDateTime(entry.timestamp)})`}
        >
          <Undo2 aria-hidden /> Zurückziehen
        </Button>
      }
      title="Nachtrag zurückziehen?"
      description={`Alle Einträge deines Nachtrags vom ${day} werden zurückgezogen und nicht mehr geprüft. Du kannst die Zeit danach neu nachtragen.`}
      confirmLabel="Zurückziehen"
      variant="destructive"
      // The running withdrawal replaces this row, the dialog with it: the row shows the spinner, and a
      // failure shows above the list after it reads again.
      closesAtOnce
      onConfirm={() => withdraw(entry)}
    />
  );
}

/** The row action in the history table's last column, right-aligned under its header. */
export function EntryHistoryActionCell(props: Omit<ComponentProps<typeof EntryHistoryRowAction>, 'align'>) {
  return (
    <TableActionsCell className="text-right">
      <EntryHistoryRowAction {...props} align="end" />
    </TableActionsCell>
  );
}
