'use client';

import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { RefusedPhoneOrigin, refusedPhoneOrigin } from './refused-phone-origin';
import type { RefusedPhoneSettlement, RefusedPhoneTask } from './use-refused-phone-settlement';

// The start pages share this module's chunk and never open the dialog.
const lazyRefusedPhoneTaskDialog = lazyDialog(() =>
  import('./refused-phone-task-dialog').then((mod) => mod.RefusedPhoneTaskDialog),
);

/** Phone work the server refused; the entry opens with its reason, its ways on and the office's step. */
export function RefusedPhoneTaskRow({
  task,
  settlement,
  focusReturn,
}: {
  task: RefusedPhoneTask;
  settlement: RefusedPhoneSettlement;
  /** The `data-focus-key` that takes the focus when this entry leaves with its dialog. */
  focusReturn: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div data-focus-return={focusReturn}>
      <ListRow asChild interactive variant="plain">
        <PlainButton
          focusAppearance="surface"
          className="w-full text-left"
          aria-haspopup="dialog"
          aria-label={`${task.workName} von ${task.personName} öffnen, ${refusedPhoneOrigin(task)}`}
          data-task-source={task.sourceId}
          data-focus-key={task.sourceId}
          onPointerEnter={lazyRefusedPhoneTaskDialog.preload}
          onFocus={lazyRefusedPhoneTaskDialog.preload}
          onClick={() => setOpen(true)}
        >
          <span className="block text-sm font-medium wrap-anywhere">
            {task.personName} · {task.workName}
          </span>
          <span className="block text-sm wrap-anywhere">{task.reason}</span>
          <span className="block text-xs text-muted-foreground tabular-nums wrap-anywhere">
            <RefusedPhoneOrigin task={task} />
          </span>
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
