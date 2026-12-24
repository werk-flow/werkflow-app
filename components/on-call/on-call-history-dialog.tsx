'use client';

import type { ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import type { OnCallPerson, OnCallShift } from '@/lib/on-call/types';
import { formatBerlinDateTime } from '@/lib/utils';

import { HISTORY_KIND_LABELS, shiftSpanLabel } from './on-call-labels';

/** Every version of one shift, oldest first: who changed what, and the state after it. */
export function OnCallHistoryDialog({
  shift,
  people,
  onClose,
}: {
  shift: OnCallShift;
  people: readonly OnCallPerson[];
  onClose: () => void;
}): ReactElement {
  const nameOf = new Map(people.map((person) => [person.employeeRecordId, person.name]));
  const entries = (
    <ol className="divide-y text-action">
      {shift.history.map((entry) => (
        <li key={`${entry.version}-${entry.kind}`} className="flex gap-2.5 py-3 sm:gap-4">
          <span className="w-24 shrink-0 text-muted-foreground tabular-nums sm:min-w-28">
            {formatBerlinDateTime(entry.createdAt)}
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p>
              <span className="font-medium">{HISTORY_KIND_LABELS[entry.kind]}</span>
              <span className="text-muted-foreground"> · {entry.actorName}</span>
            </p>
            <p className="tabular-nums">{shiftSpanLabel(entry)}</p>
            <p>
              {entry.memberIds.map((id) => nameOf.get(id) ?? 'Unbekannt').join(', ')}
              {entry.label ? ` · ${entry.label}` : ''}
            </p>
            {entry.handoverNote && (
              <p className="whitespace-pre-line text-muted-foreground">{entry.handoverNote}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      title="Verlauf der Bereitschaft"
      description="Jede Änderung bleibt mit ihrem Stand erhalten."
      state={{
        kind: 'ready',
        content: entries,
        secondaryActions: [{ label: 'Schließen', onClick: onClose }],
      }}
    />
  );
}
