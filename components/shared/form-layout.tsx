'use client';

import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import Link from 'next/link';
import type { ComponentProps, FormEvent, ReactElement, ReactNode } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** The way out of the page: back to its parent, or the routes of its area (`AreaNav`). */
type Header = { title: string; description?: string } & (
  | { back: { label: string; href: string }; nav?: never }
  | { nav: ReactElement; back?: never }
);
export type EmbeddedFormState = FormState & { stale?: never };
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
type GroupState =
  /** `secondary` is a step's way back, before its submit. Its placeholder takes the same label. */
  | (Edit & { stale?: never; secondary?: { label: string; onClick: () => void } })
  | (Loading & { secondary?: { label: string } })
  /** For a role that only reads: no button follows. */
  | (Omit<Loading, 'submit'> & { submit?: never; secondary?: never })
  /** Facts, a list, values without edit rights or a button that acts on its own. It takes no form around it. */
  | { kind: 'read'; content: ReactNode }
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;
type FormGroupProps<Id extends string = string> = {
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

function FormActions({
  look,
  state,
  cancel,
  reasonId,
}: {
  reasonId: string;
  look: { size: 'form-submit' | 'dialog-action' } | typeof OUTLINED;
  state: Edit | Loading;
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
        <ButtonSkeleton {...look}>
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
      <Button
        type="submit"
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

function submitForm(event: FormEvent<HTMLFormElement>, state: FormState, stale = false) {
  event.preventDefault();
  event.stopPropagation();
  if (state.kind !== 'ready' || stale || state.submit.pending || state.submit.blockedReason) return;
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

const ACTION_LINE = 'mt-7 border-t pt-4';
/** Two columns share 880 px, as in the form dialog. Inline: a class for this one place would ship to every page. */
const AREA_COLUMN = { maxWidth: 'calc(var(--spacing) * 220)' };

function FormPage({ header, children }: { header: Header; children: ReactNode }) {
  return (
    <PageShell pattern="form">
      <PageHeader
        // Without a way back the title starts the line, as on a list.
        pattern={header.back ? 'form' : 'list-page'}
        {...(header.back ? { breadcrumbs: [header.back] } : { nav: header.nav })}
        title={header.title}
        subtitle={header.description}
      />
      <PageBody className="md:px-8 2xl:px-10">
        {header.back ? (
          <div className="max-w-4xl">{children}</div>
        ) : (
          <div style={AREA_COLUMN}>{children}</div>
        )}
      </PageBody>
    </PageShell>
  );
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
      {state.kind === 'ready' && <FormAnswer state={state} reasonId={reasonId} docked={docked} region />}
      {(state.kind === 'ready' || state.kind === 'loading') && (
        <Actions
          data-pattern-region="actions"
          className={cn(!docked && ACTION_LINE, !dialog && 'flex justify-end gap-2')}
        >
          <FormActions
            reasonId={reasonId}
            look={{ size: dialog && !dialog.fullSubmit ? 'dialog-action' : 'form-submit' }}
            state={state}
            cancel={cancel === false ? undefined : (header?.back?.href ?? dialog?.onCancel)}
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
      onSubmit={(event) => submitForm(event, state, read?.stale)}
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
  // As JSX, so the dialog check (`lib/ui/dialog-discovery.ts`) follows a dialog to the form it owns.
  if (!header) return <>{form}</>;
  return <FormPage header={header}>{read ? <StaleRegion {...read}>{form}</StaleRegion> : form}</FormPage>;
}

/** The group's title and description head its first section in every state, so they keep their place. */
function groupSections({ title, description, state }: FormGroupProps): readonly FormSection[] {
  const [first, ...rest] =
    state.kind === 'ready' || state.kind === 'loading'
      ? state.sections
      : [
          {
            fields: (
              <RegionContent
                state={state.kind === 'read' ? { kind: 'ready', content: state.content } : state}
              />
            ),
          },
        ];
  const fields = (
    <>
      {description &&
        (state.kind === 'loading' ? (
          <Skeleton className="text-action">
            <span className="invisible">{description}</span>
          </Skeleton>
        ) : (
          <p className="text-action text-muted-foreground">{description}</p>
        ))}
      {first?.fields}
    </>
  );
  return [{ title: first?.title ?? title, fields }, ...rest];
}

/**
 * One form that saves on its own, with its answer and its button below its fields. Enter submits only
 * this form. `primary` fills its button, on a screen where no other one is filled.
 */
function FormGroup({ primary = false, ...group }: FormGroupProps & { primary?: boolean }) {
  const { id, title, state, stale } = group;
  const reasonId = useId();
  const loading = state.kind === 'loading';
  const saving = state.kind === 'ready' || (state.kind === 'loading' && state.submit) ? state : undefined;
  const content = (
    <>
      <div inert={loading}>
        <SectionStack loading={loading} sections={groupSections(group)} />
      </div>
      {state.kind === 'ready' && <FormAnswer state={state} reasonId={reasonId} />}
      {saving && (
        <div className={cn(ACTION_LINE, 'flex flex-wrap justify-end gap-2')}>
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
  const body =
    state.kind === 'ready' ? (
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
  return (
    <div id={id} data-slot="form-group" className="min-w-0 not-first:mt-7.5">
      {stale ? <StaleRegion {...stale}>{body}</StaleRegion> : body}
    </div>
  );
}

/**
 * A page of forms that save on their own, one below the other. `primary` names the form a visitor comes
 * for: it alone has the filled button, and without it the page has none.
 */
export function FormGroupsLayout<const Id extends string>({
  header,
  groups,
  primary,
}: {
  header: Header;
  groups: readonly FormGroupProps<Id>[];
  primary?: NoInfer<Id>;
}) {
  return (
    <FormPage header={header}>
      <div data-pattern-region="fields">
        {groups.map((group) => (
          <FormGroup key={group.id} {...group} primary={group.id === primary} />
        ))}
      </div>
    </FormPage>
  );
}
