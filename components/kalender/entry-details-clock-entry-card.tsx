'use client';

import { StatusPill } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { formatDateTime, getEntryLabel, getEntryStatus } from './entry-details-labels';
import { EntryDetailsTimeField } from './entry-details-time-field';

type EntryDetailsClockEntryCardProps = {
  entry: TimeEntry;
  /** The entry's stored instant; null only for an orphan boundary. */
  originalDate: Date | null;
  editedValue: Date | null;
  onEditedValueChange: (date: Date) => void;
  isEditing: boolean;
};

/** The work start or work end of the block, read-only or as a time field. */
export function EntryDetailsClockEntryCard({
  entry,
  originalDate,
  editedValue,
  onEditedValueChange,
  isEditing,
}: EntryDetailsClockEntryCardProps) {
  const status = getEntryStatus(entry);
  return (
    <div className="space-y-2 rounded-md border px-3 py-3">
      {isEditing && editedValue ? (
        <EntryDetailsTimeField
          entryType={entry.entryType}
          value={editedValue}
          recordedAt={entry.timestamp}
          onChange={onEditedValueChange}
          label={getEntryLabel(entry)}
          status={status}
        />
      ) : (
        <>
          <div className="flex items-center justify-between">
            <Label>{getEntryLabel(entry)}</Label>
            <StatusPill domain="timeEntry" state={status.state} size="sm">
              {status.label}
            </StatusPill>
          </div>
          <p className="text-sm">{originalDate ? formatDateTime(originalDate) : '-'}</p>
        </>
      )}
      {entry.isManual && !isEditing && <p className="text-xs text-muted-foreground">Manuell eingetragen</p>}
    </div>
  );
}
