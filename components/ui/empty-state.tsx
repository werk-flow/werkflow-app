import { CircleCheck, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** What every empty state says: what is empty, and why. */
type EmptyStateCopy = {
  /** „Noch keine …“ for an empty source, „Keine … gefunden“ for a search or filter without a match. */
  title: string;
  /** Why the list or region is empty, in one short sentence. */
  reason: string;
  className?: string;
};

/**
 * The next step, exactly one of four. Offer only what the viewer's role may
 * do; a role that cannot act gets the step in words.
 */
type EmptyStateNext =
  /** The step as a control: the create button or the link to where it happens. */
  | { action: ReactElement; nextStep?: never; onReset?: never; resetLabel?: never; done?: never }
  /** The step in words, where it happens elsewhere or belongs to another role. */
  | { nextStep: string; action?: never; onReset?: never; resetLabel?: never; done?: never }
  /** A search or filter matched nothing: the reset clears it, input and URL alike. */
  | {
      onReset: () => void;
      /** „Filter zurücksetzen“ by default; „Suche leeren“ where only a search narrows. */
      resetLabel?: string | undefined;
      action?: never;
      nextStep?: never;
      done?: never;
    }
  /** Empty because the work is done: nothing is missing, nothing is to do. */
  | { done: true; action?: never; nextStep?: never; onReset?: never; resetLabel?: never };

export type EmptyStateProps = EmptyStateCopy &
  EmptyStateNext &
  (
    | {
        /** The block where the rows of a list or page region would be. The default. */
        size?: 'region';
        icon?: LucideIcon;
      }
    | {
        /** One muted line inside a card section: no icon, no padding block. */
        size: 'compact';
        icon?: never;
      }
  );

const DEFAULT_RESET_LABEL = 'Filter zurücksetzen';

/** The compact line runs title and reason as one paragraph, so a title without its own stop gets one. */
function asSentence(title: string): string {
  return /[.!?…]$/u.test(title) ? title : `${title}.`;
}

/**
 * The one empty state of a list or page region (design canon, component
 * registry). It always says what is empty (`title`) and why (`reason`), and
 * then one next step: an `action` the role may take, a `nextStep` in words,
 * an `onReset` for a search or filter that matched nothing, or `done` for a
 * list that is empty because its work is done, such as Aufgaben.
 *
 * Two sizes: `region` (the default) is the block where the rows of a list or
 * page region would be; `compact` is one muted line for an empty list inside
 * a card section.
 */
export function EmptyState(props: EmptyStateProps): ReactElement {
  const words = props.nextStep ? `${props.reason} ${props.nextStep}` : props.reason;
  const resetLabel = props.resetLabel ?? DEFAULT_RESET_LABEL;
  if (props.size === 'compact')
    return (
      <p data-slot="empty-state" className={cn('text-sm text-muted-foreground', props.className)}>
        {asSentence(props.title)} {words}
        {props.action ? <> {props.action}</> : null}
        {props.onReset ? (
          <>
            {' '}
            <button
              type="button"
              data-slot="empty-state-reset"
              onClick={props.onReset}
              className="rounded-sm text-primary-text underline underline-offset-2 outline-none hover:text-primary-text-hover focus-visible:ring-2 focus-visible:ring-ring/50 active:text-primary-text-active"
            >
              {resetLabel}
            </button>
          </>
        ) : null}
      </p>
    );
  const Icon = props.icon ?? (props.done ? CircleCheck : undefined);
  return (
    <div
      data-slot="empty-state"
      className={cn('flex flex-col items-center justify-center px-4 py-12 text-center', props.className)}
    >
      {Icon && (
        <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-muted">
          <Icon className="size-6 text-muted-foreground" aria-hidden="true" />
        </div>
      )}
      <p className="text-base font-semibold">{props.title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{words}</p>
      {props.action && <div className="mt-4">{props.action}</div>}
      {props.onReset && (
        <div className="mt-4">
          <Button variant="outline" data-slot="empty-state-reset" onClick={props.onReset}>
            {resetLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
