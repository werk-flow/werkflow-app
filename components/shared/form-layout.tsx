'use client';

import Link from 'next/link';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { cn } from '@/lib/utils';

type Header = { title: string; description?: string; back: { label: string; href: string } };
type Frame = { header: Header; dialog?: never } | { header?: never; dialog?: { onCancel: () => void } };
type FormSection = { title: string; fields: ReactElement };
type Edit = {
  kind: 'ready';
  sections: readonly FormSection[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submit: { label: string; pending: boolean; pendingLabel?: string };
  feedback?: ReactNode;
  error?: string | null;
};
type Loading = {
  kind: 'loading';
  sections: readonly FormSection[];
  submit: { label: string };
};
type FormState = Edit | Loading | Extract<RegionState, { kind: 'empty' | 'failed' }>;

/** A pair stays together on desktop and follows the field order on phones. */
export function FormPair({ children }: { children: [ReactElement, ReactElement] }) {
  return (
    <div className="grid grid-cols-2 gap-3 @max-md/form:grid-cols-1 @max-md/form:gap-4 @2xl/form:gap-6">
      {children}
    </div>
  );
}

function FormFields({ state }: { state: FormState }) {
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
  state,
  cancel,
}: {
  state: Edit | Loading;
  cancel: string | (() => void) | undefined;
}) {
  const size = 'max-md:h-13 max-md:w-full';
  const cancelSize = 'hidden md:inline-flex';
  if (state.kind === 'loading') {
    return (
      <>
        {cancel && (
          <ButtonSkeleton variant="ghost" className={cancelSize}>
            Abbrechen
          </ButtonSkeleton>
        )}
        <ButtonSkeleton className={size}>{state.submit.label}</ButtonSkeleton>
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
      <Button type="submit" className={size} pending={submit.pending}>
        {submit.pending && submit.pendingLabel ? submit.pendingLabel : submit.label}
      </Button>
    </>
  );
}

/** Read failures replace fields. Save failures keep the same form, its draft and its retry action. */
export function FormLayout({ header, dialog, state }: Frame & { state: FormState }) {
  const fields = (
    <div data-pattern-region="fields" className="@container/form" inert={state.kind === 'loading'}>
      <FormFields state={state} />
    </div>
  );
  const actions = (state.kind === 'ready' || state.kind === 'loading') && (
    <FormActions state={state} cancel={header?.back.href ?? dialog?.onCancel} />
  );
  const form = (
    <form
      data-pattern={header ? undefined : 'form'}
      className={cn(dialog && 'flex min-h-0 flex-1 flex-col', header && 'max-w-4xl')}
      aria-busy={state.kind === 'loading' || undefined}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (state.kind === 'ready' && !state.submit.pending) state.onSubmit(event);
      }}
    >
      {dialog ? <DialogBody className="py-2">{fields}</DialogBody> : fields}
      {state.kind === 'ready' && (state.feedback || state.error) && (
        <div data-pattern-region="feedback" className="mt-4 space-y-3">
          {state.feedback}
          <ErrorText>{state.error}</ErrorText>
        </div>
      )}
      {actions &&
        (dialog ? (
          <DialogFooter data-pattern-region="actions">{actions}</DialogFooter>
        ) : (
          <div data-pattern-region="actions" className="mt-7 flex justify-end gap-2 border-t pt-4">
            {actions}
          </div>
        ))}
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
      <PageBody className="md:px-8 2xl:px-10">{form}</PageBody>
    </PageShell>
  );
}
