import type { LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { sectionTitleProps } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';

/**
 * The heading of `Section` (components/shared/section.tsx) for the job page: title, count and one quiet
 * step. `Section` itself would bring the field cold start one more script file, because the bundler keeps
 * it beside invoice code, and `lab.field.cold-start` has no room for a request.
 */
export function JobSectionHeading({
  title,
  count,
  action,
  focusKey,
}: {
  title: string;
  /** Zero shows nothing: the empty state below says it in words. */
  count: number;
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
      {count > 0 && <span className="text-action tabular-nums text-muted-foreground">{count}</span>}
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
