import type { ReactNode } from 'react';

import { Skeleton } from '@/components/ui/skeleton';

/** A settings group's values to read, side by side from `md` on. */
export function SettingsFacts({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-1 gap-4 sm:gap-x-6 md:grid-cols-2">{children}</dl>;
}

/** One value below its label. Without a value it is still loading. */
export function SettingsFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-action font-medium">{label}</dt>
      <dd className="text-action tabular-nums wrap-anywhere">
        {typeof children === 'string' || typeof children === 'number' ? (
          <span className="text-muted-foreground">{children}</span>
        ) : (
          (children ?? <Skeleton className="h-5 w-32" />)
        )}
      </dd>
    </div>
  );
}
