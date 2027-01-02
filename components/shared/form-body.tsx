'use client';

import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import Link from 'next/link';
import type { ComponentProps, FormEvent, ReactElement, ReactNode } from 'react';
import { ChoiceButtons, type ChoiceSubmit } from '@/components/shared/choice-buttons';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import type { StaleRegion } from '@/components/shared/stale-region';
import { useConfirmationClick } from '@/components/shared/use-confirmation-click';
import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export { FormPair } from './form-pair';

/** The way out of the page: back to its parent, or the routes of its area (`AreaNav`). */
export type Header = {
  title: string;
  /** The area above the title, on a page outside the app shell. */
  eyebrow?: string;
  description?: string;
} & ({ back: { label: string; href: string }; nav?: never } | { nav: ReactElement; back?: never });
export type EmbeddedFormState = FormState & { stale?: never };
type Frame =
  | { header: Header; cancel?: false; dialog?: never; record?: never; state: FormState }
  | {
      header?: never;
      dialog?: never;
      record?: never;
      cancel?: () => void;
      state: EmbeddedFormState;
    }
  | {
      header?: never;
      cancel?: never;
      dialog?: never;
      /**
       * The form of a page whose record names itself above it (`RecordFormFrame`): `back` is where „Abbrechen“
       * leads, `steps` the outlined steps beside the save. On a phone they stand above it.
       */
      record: { back: string; steps?: ReactElement };
      state: EmbeddedFormState;
    }
  | {
      header?: never;
      cancel?: never;
      record?: never;
      dialog: {
        onCancel?: () => void;
        tabs?: ReactElement | undefined;
        fullSubmit?: boolean;
        secondaryAction?: ReactElement | undefined;
      };
      state: EmbeddedFormState;
    };
/** A titled section can say how many entries it holds and offer a step on them, as a record's section does. */
export type FormSection =
  | { title?: string; count?: never; action?: never; fields: ReactElement }
  | (Pick<Extract<ComponentProps<typeof Section>, { title: string }>, 'title' | 'count' | 'action'> & {
      fields: ReactElement;
    });
type Submit = { label: string; icon?: LucideIcon };
type SingleSubmit = Submit & {
  pending: boolean;
  /** Another change holds this form: its button waits without a spinner, and Enter sends nothing. */
  disabled?: boolean;
  variant?: 'destructive';
  pendingLabel?: string;
  /** What this submit confirms, when a request can replace it under the same label (`useFocusAfterPending`). */
  value?: string;
  /** A confirmation must not take the second click of the gesture that revealed it. */
  requiresSeparateClick?: boolean;
  /** A prerequisite is unavailable. Invalid input still goes through onSubmit. */
  blockedReason?: string;
  choices?: never;
};
type Edit = {
  kind: 'ready';
  sections: readonly FormSection[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submit: SingleSubmit | ChoiceSubmit;
  /** A validated shop handoff posts into the new window from its submit handler. */
  post?: { action: '/api/ids/shop'; target: '_blank'; values: Readonly<Record<string, string>> };
  stale?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
  feedback?: ReactNode;
  error?: string | null;
};
type Loading = {
  kind: 'loading';
  /** Keep a dialog’s way out available when it needs nothing from the read, or show placeholders of `steps`. */
  showSecondaryAction?: boolean;
  sections: readonly FormSection[];
  submit: Submit;
};
type FormState =
  | Edit
  | Loading
  | { kind: 'notice'; message: string; loading?: true }
  /** `placeholder` holds the empty state's place while the page loads. */
  | (Extract<RegionState, { kind: 'empty' }> & { placeholder?: ReactElement })
  | Extract<RegionState, { kind: 'failed' }>;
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
  /** Stands in the title's place: the name with its state, or a placeholder while the name is still unknown. */
  heading?: ReactElement;
  description?: string;
  state: GroupState;
  /** The group's own failed refresh: its content stays and turns inert, the other groups stay usable. */
  stale?: Edit['stale'];
};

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
  if (state.kind === 'empty' && state.placeholder) return state.placeholder;
  if (state.kind === 'empty' || state.kind === 'failed') return <RegionContent state={state} />;
  return <SectionStack loading={state.kind === 'loading'} sections={state.sections} />;
}

