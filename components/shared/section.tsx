import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { EmptyState, type EmptyStateProps } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type RegionState =
  | { kind: 'ready'; content: ReactNode }
  | { kind: 'loading'; skeleton?: ReactElement }
  | { kind: 'empty'; empty: EmptyStateProps }
  | { kind: 'failed'; message: string; detail?: string; retry?: () => void | Promise<unknown> };

/** A read keeps its frame and replaces only the region it owns. */
export function RegionContent({ state }: { state: RegionState }) {
  switch (state.kind) {
    case 'ready':
      return state.content;
    case 'empty':
      return <EmptyState {...state.empty} />;
    case 'failed':
      return state.retry ? (
        <SectionError title={state.message} onRetry={state.retry}>
          {state.detail}
        </SectionError>
      ) : (
        <RegionLoadError title={state.message}>{state.detail}</RegionLoadError>
      );
    case 'loading':
      return state.skeleton ?? <Skeleton className="h-5 w-3/4" />;
  }
}

type SectionAction = {
  label: string;
  icon: LucideIcon;
  /** The accessible name, where the label alone names several buttons on the page. It contains the label. */
  name?: string;
  /** Outlined where it stands above outlined row buttons; a quiet button otherwise. */
  outline?: true;
} & (
  | { href: string }
  | {
      onClick: () => void;
      pending?: boolean;
      disabled?: boolean;
      /** Finds the focus again on the control that takes this one's place (components/ui/return-focus.ts). */
      focusKey?: string;
    }
  /** Its place beside a real heading while the page loads. */
  | { loading: true }
);

/** One step at the heading's right end. The view's filled button stays the page's own. */
function HeadingAction({ action, loading }: { action: SectionAction; loading: boolean }) {
  const look = { variant: action.outline ? 'outline' : 'ghost', size: 'sm' } as const;
  const words = (
    <>
      <action.icon aria-hidden />
      {action.label}
    </>
  );
  if (loading || 'loading' in action) return <ButtonSkeleton {...look}>{words}</ButtonSkeleton>;
  if ('href' in action)
    return (
      <Button {...look} asChild>
        <Link href={action.href} aria-label={action.name}>
          {words}
        </Link>
      </Button>
    );
  return (
    <Button
      {...look}
      type="button"
      aria-label={action.name}
      data-focus-key={action.focusKey}
      pending={action.pending ?? false}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      {words}
    </Button>
  );
}

function HeadingIcon({ icon: Icon, loading }: { icon: LucideIcon; loading: boolean }) {
  return (
    <Icon
      aria-hidden
      className={cn(
        'relative top-0.5 size-4 shrink-0 text-muted-foreground max-md:hidden',
        loading && 'invisible',
      )}
    />
  );
}

function HeadingNote({ note, loading }: { note: string; loading: boolean }) {
  if (!loading) return <p className="text-action text-muted-foreground">{note}</p>;
  return (
    <Skeleton className="w-fit text-action">
      <span className="invisible">{note}</span>
    </Skeleton>
  );
}

type SectionHeading = {
  title: string;
  /** What the title names, where the sections of a page are things of one kind. The phone keeps the room for the action. */
  icon?: LucideIcon;
  /**
   * A number, or a count in words („3 Einsätze“, „2 von 4“). Null reserves room for a short one while it is
   * unknown; pass a count that is already known while the content loads.
   */
  count?: number | string | null;
  /** Read the note first. Phones stack the action below it, with room for a numeric count beside the title. */
  action?: SectionAction & { afterNote?: true };
  /** Several steps of equal weight in place of the one `action`. */
  actions?: readonly SectionAction[] | undefined;
  /** One muted sentence under the title. */
  note?: string;
};

type SectionProps = {
  density?: 'regular' | 'compact' | 'fact' | 'form';
  state: RegionState;
} & (
  | SectionHeading
  | { title?: never; icon?: never; count?: number; action?: never; actions?: never; note?: never }
);

/** A flat group of related information. A list can use its result count as the heading. */
export function Section({
  title,
  icon: Icon,
  count,
  action,
  actions,
  note,
  density = 'regular',
  state,
}: SectionProps) {
  const form = density === 'form';
  const fact = density === 'fact';
  const loading = state.kind === 'loading';
  const guidance = note && <HeadingNote note={note} loading={loading} />;
  const noteFirst = action?.afterNote && Boolean(note);
  const heading = title && (
    <SectionTitle
      as="h2"
      fact={fact}
      className={cn('min-w-0 text-foreground', Icon && 'items-baseline')}
      icon={Icon && <HeadingIcon icon={Icon} loading={loading} />}
    >
      {loading ? <span className="invisible">{title}</span> : title}
    </SectionTitle>
  );
  return (
    <section data-pattern="section" aria-label={title} className={cn('min-w-0', form && 'not-first:mt-7.5')}>
      {(title || count !== undefined) && (
        <div
          data-pattern-region="heading"
          className={cn(!form && (density === 'regular' ? 'mb-2.5' : 'mb-1'))}
        >
          {/* Where the action does not fit beside the title and the count, it takes a row of its own. An outline
              shows its edge, so it keeps a distance there. */}
          <div
            className={cn(
              'flex flex-wrap items-center gap-x-2.5',
              noteFirst ? 'justify-between' : (action?.outline || actions) && 'gap-y-2',
              form && 'mb-3.5',
            )}
          >
            <div className="flex min-w-0 items-baseline gap-2.5 wrap-anywhere">
              {/* The real heading, unseen: the placeholder is as wide and high as the title, wraps included. */}
              {loading && heading ? <Skeleton className="min-w-0">{heading}</Skeleton> : heading}
              {count === null ? (
                <Skeleton className={cn(noteFirst ? 'w-4' : 'w-12', 'shrink-0 text-action')}>
                  <span className="invisible">0</span>
                </Skeleton>
              ) : (
                count !== undefined && (
                  <span className="shrink-0 text-action tabular-nums text-muted-foreground">{count}</span>
                )
              )}
            </div>
            {noteFirst && <div className="mt-1 w-full md:order-last md:mt-0">{guidance}</div>}
            {action && (
              <div className={noteFirst ? 'mt-1.5 shrink-0 md:mt-0' : 'ml-auto shrink-0'}>
                <HeadingAction action={action} loading={loading} />
              </div>
            )}
            {actions && (
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                {actions.map((item) => (
                  <HeadingAction key={item.label} action={item} loading={loading} />
                ))}
              </div>
            )}
          </div>
          {!noteFirst && guidance}
        </div>
      )}
      <div data-pattern-region="content">
        <RegionContent state={state} />
      </div>
    </section>
  );
}
