'use client';

import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { refusedPhoneOrigin } from './refused-phone-task-text';
import type { RefusedPhoneSettlement, RefusedPhoneTask } from './use-refused-phone-settlement';

// The start pages share this module's chunk and never open the dialog.
const lazyRefusedPhoneTaskDialog = lazyDialog(() =>
  import('./refused-phone-task-dialog').then((mod) => mod.RefusedPhoneTaskDialog),
);

/** Phone work the server refused; the entry opens with its reason, its ways on and the office's step. */
export function RefusedPhoneTaskRow({
  task,
  settlement,
}: {
  task: RefusedPhoneTask;
  settlement: RefusedPhoneSettlement;
}) {
  const [open, setOpen] = useState(false);
  const origin = refusedPhoneOrigin(task);
  return (
    <div>
      <ListRow asChild interactive variant="plain">
        <PlainButton
          focusAppearance="surface"
          className="w-full text-left"
          aria-haspopup="dialog"
          aria-label={`${task.workName} von ${task.personName} öffnen, ${origin}`}
          data-task-source={task.sourceId}
          // One name for the section's rows: the entry leaves with its dialog, and focus goes on to the next one.
          data-focus-key="refused-phone-work"
          onPointerEnter={lazyRefusedPhoneTaskDialog.preload}
          onFocus={lazyRefusedPhoneTaskDialog.preload}
          onClick={() => setOpen(true)}
        >
          <span className="block text-sm font-medium wrap-anywhere">
            {task.personName} · {task.workName}
          </span>
          <span className="block text-sm wrap-anywhere">{task.reason}</span>
          <span className="block text-xs text-muted-foreground tabular-nums wrap-anywhere">{origin}</span>
        </PlainButton>
      </ListRow>
      <ErrorText className="px-4 pb-3">{settlement.failures.get(task.sourceId)}</ErrorText>
      <lazyRefusedPhoneTaskDialog.Dialog
        open={open}
        onOpenChange={setOpen}
        task={task}
        onSettle={() => {
          setOpen(false);
          void settlement.settle(task);
        }}
      />
    </div>
  );
}
