'use client';

import type { LucideIcon } from 'lucide-react';
import { useId, useRef } from 'react';
import Link from 'next/link';
import type { ComponentProps, FormEvent, ReactElement, ReactNode } from 'react';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import type { StaleRegion } from '@/components/shared/stale-region';
import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { DOUBLE_TAP_MS } from '@/lib/ui/double-tap';
import { cn } from '@/lib/utils';

export { FormPair } from './form-pair';

/** The way out of the page: back to its parent, or the routes of its area (`AreaNav`). */
export type Header = { title: string; description?: string } & (
  | { back: { label: string; href: string }; nav?: never }
  | { nav: ReactElement; back?: never }
);
export type EmbeddedFormState = FormState & { stale?: never };
type Frame =
  | { header: Header; cancel?: false; dialog?: never; state: FormState }
  | { header?: never; dialog?: never; cancel?: () => void; state: EmbeddedFormState }
  | {
      header?: never;
      cancel?: never;
      dialog: {
        onCancel?: () => void;
        tabs?: ReactElement | undefined;
        fullSubmit?: boolean;
        secondaryAction?: ReactElement | undefined;
      };
      state: EmbeddedFormState;
    };
type FormSection = { title?: string; fields: ReactElement };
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
type SubmitChoice = { label: string; value: string; selected?: boolean };
/** The form ends in a choice: outlined buttons, each sending its own value. Enter sends none of them. */
type ChoiceSubmit = {
  /** Names the buttons as a group. */
  label: string;
  /** The form field that carries the pressed button's value. */
  name: string;
  choices: readonly [SubmitChoice, ...SubmitChoice[]];
  pending: boolean;
  /** The value being sent: its button is busy, the others wait. */
  pendingValue: string | null;
  disabled?: never;
  blockedReason?: never;
};
type Edit = {
  kind: 'ready';
  sections: readonly FormSection[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submit: SingleSubmit | ChoiceSubmit;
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
  return <SectionStack loading={state.kind === 'loading'} sections={state.sections} />;
}

function SectionStack({ sections, loading }: { sections: readonly FormSection[]; loading: boolean }) {
  return (
    <div className="grid grid-cols-1">
      {sections.map(({ title, fields }, index) => {
        const content = <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{fields}</div>;
        return (
          <Section
            density="form"
            key={title ?? index}
            {...(title && { title })}
            state={loading ? { kind: 'loading', skeleton: content } : { kind: 'ready', content }}
          />
        );
      })}
    </div>
  );
}

/** A save beside the page's filled one: outlined, at the size of an ordinary button. */
const OUTLINED = { variant: 'outline', size: 'default', className: BUTTON_WIDTH['form-submit'] } as const;

/** WebKit counts both taps as single clicks. Track touches on the button across the change of action. */
function useConfirmationClick(state: Edit | Loading) {
  const tap = useRef({ last: -Infinity, repeat: false });
  if (state.kind !== 'ready' || state.submit.choices) return;
  const { requiresSeparateClick } = state.submit;
  if (requiresSeparateClick === undefined) return;
  return {
    onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
      const touch = event.pointerType === 'touch';
      tap.current.repeat = touch && event.timeStamp - tap.current.last < DOUBLE_TAP_MS;
      tap.current.last = touch ? event.timeStamp : -Infinity;
    },
    onClick(event: React.MouseEvent<HTMLButtonElement>) {
      if (event.detail === 0) return;
      if (requiresSeparateClick && (event.detail > 1 || tap.current.repeat)) event.preventDefault();
      tap.current.repeat = false;
    },
  };
}

function FormActions({
  look,
  state,
  cancel,
  inlineCancel,
  secondaryAction,
  reasonId,
}: {
  reasonId: string;
  secondaryAction?: ReactElement | undefined;
  look: { size: 'form-submit' | 'dialog-action' } | typeof OUTLINED;
  state: Edit | Loading;
  cancel?: string | (() => void) | undefined;
  inlineCancel?: boolean;
}) {
  const confirmation = useConfirmationClick(state);
  const cancelSize = inlineCancel ? '' : 'max-md:hidden';
  if (state.kind === 'loading') {
    return (
      <>
        {cancel && (
          <ButtonSkeleton variant="ghost" className={cancelSize}>
            Abbrechen
          </ButtonSkeleton>
        )}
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
          // The footer becomes a row at sm, but form actions still stack until md.
          className={
            inlineCancel
              ? 'shrink px-3'
              : secondaryAction && look.size === 'form-submit'
                ? 'sm:order-first md:order-last'
                : undefined
          }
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

/** Makes room for the spinner and its gap, so a pressed choice keeps its width and no button wraps. */
const PENDING_CHOICE_PADDING = { paddingInline: 'var(--spacing)' };

/** Equal widths side by side, one below the other on the phone. */
function ChoiceButtons({
  submit,
  look,
}: {
  submit: ChoiceSubmit;
  look: ComponentProps<typeof FormActions>['look'];
}) {
  const { choices } = submit;
  const variable = choices.some((choice) => choice.selected !== undefined);
  return (
    <div
      role="group"
      aria-label={submit.label}
      className={cn(
        'grid gap-2',
        choices.length > 1 && (choices.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'),
        variable && '-mx-1 min-w-0 max-h-48 overflow-y-auto p-1',
      )}
    >
      {choices.map(({ label, value, selected }) => {
        const pressedPending = submit.pending && submit.pendingValue === value;
        return (
          <Button
            key={value}
            type="submit"
            name={submit.name}
            value={value}
            {...look}
            size={variable ? 'choice' : look.size}
            aria-pressed={selected}
            variant={selected ? 'selected' : 'outline'}
            style={pressedPending ? PENDING_CHOICE_PADDING : undefined}
            pending={pressedPending}
            disabled={submit.pending}
          >
            {variable ? <span className="min-w-0 wrap-anywhere">{label}</span> : label}
          </Button>
        );
      })}
    </div>
  );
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
          className={cn(!docked && 'mt-7 border-t pt-4', !dialog && 'flex justify-end gap-2')}
        >
          <FormActions
            reasonId={reasonId}
            secondaryAction={dialog?.secondaryAction}
            look={{ size: dialog && !dialog.fullSubmit ? 'dialog-action' : 'form-submit' }}
            state={state}
            inlineCancel={!!cancel}
            cancel={cancel === false ? undefined : (header?.back?.href ?? dialog?.onCancel ?? cancel)}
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
  const { title, description, state, stale } = group;
  const reasonId = useId();
  const loading = state.kind === 'loading';
  const saving = state.kind === 'ready' || (state.kind === 'loading' && state.submit) ? state : undefined;
  const [first, ...rest] = groupSections(state);
  const content = (
    <>
      <div inert={loading}>
        <GroupHeading title={first?.title ?? title} description={description} />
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
