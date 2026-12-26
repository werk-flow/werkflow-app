import { useRef, type ReactElement } from 'react';
import { History, Pencil, XCircle } from 'lucide-react';

import { Badge, StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { shiftPhase } from '@/lib/on-call/rules';
import type { OnCallShift } from '@/lib/on-call/types';
import { phoneHref } from '@/lib/ui/contact-links';
import { cn } from '@/lib/utils';
import { PHASE_LABELS, shiftSpanParts } from './on-call-labels';
import { ShiftRowFrame } from './on-call-week-frame';

export type ShiftAction =
  | { kind: 'change'; shift: OnCallShift }
  | { kind: 'end'; shift: OnCallShift }
  | { kind: 'history'; shift: OnCallShift; restoreFocus: () => void };

export function ShiftRow({
  shift,
  selected,
  now,
  onOpen,
}: {
  shift: OnCallShift;
  selected: boolean;
  now: number;
  onOpen: (dialog: ShiftAction) => void;
}): ReactElement {
  const phase = shiftPhase(shift, new Date(now));
  const open = phase === 'planned' || phase === 'running';
  const [start, end] = shiftSpanParts(shift);
  return (
    <ShiftRowFrame
      id={shift.id}
      selected={selected}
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
                  className={cn(
                    'ml-2 rounded-sm text-primary-text tabular-nums hover:underline focus-control',
                    PRESS_FEEDBACK_CLASS,
                  )}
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
      actions={<ShiftActions shift={shift} phase={open ? phase : null} onOpen={onOpen} />}
    />
  );
}

function ShiftActions({
  shift,
  phase,
  onOpen,
}: {
  shift: OnCallShift;
  phase: 'running' | 'planned' | null;
  onOpen: (action: ShiftAction) => void;
}) {
  const direct = useRef<HTMLButtonElement>(null);
  function history() {
    // The menu restores its trigger before dispatch. A minute tick can replace it while the pane is open.
    const trigger = document.activeElement;
    onOpen({
      kind: 'history',
      shift,
      restoreFocus: () => {
        if (direct.current) direct.current.focus();
        else if (trigger instanceof HTMLElement) trigger.focus();
      },
    });
  }
  if (!phase)
    return (
      <Button ref={direct} variant="ghost" size="sm" onClick={history}>
        <History aria-hidden="true" />
        Verlauf
      </Button>
    );
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => onOpen({ kind: 'change', shift })}>
        <Pencil aria-hidden="true" />
        Ändern
      </Button>
      <RowActionsMenu
        actions={[
          {
            label: phase === 'running' ? 'Jetzt beenden' : 'Absagen',
            icon: <XCircle aria-hidden="true" />,
            onSelect: () => onOpen({ kind: 'end', shift }),
          },
          {
            label: 'Verlauf',
            icon: <History aria-hidden="true" />,
            onSelect: history,
          },
        ]}
      />
    </>
  );
}
