'use client';

import { Trash2 } from 'lucide-react';

import { FormPair } from '@/components/shared/form-pair';
import { Button } from '@/components/ui/button';
import { EntryFact, EntryFacts } from '@/components/zeiterfassung/entry-facts';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { formatDateTime, getEntryLabel, getEntryStatus, MANUAL_ENTRY_NOTE } from './entry-details-labels';
import { EntryDetailsTimeField } from './entry-details-time-field';
import { buildDraftEntry, type EditableBreak } from './entry-details-timeline';
import type { EntryDetailsDraft } from './use-entry-details-draft';

type EntryDetailsBreakProps = {
  workBreak: EditableBreak;
  minutes: number;
  index: number;
  isClockedOut: boolean;
  isAutomaticBreakMode: boolean;
  entryUserId: string | undefined;
  entryOrganizationId: string | null;
};

/** The stored or drafted entries of one break, and what stands for the end of a break without one. */
function breakEntries({
  workBreak,
  isClockedOut,
  entryUserId,
  entryOrganizationId,
}: Pick<EntryDetailsBreakProps, 'workBreak' | 'isClockedOut' | 'entryUserId' | 'entryOrganizationId'>): {
  start: TimeEntry;
  end: TimeEntry | null;
  openEnd: string;
} {
  const draftEntry = (key: string, type: 'break_start' | 'break_end', at: Date) =>
    buildDraftEntry(key, type, at, entryUserId, entryOrganizationId);
  return {
    start: workBreak.breakStartEntry ?? draftEntry(workBreak.key, 'break_start', workBreak.breakStart),
    end:
      workBreak.breakEnd &&
      (workBreak.breakEndEntry ?? draftEntry(`${workBreak.key}-end`, 'break_end', workBreak.breakEnd)),
    openEnd: isClockedOut ? 'Bis Arbeitsende' : 'Noch in Pause',
  };
}

/** A break as facts: its length, then when it started and ended. */
export function EntryDetailsBreakRows(props: EntryDetailsBreakProps) {
  const { workBreak, index, isAutomaticBreakMode } = props;
  const { start, end, openEnd } = breakEntries(props);
  return (
    <>
      <div className="flex items-center justify-between gap-3 py-3 text-action font-semibold">
        <dt>Pause</dt>
        <dd>{formatDuration(props.minutes)}</dd>
      </div>
      <EntryFact
        label={getEntryLabel(start, index)}
        status={getEntryStatus(workBreak.breakStartEntry)}
        notes={[
          start.isManual && MANUAL_ENTRY_NOTE,
          isAutomaticBreakMode && 'Automatisch aus der aktiven Pausenregel abgeleitet',
        ]}
      >
        {formatDateTime(new Date(start.timestamp))}
      </EntryFact>
      <EntryFact
        label={getEntryLabel(end ?? { ...start, entryType: 'break_end' }, index)}
        status={end ? getEntryStatus(workBreak.breakEndEntry) : undefined}
        notes={[
          end?.isManual === true && MANUAL_ENTRY_NOTE,
          isAutomaticBreakMode &&
            'Passt sich beim Bearbeiten von Arbeitsbeginn oder Arbeitsende automatisch an',
        ]}
      >
        {end ? formatDateTime(new Date(end.timestamp)) : openEnd}
      </EntryFact>
    </>
  );
}

/** The same break while the block is edited: its two times as fields, and the way to take it out. */
export function EntryDetailsBreakFields({
  canRemove,
  onRemoveBreak,
  onBreakChange,
  ...props
}: EntryDetailsBreakProps & {
  canRemove: boolean;
  onRemoveBreak: EntryDetailsDraft['handleRemoveBreak'];
  onBreakChange: EntryDetailsDraft['handleBreakChange'];
}) {
  const { workBreak, index } = props;
  const { start, end, openEnd } = breakEntries(props);
  const endLabel = getEntryLabel(end ?? { ...start, entryType: 'break_end' }, index);
  return (
    <div className="grid gap-4 border-y py-4">
      <div className="flex min-h-8 items-center gap-3 text-action font-semibold">
        <span>Pause</span>
        <span className="ml-auto">{formatDuration(props.minutes)}</span>
        {canRemove && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onRemoveBreak(workBreak.key)}
            className="text-destructive hover:text-destructive"
          >
            <Trash2 aria-hidden />
            Entfernen
          </Button>
        )}
      </div>
      <FormPair>
        <EntryDetailsTimeField
          entryType="break_start"
          value={workBreak.breakStart}
          recordedAt={start.timestamp}
          onChange={(value) => onBreakChange(workBreak.key, 'breakStart', value)}
          label={getEntryLabel(start, index)}
          status={getEntryStatus(workBreak.breakStartEntry)}
        />
        {end && workBreak.breakEnd ? (
          <EntryDetailsTimeField
            entryType="break_end"
            value={workBreak.breakEnd}
            recordedAt={end.timestamp}
            onChange={(value) => onBreakChange(workBreak.key, 'breakEnd', value)}
            label={endLabel}
            status={getEntryStatus(workBreak.breakEndEntry)}
          />
        ) : (
          <EntryFacts>
            <EntryFact label={endLabel}>{openEnd}</EntryFact>
          </EntryFacts>
        )}
      </FormPair>
    </div>
  );
}
