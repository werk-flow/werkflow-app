'use client';

import type { ComponentProps, ReactElement } from 'react';
import { FormLayout, type EmbeddedFormState } from '@/components/shared/form-layout';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Action = { label: string; onClick: () => void; pending?: boolean };
type DialogState =
  | { kind: 'form'; form: EmbeddedFormState; cancel?: false; tabs?: ReactElement }
  | (Extract<RegionState, { kind: 'ready' }> & {
      action?: Action & { cancel?: boolean };
      secondaryActions?: readonly Action[];
    })
  | Exclude<RegionState, { kind: 'ready' }>;

/** The form owns its own scroll body, feedback and footer. A dialog never adds a second title or submit. */
export function DialogLayout({
  open,
  onOpenChange,
  title,
  description,
  size = 'lg',
  workspace = false,
  state,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  state: DialogState;
} & Pick<ComponentProps<typeof DialogContent>, 'size' | 'workspace'>) {
  const close = () => onOpenChange(false);
  const action = state.kind === 'ready' ? state.action : undefined;
  const secondary = state.kind === 'ready' ? state.secondaryActions : undefined;
  const pending =
    state.kind === 'form' && state.form.kind === 'ready'
      ? state.form.submit.pending
      : Boolean(action?.pending || secondary?.some((item) => item.pending));
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={pending}>
      <DialogContent data-pattern="dialog" size={size} workspace={workspace}>
        <DialogHeader data-pattern-region="header" className="text-left pr-8">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={size === 'form' ? 'max-md:sr-only' : undefined}>
            {description}
          </DialogDescription>
        </DialogHeader>
        {state.kind === 'form' ? (
          <div data-pattern-region="body" className="flex min-h-0 flex-1 flex-col">
            <FormLayout
              dialog={{
                ...(state.cancel === false ? {} : { onCancel: close }),
                tabs: state.tabs,
                fullSubmit: size === 'form',
              }}
              state={state.form}
            />
          </div>
        ) : (
          <DialogBody data-pattern-region="body" aria-busy={state.kind === 'loading' || undefined}>
            <RegionContent state={state} />
          </DialogBody>
        )}
        {(action || Boolean(secondary?.length)) && (
          <DialogFooter data-pattern-region="actions" className="border-t pt-4">
            {action?.cancel && (
              <Button type="button" size="dialog-action" variant="ghost" disabled={pending} onClick={close}>
                Abbrechen
              </Button>
            )}
            {secondary?.map((item) => (
              <Button
                key={item.label}
                type="button"
                size="dialog-action"
                variant="outline"
                disabled={pending}
                pending={item.pending ?? false}
                onClick={item.onClick}
              >
                {item.label}
              </Button>
            ))}
            {action && (
              <Button
                type="button"
                size="dialog-action"
                disabled={pending}
                pending={action.pending ?? false}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
