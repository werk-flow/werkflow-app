'use client';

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
export type EmbeddedFormState = FormState & { stale?: never };
type Frame =
  | { header: Header; cancel?: false; dialog?: never; state: FormState }
  | {
      header?: never;
      cancel?: never;
      dialog?: { onCancel?: () => void };
      state: EmbeddedFormState;
    };
type FormSection = { title: string; fields: ReactElement };
type Edit = {
  kind: 'ready';
  sections: readonly FormSection[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submit: { label: string; pending: boolean; pendingLabel?: string };
  stale?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
  feedback?: ReactNode;
  error?: string | null;
};
type Loading = {
  kind: 'loading';
  sections: readonly FormSection[];
  submit: { label: string };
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
      {state.sections.map(({ title, fields }) => {
        const content = <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{fields}</div>;
        return (
          <Section
            density="form"
            key={title}
            title={title}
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
}: {
  size: 'form-submit' | 'dialog-action';
  state: Edit | Loading;
  cancel: string | (() => void) | undefined;
}) {
  const cancelSize = 'max-md:hidden';
  if (state.kind === 'loading') {
    return (
      <>
        {cancel && (
          <ButtonSkeleton variant="ghost" className={cancelSize}>
            Abbrechen
          </ButtonSkeleton>
        )}
        <ButtonSkeleton size={size}>{state.submit.label}</ButtonSkeleton>
      </>
    );
  }
  const { submit } = state;
  return (
    <>
      {cancel &&
        (typeof cancel === 'string' && !submit.pending ? (
          <Button asChild className={cancelSize} variant="ghost">
            <Link href={cancel}>Abbrechen</Link>
          </Button>
        ) : (
          <Button
            type="button"
            className={cancelSize}
            variant="ghost"
            disabled={submit.pending}
            onClick={typeof cancel === 'function' ? cancel : undefined}
          >
            Abbrechen
          </Button>
        ))}
      <Button type="submit" size={size} pending={submit.pending}>
        {submit.pending && submit.pendingLabel ? submit.pendingLabel : submit.label}
      </Button>
    </>
  );
}

/** Read failures replace fields. Save failures keep the same form, its draft and its retry action. */
export function FormLayout({ header, cancel, dialog, state }: Frame) {
  const loading = state.kind === 'loading' || (state.kind === 'notice' && state.loading);
  const read = state.kind === 'ready' ? state.stale : undefined;
  const fields = (
    <div data-pattern-region="fields" inert={loading}>
      <FormFields state={state} />
    </div>
  );
  const Actions = dialog ? DialogFooter : 'div';
  const form = (
    <form
      data-pattern={header ? undefined : 'form'}
      className={dialog ? 'flex min-h-0 flex-1 flex-col' : undefined}
      aria-busy={loading || undefined}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (state.kind === 'ready' && !read?.stale && !state.submit.pending) state.onSubmit(event);
      }}
    >
      {dialog ? <DialogBody className="py-2">{fields}</DialogBody> : fields}
      {state.kind === 'ready' && (state.feedback || state.error) && (
        <div data-pattern-region="feedback" className="mt-4 space-y-3">
          {state.feedback}
          <ErrorText>{state.error}</ErrorText>
        </div>
      )}
      {(state.kind === 'ready' || state.kind === 'loading') && (
        <Actions
          data-pattern-region="actions"
          className={cn('mt-7 border-t pt-4', !dialog && 'flex justify-end gap-2')}
        >
          <FormActions
            size={dialog ? 'dialog-action' : 'form-submit'}
            state={state}
            cancel={cancel === false ? undefined : (header?.back.href ?? dialog?.onCancel)}
          />
        </Actions>
      )}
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
