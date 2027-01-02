import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { sectionTitleProps } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';

/**
 * The heading of `Section` (components/shared/section.tsx) for the job page: title, count, one quiet
 * step and a note. `Section` itself would bring the field cold start one more script file, because the
 * bundler keeps it beside invoice code, and `lab.field.cold-start` has no room for a request.
 */
export function jobSectionHeading({
  title,
  count,
  refreshing = false,
  action,
  focusKey,
  note,
  children,
}: {
  title: string;
  /** A number, or a count in words („2 von 4“). Zero shows nothing: the empty state below says it in words. */
  count: number | string;
  /**
   * What reads again in the background. The sign's negative margin is its width and one gap, so it takes
   * no room: neither the action nor the sections below move. Where it reaches the action, a tap goes
   * through it.
   */
  refreshing?: string | false;
  action?:
    | {
        label: string;
        icon: LucideIcon;
        onClick: () => void;
        pending?: boolean;
        disabled?: boolean;
        intent?: Pick<ComponentProps<typeof Button>, 'onPointerMove' | 'onPointerDown' | 'onFocus'>;
      }
    | undefined;
  /** Names the heading as the place focus goes to when the last entry below it is gone. */
  focusKey?: string;
  /** One muted sentence under the title. */
  note?: string | null;
  /** Further quiet steps of the office, before the one step. */
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-x-2.5">
      <h2
        tabIndex={focusKey ? -1 : undefined}
        data-focus-key={focusKey}
        {...sectionTitleProps('focus-control min-w-0 text-foreground')}
      >
        {title}
      </h2>
      {/* It takes the line's free space, so steps that wrap below start at the text's edge. */}
      <span className="mr-auto flex items-center gap-x-2.5 text-action tabular-nums text-muted-foreground">
        {count || null}
        {refreshing && <InlinePending active label={refreshing} className="pointer-events-none -mr-6.5" />}
      </span>
      {(action || children) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {children}
          {action && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              flushStart
              pending={action.pending ?? false}
              disabled={action.disabled ?? false}
              {...action.intent}
              onClick={action.onClick}
            >
              <action.icon aria-hidden />
              {action.label}
            </Button>
          )}
        </div>
      )}
      {note && <p className="w-full text-action text-muted-foreground">{note}</p>}
    </div>
  );
}
