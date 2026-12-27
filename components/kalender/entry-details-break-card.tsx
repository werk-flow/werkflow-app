'use client';

import { StatusPill } from '@/components/ui/badge';
import { Coffee, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { formatDateTime, getEntryLabel, getEntryStatus, type EntryStatus } from './entry-details-labels';
import { EntryDetailsTimeField } from './entry-details-time-field';
import { buildDraftEntry, type EditableBreak } from './entry-details-timeline';
import type { EntryDetailsDraft } from './use-entry-details-draft';

/** The stored or drafted entries of one break and their review status. */
type EntryDetailsBreakEntries = {
  index: number;
  breakStartEntry: TimeEntry;
  breakEndEntry: TimeEntry | null;
  breakStartStatus: EntryStatus;
  breakEndStatus: EntryStatus;
  /** What stands for the end of a break without one. */
  openEnd: string;
};

type EntryDetailsBreakEditFieldsProps = EntryDetailsBreakEntries & {
  workBreak: EditableBreak;
  onBreakChange: EntryDetailsDraft['handleBreakChange'];
};

function EntryDetailsBreakEditFields({
  index,
  breakStartEntry,
  breakEndEntry,
  breakStartStatus,
  breakEndStatus,
  openEnd,
  workBreak,
  onBreakChange,
}: EntryDetailsBreakEditFieldsProps) {
  return (
    <div className="space-y-3">
      <EntryDetailsTimeField
        entryType="break_start"
        value={workBreak.breakStart}
        recordedAt={breakStartEntry.timestamp}
        onChange={(value) => onBreakChange(workBreak.key, 'breakStart', value)}
        label={getEntryLabel(breakStartEntry, index)}
        status={breakStartStatus}
      />

      {workBreak.breakEnd ? (
        <EntryDetailsTimeField
          entryType="break_end"
          value={workBreak.breakEnd}
          recordedAt={breakEndEntry?.timestamp ?? workBreak.breakEnd.toISOString()}
          onChange={(value) => onBreakChange(workBreak.key, 'breakEnd', value)}
          label={breakEndEntry ? getEntryLabel(breakEndEntry, index) : ''}
          status={breakEndStatus}
        />
      ) : (
        <div className="space-y-1">
          <Label>{getEntryLabel({ ...breakStartEntry, entryType: 'break_end' }, index)}</Label>
          <p className="text-sm text-muted-foreground">{openEnd}</p>
        </div>
      )}
    </div>
  );
}

type EntryDetailsBreakReadViewProps = EntryDetailsBreakEntries & {
  isAutomaticBreakMode: boolean;
};

function EntryDetailsBreakReadView({
  index,
  breakStartEntry,
  breakEndEntry,
  breakStartStatus,
  breakEndStatus,
  openEnd,
  isAutomaticBreakMode,
}: EntryDetailsBreakReadViewProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <Label>{getEntryLabel(breakStartEntry, index)}</Label>
          <StatusPill domain="timeEntry" state={breakStartStatus.state} size="sm">
            {breakStartStatus.label}
          </StatusPill>
        </div>
        <p className="text-sm">{formatDateTime(new Date(breakStartEntry.timestamp))}</p>
        {breakStartEntry.isManual && <p className="text-xs text-muted-foreground">Manuell eingetragen</p>}
        {isAutomaticBreakMode && (
          <p className="text-xs text-muted-foreground">Automatisch aus der aktiven Pausenregel abgeleitet</p>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <Label>
            {breakEndEntry
              ? getEntryLabel(breakEndEntry, index)
              : getEntryLabel(
                  {
                    ...breakStartEntry,
                    entryType: 'break_end',
                  },
                  index,
                )}
          </Label>
          {breakEndEntry && (
            <StatusPill domain="timeEntry" state={breakEndStatus.state} size="sm">
              {breakEndStatus.label}
            </StatusPill>
          )}
        </div>
        <p className="text-sm">
          {breakEndEntry ? formatDateTime(new Date(breakEndEntry.timestamp)) : openEnd}
        </p>
        {breakEndEntry?.isManual && <p className="text-xs text-muted-foreground">Manuell eingetragen</p>}
        {isAutomaticBreakMode && (
          <p className="text-xs text-muted-foreground">
            Passt sich beim Bearbeiten von Arbeitsbeginn oder Arbeitsende automatisch an
          </p>
        )}
      </div>
    </div>
  );
}

type EntryDetailsBreakCardProps = {
  workBreak: EditableBreak;
  minutes: number;
  index: number;
  isClockedOut: boolean;
  isEditing: boolean;
  canRemove: boolean;
  isAutomaticBreakMode: boolean;
  entryUserId: string | undefined;
  entryOrganizationId: string | null;
  onRemoveBreak: EntryDetailsDraft['handleRemoveBreak'];
  onBreakChange: EntryDetailsDraft['handleBreakChange'];
};

export function EntryDetailsBreakCard({
  workBreak,
  minutes,
  index,
  isClockedOut,
  isEditing,
  canRemove,
  isAutomaticBreakMode,
  entryUserId,
  entryOrganizationId,
  onRemoveBreak,
  onBreakChange,
}: EntryDetailsBreakCardProps) {
  const breakStartStatus = getEntryStatus(workBreak.breakStartEntry);
  const breakEndStatus = getEntryStatus(workBreak.breakEndEntry);
  const breakStartEntry =
    workBreak.breakStartEntry ??
    buildDraftEntry(workBreak.key, 'break_start', workBreak.breakStart, entryUserId, entryOrganizationId);
  const breakEndEntry = workBreak.breakEnd
    ? (workBreak.breakEndEntry ??
      buildDraftEntry(
        `${workBreak.key}-end`,
        'break_end',
        workBreak.breakEnd,
        entryUserId,
        entryOrganizationId,
      ))
    : null;
  const breakEntries = {
    index,
    breakStartEntry,
    breakEndEntry,
    breakStartStatus,
    breakEndStatus,
    openEnd: isClockedOut ? 'Bis Arbeitsende' : 'Noch in Pause',
  };

  return (
    <div className="space-y-3 rounded-md border border-warning-line bg-warning-soft px-3 py-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Coffee className="h-4 w-4 text-warning-soft-foreground" />
          <span>Pause</span>
        </div>
        <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium text-foreground">
          {formatDuration(minutes)}
        </span>
        {isEditing && canRemove && !isAutomaticBreakMode && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onRemoveBreak(workBreak.key)}
            className="px-2 text-destructive hover:text-destructive"
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" />
            Entfernen
          </Button>
        )}
      </div>

      {isEditing && !isAutomaticBreakMode ? (
        <EntryDetailsBreakEditFields {...breakEntries} workBreak={workBreak} onBreakChange={onBreakChange} />
      ) : (
        <EntryDetailsBreakReadView {...breakEntries} isAutomaticBreakMode={isAutomaticBreakMode} />
      )}
    </div>
  );
}
