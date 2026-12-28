import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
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
  EmptyStateNext & {
    /**
     * `region`, the default, is the block where the rows of a list or page region would be; `compact`
     * one paragraph inside a card section.
     */
    size?: 'region' | 'compact';
  };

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
 * It starts at the left edge, where the rows would. Its button is an
 * `outline` one: the view's filled button stays the page's own.
 */
export function EmptyState(props: EmptyStateProps): ReactElement {
  const words = props.nextStep ? `${props.reason} ${props.nextStep}` : props.reason;
  const resetLabel = props.resetLabel ?? DEFAULT_RESET_LABEL;
  if (props.size === 'compact')
    return (
      <p data-slot="empty-state" className={cn('text-action text-muted-foreground', props.className)}>
        <span className="font-medium text-foreground">{asSentence(props.title)}</span> {words}
        {props.action ? <> {props.action}</> : null}
        {props.onReset ? (
          <>
            {' '}
            <button
              type="button"
              data-slot="empty-state-reset"
              onClick={props.onReset}
              className={cn(
                'rounded-sm text-primary-text underline underline-offset-2 focus-control press-link',
                PRESS_FEEDBACK_CLASS,
              )}
            >
              {resetLabel}
            </button>
          </>
        ) : null}
      </p>
    );
  return (
    <div
      data-slot="empty-state"
      className={cn('flex flex-col items-start gap-1.5 py-4 wrap-anywhere', props.className)}
    >
      <p className="text-sm font-semibold">{props.title}</p>
      <p className="max-w-md text-action text-muted-foreground">{words}</p>
      {props.action && <div className="mt-1.5">{props.action}</div>}
      {props.onReset && (
        <Button variant="outline" data-slot="empty-state-reset" className="mt-1.5" onClick={props.onReset}>
          {resetLabel}
        </Button>
      )}
    </div>
  );
}
