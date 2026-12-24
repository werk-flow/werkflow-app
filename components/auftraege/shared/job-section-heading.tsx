import type { LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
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
}: {
  title: string;
  /** Zero shows nothing: the empty state below says it in words. */
  count: number;
  action?:
    | { label: string; icon: LucideIcon; onClick: () => void; pending?: boolean; disabled?: boolean }
    | undefined;
}): ReactElement {
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-x-2.5">
      <SectionTitle as="h2" className="min-w-0 text-foreground">
        {title}
      </SectionTitle>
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
