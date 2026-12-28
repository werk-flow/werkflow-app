'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { TimeListAction } from './time-list-frame';
import { PREPARE_PERIOD } from '@/lib/time-accounts/presentation';

const { Dialog, preload, useWaiting } = lazyDialog(() =>
  import('./time-period-prepare-dialog').then((mod) => mod.TimePeriodPrepareDialog),
);

export function TimePeriodAction({
  initialMonth,
  unavailable,
}: {
  initialMonth: string;
  unavailable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [session, startSession] = useState(0);
  const waiting = useWaiting(open);
  return (
    <>
      {!unavailable && (
        <TimeListAction>
          <Button
            size="form-submit"
            pending={waiting}
            onFocus={preload}
            onPointerEnter={preload}
            onPointerDown={preload}
            onClick={() => {
              startSession((current) => current + 1);
              setOpen(true);
            }}
          >
            <Plus />
            {PREPARE_PERIOD}
          </Button>
        </TimeListAction>
      )}
      {session > 0 && (
        <Dialog
          key={session}
          open={open}
          onOpenChange={setOpen}
          initialMonth={initialMonth}
          unavailable={unavailable}
        />
      )}
    </>
  );
}
