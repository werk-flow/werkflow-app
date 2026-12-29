import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** One fact of a record behind its sign. The words wrap beside the sign, never under it. */
export function FactLine({
  icon: Icon,
  compactIcon,
  name,
  className,
  children,
}: {
  icon: LucideIcon;
  compactIcon?: boolean;
  /** What the sign shows, for a screen reader. Leave it out where the words say it themselves. */
  name?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p className={cn('flex items-start gap-2 text-action', className)}>
      <Icon
        aria-hidden
        className={cn('mt-0.5 shrink-0 text-muted-foreground', compactIcon ? 'size-3.75' : 'size-4')}
      />
      <span className="min-w-0 wrap-anywhere">
        {name && <span className="sr-only">{name}: </span>}
        {children}
      </span>
    </p>
  );
}
