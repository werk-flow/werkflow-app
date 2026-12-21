'use client';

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

type Action = { label: string; onClick: () => void; pending?: boolean; cancel?: boolean };
type DialogState =
  | { kind: 'form'; form: EmbeddedFormState; cancel?: false }
  | (Extract<RegionState, { kind: 'ready' }> & { action?: Action })
  | Exclude<RegionState, { kind: 'ready' }>;

/** The form owns its own scroll body, feedback and footer. A dialog never adds a second title or submit. */
export function DialogLayout({
  open,
  onOpenChange,
  title,
  description,
  state,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  state: DialogState;
}) {
  const close = () => onOpenChange(false);
  const action = state.kind === 'ready' ? state.action : undefined;
  const pending =
    state.kind === 'form' && state.form.kind === 'ready'
      ? state.form.submit.pending
      : (action?.pending ?? false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={pending}>
      <DialogContent data-pattern="dialog">
        <DialogHeader data-pattern-region="header" className="text-left pr-8">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {state.kind === 'form' ? (
          <div data-pattern-region="body" className="flex min-h-0 flex-1 flex-col">
            <FormLayout dialog={state.cancel === false ? {} : { onCancel: close }} state={state.form} />
          </div>
        ) : (
          <DialogBody data-pattern-region="body" aria-busy={state.kind === 'loading' || undefined}>
            <RegionContent state={state} />
          </DialogBody>
        )}
        {action && (
          <DialogFooter data-pattern-region="actions" className="border-t pt-4">
            {action.cancel && (
              <Button type="button" size="dialog-action" variant="ghost" disabled={pending} onClick={close}>
                Abbrechen
              </Button>
            )}
            <Button type="button" size="dialog-action" pending={pending} onClick={action.onClick}>
              {action.label}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
