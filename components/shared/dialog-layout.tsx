'use client';

import type { ComponentProps, ReactElement } from 'react';
import { FormBody } from '@/components/shared/form-body';
import type { EmbeddedFormState } from '@/components/shared/form-layout';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Action = {
  label: string;
  onClick: () => void;
  pending?: boolean;
  /** The step is not possible yet, and the content says why. */
  disabled?: boolean;
};
type DialogState =
  | {
      kind: 'form';
      form: EmbeddedFormState;
      cancel?: false;
      tabs?: ReactElement;
      secondaryAction?: Pick<Action, 'label' | 'onClick'> & { variant?: 'ghost' };
    }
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
  showDescriptionOnPhone = false,
  state,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Keep consequential information visible even in a full-width form. */
  showDescriptionOnPhone?: boolean;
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
          <DialogDescription
            className={size === 'form' && !showDescriptionOnPhone ? 'max-md:sr-only' : undefined}
          >
            {description}
          </DialogDescription>
        </DialogHeader>
        {state.kind === 'form' ? (
          <div data-pattern-region="body" className="flex min-h-0 flex-1 flex-col">
            <FormBody
              dialog={{
                ...(state.cancel === false ? {} : { onCancel: close }),
                tabs: state.tabs,
                secondaryAction: state.secondaryAction && (
                  <DialogAction
                    action={state.secondaryAction}
                    pending={pending}
                    variant={state.secondaryAction.variant ?? 'outline'}
                    form={size === 'form'}
                  />
                ),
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
              <DialogAction key={item.label} action={item} pending={pending} variant="outline" />
            ))}
            {action && <DialogAction action={action} pending={pending} />}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DialogAction({
  action,
  pending,
  variant = 'default',
  form,
}: {
  action: Action;
  pending: boolean;
  variant?: 'default' | 'outline' | 'ghost';
  form?: boolean;
}) {
  return (
    <Button
      type="button"
      size={form ? 'default' : 'dialog-action'}
      className={form ? BUTTON_WIDTH['form-submit'] : undefined}
      variant={variant}
      disabled={pending || action.disabled}
      pending={action.pending ?? false}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
}
