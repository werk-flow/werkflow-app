'use client';

import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import Link from 'next/link';
import type { ComponentProps, FormEvent, ReactElement, ReactNode } from 'react';
import {
  ActionPlaceholder,
  type LoadingTools,
  type RecordAction,
  RecordButton,
  type RecordLabel,
} from '@/components/shared/record-actions';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import type { StaleRegion } from '@/components/shared/stale-region';
import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** The way out of the page: back to its parent, or the routes of its area (`AreaNav`). */
type HeaderText = { title: string; description?: string };
type BackHeader = HeaderText & { back: { label: string; href: string }; nav?: never };
type AreaHeader = HeaderText & { nav: ReactElement; back?: never };
export type Header = BackHeader | AreaHeader;
/** Only a page with a way back is a record's, so only it takes the record's parts. */
type PlainFormState = FormState & { badges?: never; tools?: never; menu?: never; secondary?: never };
export type EmbeddedFormState = PlainFormState & { stale?: never };
type Frame =
  | { header: BackHeader; cancel?: false; dialog?: never; state: FormState }
  | { header: AreaHeader; cancel?: false; dialog?: never; state: PlainFormState }
  | {
      header?: never;
      cancel?: never;
      dialog?: {
        onCancel?: () => void;
        tabs?: ReactElement | undefined;
        fullSubmit?: boolean;
        secondaryAction?: ReactElement | undefined;
      };
      state: EmbeddedFormState;
    };
type GroupSection = { title?: string; fields: ReactElement };
/** A titled section can say how many entries it holds and offer a step on them, as a record's section does. */
type FormSection =
  | GroupSection
  | (Pick<
      Extract<ComponentProps<typeof Section>, { title: string }>,
      'title' | 'count' | 'action' | 'actions'
    > & {
      fields: ReactElement;
    });
type Submit = { label: string; icon?: LucideIcon };
type Edit<Part = GroupSection> = {
  kind: 'ready';
  sections: readonly Part[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submit: Submit & {
    pending: boolean;
    /** Another change holds this form: its button waits without a spinner, and Enter sends nothing. */
    disabled?: boolean;
    variant?: 'destructive';
    pendingLabel?: string;
    /** A prerequisite is unavailable. Invalid input still goes through onSubmit. */
    blockedReason?: string;
  };
  stale?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
  feedback?: ReactNode;
  error?: string | null;
};
type Loading<Part = GroupSection> = {
  kind: 'loading';
  sections: readonly Part[];
  submit: Submit;
};
/** What a page of one record adds to its form, in the words of the record page. */
type PageParts = {
  /** The record's state, beside the title. */
  badges?: ReactElement;
  /** `RecordToolsMenu`, at the header's right end. The caller brings it, so other forms never load a menu. */
  tools?: ReactElement;
  /** Steps beside the save, outlined, the one closest to it last. On a phone they stand above it. */
  secondary?: readonly RecordAction[];
};
type LoadingPageParts = Pick<LoadingTools, 'menu'> & {
  badges?: boolean;
  secondary?: readonly RecordLabel[];
};
export type FormState =
  | (Edit<FormSection> & PageParts)
  | (Loading<FormSection> & LoadingPageParts)
  | { kind: 'notice'; message: string; loading?: true }
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;
type GroupState =
  /** `secondary` is a step's way back, before its submit. Its placeholder takes the same label. */
  | (Edit & { stale?: never; secondary?: { label: string; onClick: () => void } })
  | (Loading & { secondary?: { label: string } })
  /** For a role that only reads: no button follows. */
  | (Omit<Loading, 'submit'> & { submit?: never; secondary?: never })
  /** Facts, a list, values without edit rights or a button that acts on its own. It takes no form around it. */
  | { kind: 'read'; content: ReactNode }
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;
export type FormGroupProps<Id extends string = string> = {
  /** The group's id in the page, so a link can lead to it. */
  id: Id;
  /** Names the form and heads its first section, unless that section has a title of its own. */
  title: string;
  description?: string;
  state: GroupState;
  /** The group's own failed refresh: its content stays and turns inert, the other groups stay usable. */
  stale?: Edit['stale'];
};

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
  return <SectionStack sections={state.sections} />;
}

