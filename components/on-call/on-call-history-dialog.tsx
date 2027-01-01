'use client';

import { useLayoutEffect, useRef, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { ListPreview } from '@/components/shared/list-rows';
import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import type { OnCallPerson, OnCallShift } from '@/lib/on-call/types';
import { formatBerlinDateTime } from '@/lib/utils';

import { HISTORY_KIND_LABELS, shiftSpanLabel } from './on-call-labels';
import { HistoryPaneActions } from './on-call-week-frame';

type HistoryProps = {
  shift: OnCallShift;
  people: readonly OnCallPerson[];
  onClose: () => void;
};

/** Every version of one shift, oldest first: who changed what, and the state after it. */
function HistoryEntries({ shift, people }: Pick<HistoryProps, 'shift' | 'people'>) {
  const nameOf = new Map(people.map((person) => [person.employeeRecordId, person.name]));
  return (
    <ol className="divide-y">
      {shift.history.map((entry) => (
        <li key={`${entry.version}-${entry.kind}`}>
          <RecordRow kind="history" date={formatBerlinDateTime(entry.createdAt)} dateTime={entry.createdAt}>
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
          </RecordRow>
        </li>
      ))}
    </ol>
  );
}

export function OnCallHistoryPane({ shift, people, onClose }: HistoryProps) {
  const close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => close.current?.focus(), [shift.id]);
  return (
    <ListPreview
      title="Verlauf der Bereitschaft"
      heading={
        <HistoryPaneActions>
          <Button variant="outline" size="sm" ref={close} onClick={onClose}>
            Schließen
          </Button>
        </HistoryPaneActions>
      }
    >
      <HistoryEntries shift={shift} people={people} />
    </ListPreview>
  );
}

export function OnCallHistoryDialog({ shift, people, onClose }: HistoryProps): ReactElement {
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      title="Verlauf der Bereitschaft"
      description="Jede Änderung bleibt mit ihrem Stand erhalten."
      state={{
        kind: 'ready',
        content: <HistoryEntries shift={shift} people={people} />,
        secondaryActions: [{ label: 'Schließen', onClick: onClose }],
      }}
    />
  );
}
