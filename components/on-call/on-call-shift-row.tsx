import type { ReactElement } from 'react';
import { History, Pencil, XCircle } from 'lucide-react';

import { Badge, StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';
import { shiftPhase } from '@/lib/on-call/rules';
import type { OnCallShift } from '@/lib/on-call/types';
import { phoneHref } from '@/lib/ui/contact-links';
import { PHASE_LABELS, shiftSpanParts } from './on-call-labels';
import { ShiftRowFrame } from './on-call-week-frame';

export type ShiftAction =
  | { kind: 'change'; shift: OnCallShift }
  | { kind: 'end'; shift: OnCallShift }
  | { kind: 'history'; shift: OnCallShift; opener: HTMLElement | null };

export function ShiftRow({
  shift,
  now,
  onOpen,
}: {
  shift: OnCallShift;
  now: number;
  onOpen: (dialog: ShiftAction) => void;
}): ReactElement {
  const phase = shiftPhase(shift, new Date(now));
  const open = phase === 'planned' || phase === 'running';
  const [start, end] = shiftSpanParts(shift);
  return (
    <ShiftRowFrame
      id={shift.id}
      span={
        <p className="tabular-nums">
          <span className="inline-block">{start} –</span> <span className="inline-block">{end}</span>
        </p>
      }
      badges={
        <>
          <StatusPill domain="onCallShift" state={phase}>
            {PHASE_LABELS[phase]}
          </StatusPill>
          {shift.label && (
            <Badge variant="outline" className="max-w-full whitespace-normal">
              {shift.label}
            </Badge>
          )}
        </>
      }
      members={
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {shift.members.map((member) => (
            <li key={member.employeeRecordId}>
              {member.name}
              {member.phone && (
                <a
                  className="ml-2 text-primary-text tabular-nums hover:underline"
                  href={phoneHref(member.phone)}
                >
                  {member.phone}
                </a>
              )}
            </li>
          ))}
        </ul>
      }
      note={
        shift.handoverNote && (
          <p className="whitespace-pre-line text-muted-foreground">{shift.handoverNote}</p>
        )
      }
      actions={
        <>
          {open && (
            <Button variant="outline" size="sm" onClick={() => onOpen({ kind: 'change', shift })}>
              <Pencil aria-hidden="true" />
              Ändern
            </Button>
          )}
          <RowActionsMenu actions={shiftMenu(shift, open ? phase : null, onOpen)} />
        </>
      }
    />
  );
}

function shiftMenu(
  shift: OnCallShift,
  phase: 'running' | 'planned' | null,
  onOpen: (action: ShiftAction) => void,
): RowActionMenuItem[] {
  const actions: RowActionMenuItem[] = [];
  if (phase)
    actions.push({
      label: phase === 'running' ? 'Jetzt beenden' : 'Absagen',
      icon: <XCircle aria-hidden="true" />,
      onSelect: () => onOpen({ kind: 'end', shift }),
    });
  actions.push({
    label: 'Verlauf',
    icon: <History aria-hidden="true" />,
    onSelect: () => {
      // RowActionsMenu focuses its trigger before dispatching the selection.
      const opener = document.activeElement;
      onOpen({ kind: 'history', shift, opener: opener instanceof HTMLElement ? opener : null });
    },
  });
  return actions;
}
