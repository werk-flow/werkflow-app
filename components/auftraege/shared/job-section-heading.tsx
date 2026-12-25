import type { LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { sectionTitleProps } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';

/**
 * The heading of `Section` (components/shared/section.tsx) for the job page: title, count and one quiet
 * step. `Section` itself would bring the field cold start one more script file, because the bundler keeps
 * it beside invoice code, and `lab.field.cold-start` has no room for a request.
 */
export function JobSectionHeading({
  title,
  count,
  refreshing = false,
  action,
  focusKey,
}: {
  title: string;
  /** Zero shows nothing: the empty state below says it in words. */
  count: number;
  /**
   * What reads again in the background. The sign covers the count and has no room of its own, so neither
   * the action nor the sections below move.
   */
  refreshing?: string | false;
  action?:
    | { label: string; icon: LucideIcon; onClick: () => void; pending?: boolean; disabled?: boolean }
    | undefined;
  /** Names the heading as the place focus goes to when the last entry below it is gone. */
  focusKey?: string;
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
      <span className="relative text-action tabular-nums text-muted-foreground">
        {count > 0 && <span className={refreshing ? 'invisible' : undefined}>{count}</span>}
        {refreshing && (
          <InlinePending active label={refreshing} className="absolute top-1/2 left-0 -translate-y-1/2" />
        )}
      </span>
      {action && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          pending={action.pending ?? false}
          disabled={action.disabled ?? false}
          onClick={action.onClick}
        >
          <action.icon aria-hidden />
          {action.label}
        </Button>
      )}
    </div>
  );
}
