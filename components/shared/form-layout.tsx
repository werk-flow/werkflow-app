'use client';

import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import Link from 'next/link';
import type { ComponentProps, FormEvent, ReactElement, ReactNode } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Header = { title: string; description?: string; back: { label: string; href: string } };
type Secondary = { label: string; onClick: () => void; disabled?: boolean };
type StepEdit = Edit & { secondary?: Secondary };
type StepLoading = Loading & { secondary?: Pick<Secondary, 'label'> };
export type EmbeddedFormState = (StepEdit | StepLoading | Exclude<FormState, Edit | Loading>) & {
  stale?: never;
};
type Frame =
  | { header: Header; cancel?: false; dialog?: never; state: FormState }
  | {
      header?: never;
      cancel?: never;
      dialog?: { onCancel?: () => void; tabs?: ReactElement | undefined; fullSubmit?: boolean };
      state: EmbeddedFormState;
    };
type FormSection = { title?: string; fields: ReactElement };
type Submit = { label: string; icon?: LucideIcon };
type Edit = {
  kind: 'ready';
  sections: readonly FormSection[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submit: Submit & {
    pending: boolean;
    pendingLabel?: string;
    /** A prerequisite is unavailable. Invalid input still goes through onSubmit. */
    blockedReason?: string;
  };
  stale?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
  feedback?: ReactNode;
  error?: string | null;
};
type Loading = {
  kind: 'loading';
  sections: readonly FormSection[];
  submit: Submit;
};
type FormState =
  | Edit
  | Loading
  | { kind: 'notice'; message: string; loading?: true }
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;

/** A pair stays together on desktop and follows the field order on phones. */
export function FormPair({ children }: { children: readonly [ReactElement, ReactElement] }) {
  return <div className="grid grid-cols-1 gap-4 sm:gap-x-6 md:grid-cols-2">{children}</div>;
}

function FormFields({ state }: { state: FormState }) {
  if (state.kind === 'notice') {
    return state.loading ? (
      <Skeleton className="text-sm">
        <span className="invisible">{state.message}</span>
      </Skeleton>
    ) : (
      <p className="text-sm text-muted-foreground">{state.message}</p>
    );
  }
  if (state.kind === 'empty' || state.kind === 'failed') return <RegionContent state={state} />;
  return (
    <div className="grid grid-cols-1">
      {state.sections.map(({ title, fields }, index) => {
        const content = <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{fields}</div>;
        return (
          <Section
            density="form"
            key={title ?? index}
            {...(title && { title })}
            state={
              state.kind === 'loading' ? { kind: 'loading', skeleton: content } : { kind: 'ready', content }
            }
          />
        );
      })}
    </div>
  );
}

function FormActions({
  size,
  state,
  cancel,
  secondary,
  reasonId,
}: {
  reasonId: string;
  size: 'form-submit' | 'dialog-action';
  state: Edit | Loading;
  secondary?: Partial<Secondary> | undefined;
  cancel: string | (() => void) | undefined;
}) {
  const Icon = state.submit.icon;
  const glyph = Icon && <Icon aria-hidden="true" className="size-4" />;
  // Only an explicit step action stays beside submit on phones. A normal dialog still has its close button.
  const cancelLook = secondary ? { size: 'dialog-action' as const } : { className: 'max-md:hidden' };
  const cancelLabel = secondary?.label ?? 'Abbrechen';
  if (state.kind === 'loading') {
    return (
      <>
        {(cancel || secondary) && (
          <ButtonSkeleton variant="ghost" {...cancelLook}>
            {cancelLabel}
          </ButtonSkeleton>
        )}
        <ButtonSkeleton size={size}>
          {glyph}
          {state.submit.label}
        </ButtonSkeleton>
      </>
    );
  }
  const { submit } = state;
  const formDisabled = Boolean(submit.blockedReason);
  return (
    <>
      {(cancel || secondary) &&
        (typeof cancel === 'string' && !submit.pending ? (
          <Button asChild {...cancelLook} variant="ghost">
            <Link href={cancel}>Abbrechen</Link>
          </Button>
        ) : (
          <Button
            type="button"
            {...cancelLook}
            variant="ghost"
            disabled={submit.pending || secondary?.disabled}
            onClick={secondary?.onClick ?? (typeof cancel === 'function' ? cancel : undefined)}
          >
            {cancelLabel}
          </Button>
        ))}
      <Button
        type="submit"
        size={size}
        pending={submit.pending}
        disabled={formDisabled}
        aria-describedby={submit.blockedReason ? reasonId : undefined}
      >
        {glyph}
        {submit.pending && submit.pendingLabel ? submit.pendingLabel : submit.label}
      </Button>
    </>
  );
}

function submitForm(event: FormEvent<HTMLFormElement>, state: FormState) {
  event.preventDefault();
  event.stopPropagation();
  if (state.kind !== 'ready' || state.stale?.stale || state.submit.pending || state.submit.blockedReason)
    return;
  state.onSubmit(event);
}

/** Read failures replace fields. Save failures keep the same form, its draft and its retry action. */
export function FormLayout({ header, cancel, dialog, state }: Frame) {
  const reasonId = useId();
  const loading = state.kind === 'loading' || (state.kind === 'notice' && state.loading);
  const read = state.kind === 'ready' ? state.stale : undefined;
  const fields = (
    <div data-pattern-region="fields" inert={loading}>
      <FormFields state={state} />
    </div>
  );
  const Actions = dialog ? DialogFooter : 'div';
  const docked = dialog?.fullSubmit && (state.kind === 'ready' || state.kind === 'loading');
  const footer = (
    <>
      {state.kind === 'ready' && (state.feedback || state.error) && (
        <div data-pattern-region="feedback" className={cn('space-y-3', !docked && 'mt-4')}>
          {state.feedback}
          <ErrorText>{state.error}</ErrorText>
        </div>
      )}
      {state.kind === 'ready' && state.submit.blockedReason && (
        <p id={reasonId} className={cn('text-sm text-muted-foreground', !docked && 'mt-4')}>
          {state.submit.blockedReason}
        </p>
      )}
      {(state.kind === 'ready' || state.kind === 'loading') && (
        <Actions
          data-pattern-region="actions"
          className={cn(!docked && 'mt-7 border-t pt-4', !dialog && 'flex justify-end gap-2')}
        >
          <FormActions
            reasonId={reasonId}
            size={dialog && !dialog.fullSubmit ? 'dialog-action' : 'form-submit'}
            state={state}
            secondary={dialog && 'secondary' in state ? state.secondary : undefined}
            cancel={cancel === false ? undefined : (header?.back.href ?? dialog?.onCancel)}
          />
        </Actions>
      )}
    </>
  );
  const form = (
    <form
      data-pattern={header ? undefined : 'form'}
      className={dialog ? 'flex min-h-0 flex-1 flex-col' : undefined}
      aria-busy={loading || undefined}
      noValidate
      onSubmit={(event) => submitForm(event, state)}
    >
      {dialog ? (
        <DialogBody className="py-2">
          {dialog.tabs && (
            <div className="mb-4" inert={state.kind === 'ready' && state.submit.pending}>
              {dialog.tabs}
            </div>
          )}
          {fields}
        </DialogBody>
      ) : (
        fields
      )}
      {docked ? <div className="mt-1 shrink-0 space-y-3 border-t pt-4">{footer}</div> : footer}
    </form>
  );
  if (!header) return form;
  return (
    <PageShell pattern="form">
      <PageHeader
        pattern="form"
        breadcrumbs={[header.back]}
        title={header.title}
        subtitle={header.description}
      />
      <PageBody className="md:px-8 2xl:px-10">
        <div className="max-w-4xl">{read ? <StaleRegion {...read}>{form}</StaleRegion> : form}</div>
      </PageBody>
    </PageShell>
  );
}
