'use client';

import { cn } from '@/lib/utils';
import { Smartphone } from 'lucide-react';
import { KindIcon } from '@/components/ui/kind-icon';
import type { PreviewEvents } from './aufgaben-preview';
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
  events,
  desktop,
}: {
  task: RefusedPhoneTask;
  settlement: RefusedPhoneSettlement;
  /** The `data-focus-key` that takes the focus when this entry leaves with its dialog. */
  focusReturn: string;
  events: PreviewEvents;
  desktop: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrap = desktop ? 'truncate' : 'wrap-anywhere';
  return (
    <div data-focus-return={focusReturn}>
      <div style={{ marginInline: 'calc(var(--spacing) * -3)' }}>
        <ListRow
          asChild
          interactive={!events.selected}
          variant="plain"
          className={cn(
            'flex w-full items-start gap-3 rounded-md px-3 py-3.5 text-left md:py-3',
            events.selected && 'bg-accent focus-surface',
          )}
        >
          <PlainButton
            focusAppearance="surface"
            aria-current={events.selected || undefined}
            onMouseMove={events.selected ? undefined : (event) => events.onHover(event.currentTarget)}
            onMouseLeave={events.onLeave}
            aria-haspopup="dialog"
            aria-label={`${task.workName} von ${task.personName} öffnen, ${refusedPhoneOrigin(task)}`}
            data-task-source={task.sourceId}
            data-focus-key={task.sourceId}
            onPointerEnter={lazyRefusedPhoneTaskDialog.preload}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) events.onPreview();
              lazyRefusedPhoneTaskDialog.preload();
            }}
            onClick={() => setOpen(true)}
          >
            <span className="mt-0.5 shrink-0">
              <KindIcon action={Smartphone} selected={events.selected} />
            </span>
            <span
              className={cn(
                'grid min-w-0 flex-1 gap-px pt-0.5 text-xs md:pt-0',
                events.selected ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span className="truncate">Vom Handy nicht übernommen</span>
              <span className={cn('text-sm font-semibold text-foreground', wrap)}>
                {task.personName} · {task.workName}
              </span>
              <span className={wrap}>
                {task.reason} · <RefusedPhoneOrigin task={task} />
              </span>
            </span>
          </PlainButton>
        </ListRow>
      </div>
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
