import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import { ListRow } from '@/components/ui/list-row';

/** As wide as a page of forms. Inline: a class for this one place would ship to every page. */
const FORM_COLUMN = { maxWidth: 'calc(var(--spacing) * 220)' };

/** Holds the forms of a tab to a readable width, while its lists use the whole one. */
export function ManagementFormColumn({ children }: { children: ReactNode }) {
  return <div style={FORM_COLUMN}>{children}</div>;
}

type ManagementRowProps = Omit<ComponentProps<typeof ListRow>, 'variant' | 'title'> & {
  icon: LucideIcon;
  /** The name with its details. All of it wraps, because nothing else shows it in full. */
  title: ReactNode;
  /** Beside the title, below it on phones. */
  actions?: ReactNode;
};

/** One team or one entry of the management tabs. Anything that belongs to it follows below. */
export function ManagementRow({ icon: Icon, title, actions, children, ...row }: ManagementRowProps) {
  return (
    <ListRow variant="result" {...row}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1 wrap-anywhere">{title}</div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-1 pl-3 sm:pl-0">{actions}</div>}
      </div>
      {children}
    </ListRow>
  );
}