/** The titles are known before the read answers, so they are words in every state; the fields bring their placeholders. */
function SectionStack({ sections }: { sections: readonly FormSection[] }) {
  return (
    <div className="grid grid-cols-1">
      {sections.map(({ title, fields, ...heading }, index) => {
        const content = <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{fields}</div>;
        return (
          <Section
            density="form"
            key={title ?? index}
            {...(title && { title, ...heading })}
            state={{ kind: 'ready', content }}
          />
        );
      })}
    </div>
  );
}

/** A save beside the page's filled one: outlined, at the size of an ordinary button. */
const OUTLINED = { variant: 'outline', size: 'default', className: BUTTON_WIDTH['form-submit'] } as const;

function FormActions({
  look,
  state,
  cancel,
  secondaryAction,
  reasonId,
  className,
}: {
  reasonId: string;
  /** The save's place among its neighbours. */
  className?: string | undefined;
  secondaryAction?: ReactElement | undefined;
  look: { size: 'form-submit' | 'dialog-action' } | typeof OUTLINED;
  state: Pick<Edit, 'kind' | 'submit'> | Pick<Loading, 'kind' | 'submit'>;
  cancel?: string | (() => void) | undefined;
}) {
  const Icon = state.submit.icon;
  const glyph = Icon && <Icon aria-hidden="true" className="size-4" />;
  const cancelSize = 'max-md:hidden';
  if (state.kind === 'loading') {
    return (
      <>
        {cancel && (
          <ButtonSkeleton variant="ghost" className={cancelSize}>
            Abbrechen
          </ButtonSkeleton>
        )}
        {secondaryAction}
        <ButtonSkeleton {...look}>
          {glyph}
          {state.submit.label}
        </ButtonSkeleton>
      </>
    );
  }
  const { submit } = state;
  const formDisabled = Boolean(submit.disabled || submit.blockedReason);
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
      {secondaryAction}
      <Button
        type="submit"
        variant={submit.variant}
        className={className}
        {...look}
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

/** The page's own steps beside its save. They wait while the form saves; a link stays open. */
function SecondaryActions({ state }: { state: FormState }) {
  if (state.kind === 'loading')
    return state.secondary?.map((item) => <ActionPlaceholder key={item.label} item={item} place="form" />);
  if (state.kind !== 'ready') return null;
  return state.secondary?.map((item) => (
    <RecordButton
      key={item.id}
      place="form"
      item={item.href === undefined && state.submit.pending ? { ...item, disabled: true } : item}
    />
  ));
}

function submitForm(event: FormEvent<HTMLFormElement>, state: FormState | GroupState, stale = false) {
  event.preventDefault();
  event.stopPropagation();
  if (state.kind !== 'ready' || stale) return;
  if (state.submit.pending || state.submit.disabled || state.submit.blockedReason) return;
  state.onSubmit(event);
}

/** A row on desktop. On a phone the buttons stack: a page's save stands last, a group's first. */
const ACTION_ROW = 'flex justify-end gap-2 md:flex-row md:flex-wrap';

/** What the last save answered and why the next one waits, right above the button they are about. */
function FormAnswer({
  state,
  reasonId,
  docked = false,
  region = false,
}: {
  state: Omit<Edit, 'sections'>;
  reasonId: string;
  docked?: boolean | undefined;
  /** Marks the page's one feedback region. Groups repeat theirs, so they leave it out. */
  region?: boolean;
}) {
  return (
    <>
      {(state.feedback || state.error) && (
        <div
          data-pattern-region={region ? 'feedback' : undefined}
          className={cn('space-y-3', !docked && 'mt-4')}
        >
          {state.feedback}
          <ErrorText>{state.error}</ErrorText>
        </div>
      )}
      {state.submit.blockedReason && (
        <p id={reasonId} className={cn('text-sm text-muted-foreground', !docked && 'mt-4')}>
          {state.submit.blockedReason}
        </p>
      )}
    </>
  );
}

/** Read failures replace fields. Save failures keep the same form, its draft and its retry action. */
export function FormBody({ header, cancel, dialog, state }: Frame) {
  const reasonId = useId();
  const loading = state.kind === 'loading' || (state.kind === 'notice' && state.loading);
  const read = state.kind === 'ready' ? state.stale : undefined;
  const docked = dialog?.fullSubmit && (state.kind === 'ready' || state.kind === 'loading');
  const fields = (
    <div data-pattern-region="fields" inert={loading} className={docked ? 'pb-5' : undefined}>
      <FormFields state={state} />
    </div>
  );
  const Actions = dialog ? DialogFooter : 'div';
  const footer = (
    <>
      {state.kind === 'ready' && <FormAnswer state={state} reasonId={reasonId} docked={docked} region />}
      {(state.kind === 'ready' || state.kind === 'loading') && (
        <Actions
          data-pattern-region="actions"
          className={cn(!docked && 'mt-7 border-t pt-4', !dialog && cn(ACTION_ROW, 'flex-col'))}
        >
          <FormActions
            reasonId={reasonId}
            secondaryAction={dialog ? dialog.secondaryAction : <SecondaryActions state={state} />}
            // A dialog's footer becomes a row at sm, but form actions still stack until md.
            className={
              dialog?.fullSubmit && dialog.secondaryAction ? 'sm:order-first md:order-last' : undefined
            }
            look={{ size: dialog && !dialog.fullSubmit ? 'dialog-action' : 'form-submit' }}
            state={state}
            cancel={cancel === false ? undefined : (header?.back?.href ?? dialog?.onCancel)}
          />
        </Actions>
      )}
    </>
  );
  return (
    <form
      data-pattern={header ? undefined : 'form'}
      className={dialog ? 'flex min-h-0 flex-1 flex-col' : undefined}
      aria-busy={loading || undefined}
      noValidate
      onSubmit={(event) => submitForm(event, state, read?.stale)}
    >
      {dialog ? (
        // The scroll area starts higher, so it does not clip the first label's target (`Field`).
        <DialogBody className="-mt-3 pt-4 pb-2">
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
}

/**
 * The group's heading: its title, or its first section's own, with the description right below. Both are
 * known before the read answers, so they are words in every state.
 */
function GroupHeading({ title, description }: { title: string; description: string | undefined }) {
  return (
    <div className="mb-3.5">
      <SectionTitle as="h2" className="text-foreground">
        {title}
      </SectionTitle>
      {description && <p className="mt-1 text-action text-muted-foreground">{description}</p>}
    </div>
  );
}

function groupSections(state: GroupState): readonly GroupSection[] {
  if (state.kind === 'ready' || state.kind === 'loading') return state.sections;
  const region = state.kind === 'read' ? ({ kind: 'ready', content: state.content } as const) : state;
  return [{ fields: <RegionContent state={region} /> }];
}

/**
 * One form that saves on its own, with its answer and its button below its fields. Enter submits only
 * this form. `primary` fills its button, on a screen where no other one is filled.
 */
export function FormGroupBody({ primary, ...group }: FormGroupProps & { primary: boolean }) {
  const { title, description, state, stale } = group;
  const reasonId = useId();
  const loading = state.kind === 'loading';
  const saving = state.kind === 'ready' || (state.kind === 'loading' && state.submit) ? state : undefined;
  const [first, ...rest] = groupSections(state);
  const content = (
    <>
      <div inert={loading}>
        <GroupHeading title={first?.title ?? title} description={description} />
        <SectionStack sections={first ? [{ fields: first.fields }, ...rest] : []} />
      </div>
      {state.kind === 'ready' && <FormAnswer state={state} reasonId={reasonId} />}
      {saving && (
        <div data-slot="form-group-actions" className={cn('mt-4 flex-col-reverse', ACTION_ROW)}>
          {saving.secondary &&
            (saving.kind === 'loading' ? (
              <ButtonSkeleton variant="ghost" className={BUTTON_WIDTH['form-submit']}>
                {saving.secondary.label}
              </ButtonSkeleton>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className={BUTTON_WIDTH['form-submit']}
                disabled={saving.submit.pending}
                onClick={saving.secondary.onClick}
              >
                {saving.secondary.label}
              </Button>
            ))}
          <FormActions
            reasonId={reasonId}
            look={primary ? { size: 'form-submit' } : OUTLINED}
            state={saving}
          />
        </div>
      )}
    </>
  );
  return state.kind === 'ready' ? (
    <form
      aria-label={title}
      // Before the page is interactive the browser sends the form itself; its values never go into the address.
      method="post"
      noValidate
      onSubmit={(event) => submitForm(event, state, stale?.stale)}
    >
      {content}
    </form>
  ) : (
    <div aria-busy={loading || undefined}>{content}</div>
  );
}
