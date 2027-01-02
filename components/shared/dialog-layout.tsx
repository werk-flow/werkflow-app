'use client';

import type { ComponentProps, ReactElement, ReactNode } from 'react';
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

type Action = { label: string; onClick: () => void; pending?: boolean };
type DialogState =
  | {
      kind: 'form';
      form: EmbeddedFormState;
      cancel?: false;
      tabs?: ReactElement;
      secondaryAction?: Action & { variant?: 'ghost' };
    }
  | (Extract<RegionState, { kind: 'ready' }> &
      (
        | {
            action?: Action & { cancel?: boolean };
            secondaryActions?: readonly Action[];
            footer?: never;
          }
        /** Buttons of a view that decides, edits and deletes, such as one that opens its own confirmation. */
        | {
            footer: { buttons: ReactElement; pending: boolean } | undefined;
            action?: never;
            secondaryActions?: never;
          }
      ))
  | Exclude<RegionState, { kind: 'ready' }>;

/** The form owns its own scroll body, feedback and footer. A dialog never adds a second title or submit. */
export function DialogLayout({
  open,
  onOpenChange,
  title,
  description,
  size = 'lg',
  workspace = false,
  dismissal,
  showDescriptionOnPhone = false,
  state,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  /** Keep consequential information visible even in a full-width form. */
  showDescriptionOnPhone?: boolean;
  state: DialogState;
} & Pick<ComponentProps<typeof DialogContent>, 'size' | 'workspace' | 'dismissal'>) {
  const close = () => onOpenChange(false);
  const action = state.kind === 'ready' ? state.action : undefined;
  const secondary = state.kind === 'ready' ? state.secondaryActions : undefined;
  const footer = state.kind === 'ready' ? state.footer : undefined;
  const pending =
    state.kind === 'form' && state.form.kind === 'ready'
      ? state.form.submit.pending
      : Boolean(footer?.pending || action?.pending || secondary?.some((item) => item.pending));
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={pending}>
      <DialogContent data-pattern="dialog" size={size} workspace={workspace} dismissal={dismissal}>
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
        {(footer || action || Boolean(secondary?.length)) && (
          <DialogFooter data-pattern-region="actions" className="border-t pt-4">
            {footer?.buttons}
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
      disabled={pending}
      pending={action.pending ?? false}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
}