function SectionStack({ sections, loading }: { sections: readonly FormSection[]; loading: boolean }) {
  return (
    <div className="grid grid-cols-1">
      {sections.map(({ title, fields, ...heading }, index) => {
        const content = <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{fields}</div>;
        return (
          <Section
            density="form"
            key={title ?? index}
            {...(title && { title, ...heading })}
            state={loading ? { kind: 'loading', skeleton: content } : { kind: 'ready', content }}
          />
        );
      })}
    </div>
  );
}

/** A save beside the page's filled one: outlined, at the size of an ordinary button. */
const OUTLINED = { variant: 'outline', size: 'default', className: BUTTON_WIDTH['form-submit'] } as const;

type FormActionsProps = {
  reasonId: string;
  secondaryAction?: ReactElement | undefined;
  /** The submit's place among its neighbours. */
  submitClass?: string | undefined;
  look: { size: 'form-submit' | 'dialog-action' } | typeof OUTLINED;
  state: Edit | Loading;
  cancel?: string | (() => void) | undefined;
  inlineCancel?: boolean;
};

function FormActions({
  look,
  state,
  cancel,
  inlineCancel,
  secondaryAction,
  submitClass,
  reasonId,
}: FormActionsProps) {
  const guard = useConfirmationClick();
  const confirmation =
    state.kind === 'ready' && !state.submit.choices && state.submit.requiresSeparateClick !== undefined
      ? guard(state.submit.requiresSeparateClick, state.submit.value)
      : undefined;
  const cancelSize = inlineCancel ? '' : 'max-md:hidden';
  if (state.kind === 'loading') {
    return (
      <>
        {cancel && (
          <ButtonSkeleton variant="ghost" className={cancelSize}>
            Abbrechen
          </ButtonSkeleton>
        )}
        {state.showSecondaryAction && secondaryAction}
        <ButtonSkeleton {...look}>
          <SubmitGlyph icon={state.submit.icon} />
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
      {submit.choices ? (
        <ChoiceButtons submit={submit} look={look} />
      ) : (
        <Button
          type="submit"
          variant={submit.variant}
          value={submit.value}
          {...confirmation}
          className={inlineCancel ? 'shrink px-3' : submitClass}
          {...look}
          pending={submit.pending}
          disabled={formDisabled}
          aria-describedby={submit.blockedReason ? reasonId : undefined}
        >
          <SubmitGlyph icon={submit.icon} />
          {submit.pending && submit.pendingLabel ? submit.pendingLabel : submit.label}
        </Button>
      )}
    </>
  );
}

function SubmitGlyph({ icon: Icon }: { icon: LucideIcon | undefined }) {
  return Icon && <Icon aria-hidden="true" className="size-4" />;
}

/** Enter presses a form's first submit button. Before a choice that one is disabled, so Enter sends nothing. */
function NoSubmitOnEnter({ state }: { state: FormState | GroupState }) {
  if (state.kind !== 'ready' || !state.submit.choices) return null;
  return <Button type="submit" variant="ghost" hidden disabled />;
}

function submitForm(event: FormEvent<HTMLFormElement>, state: FormState, stale = false) {
  event.preventDefault();
  event.stopPropagation();
  if (state.kind !== 'ready' || stale) return;
  if (state.submit.pending || state.submit.disabled || state.submit.blockedReason) return;
  state.onSubmit(event);
}

/** What the last save answered and why the next one waits, right above the button they are about. */
function FormAnswer({
  state,
  reasonId,
  docked = false,
  region = false,
}: {
  state: Edit;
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

function HiddenValues({ values }: { values: Readonly<Record<string, string>> }) {
  return Object.entries(values).map(([name, value]) => (
    <input key={name} type="hidden" name={name} value={value} />
  ));
}

/** Read failures replace fields. Save failures keep the same form, its draft and its retry action. */
export function FormBody({ header, cancel, dialog, record, state }: Frame) {
  const reasonId = useId();
  const loading =
    state.kind === 'loading' ||
    (state.kind === 'notice' && state.loading) ||
    (state.kind === 'empty' && state.placeholder !== undefined);
  const read = state.kind === 'ready' ? state.stale : undefined;
  const post = state.kind === 'ready' ? state.post : undefined;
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
          className={cn(
            !docked && 'mt-7 border-t pt-4',
            !dialog && 'flex justify-end gap-2',
            record?.steps && 'flex-col md:flex-row md:flex-wrap',
          )}
        >
          <FormActions
            reasonId={reasonId}
            secondaryAction={record?.steps ?? dialog?.secondaryAction}
            // A dialog's footer becomes a row at sm, but form actions still stack until md.
            submitClass={
              dialog?.fullSubmit && dialog.secondaryAction ? 'sm:order-first md:order-last' : undefined
            }
            look={{ size: dialog && !dialog.fullSubmit ? 'dialog-action' : 'form-submit' }}
            state={state}
            inlineCancel={!!cancel}
            cancel={
              cancel === false
                ? undefined
                : (header?.back?.href ?? record?.back ?? dialog?.onCancel ?? cancel)
            }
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
      {...(post && { method: 'post', action: post.action, target: post.target })}
    >
      {post && <HiddenValues values={post.values} />}
      <NoSubmitOnEnter state={state} />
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
function GroupHeading({
  title,
  heading,
  description,
}: {
  title: string;
  heading: ReactElement | undefined;
  description: string | undefined;
}) {
  return (
    <div className="mb-3.5">
      <SectionTitle
        as="h2"
        className={cn('text-foreground', heading && 'flex-wrap gap-x-2.5 gap-y-1.5 wrap-anywhere')}
      >
        {heading ?? title}
      </SectionTitle>
      {description && <p className="mt-1 text-action text-muted-foreground">{description}</p>}
    </div>
  );
}

function groupSections(state: GroupState): readonly FormSection[] {
  if (state.kind === 'ready' || state.kind === 'loading') return state.sections;
  const region = state.kind === 'read' ? ({ kind: 'ready', content: state.content } as const) : state;
  return [{ fields: <RegionContent state={region} /> }];
}

/**
 * One form that saves on its own, with its answer and its button below its fields. Enter submits only
 * this form. `primary` fills its button, on a screen where no other one is filled.
 */
export function FormGroupBody({ primary, ...group }: FormGroupProps & { primary: boolean }) {
  const { title, heading, description, state, stale } = group;
  const reasonId = useId();
  const loading = state.kind === 'loading';
  const saving = state.kind === 'ready' || (state.kind === 'loading' && state.submit) ? state : undefined;
  const [first, ...rest] = groupSections(state);
  const content = (
    <>
      <div inert={loading}>
        <GroupHeading title={first?.title ?? title} heading={heading} description={description} />
        {/* Never `loading`: that would grey the titles, and the fields are placeholders by themselves. */}
        <SectionStack loading={false} sections={first ? [{ fields: first.fields }, ...rest] : []} />
      </div>
      {state.kind === 'ready' && <FormAnswer state={state} reasonId={reasonId} />}
      {saving && (
        <div
          data-slot="form-group-actions"
          className="mt-4 flex flex-col-reverse justify-end gap-2 md:flex-row md:flex-wrap"
        >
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
      <NoSubmitOnEnter state={state} />
      {content}
    </form>
  ) : (
    <div aria-busy={loading || undefined}>{content}</div>
  );
}

/** A small action inside a field's helper text, on a line of its own: a finger's height on the phone. */
export function FormTextAction({
  onClick,
  disabled,
  children,
}: Pick<ComponentProps<'button'>, 'onClick' | 'disabled' | 'children'>) {
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="flex px-0 text-xs"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}
