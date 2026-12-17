import type { ReactElement, ReactNode } from 'react';
import type { VariantProps } from 'class-variance-authority';

import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * A button that still loads. It renders the button's own classes around the
 * button's own content, unseen, so it has the button's size in every width.
 */
export function ButtonSkeleton({
  children,
  variant,
  size,
  className,
}: VariantProps<typeof buttonVariants> & {
  /** What the button holds: its icon and its words. */
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <Skeleton className={cn('flex w-fit max-w-full shrink-0', className)}>
      <span className={cn(buttonVariants({ variant, size }), 'invisible flex-1')}>{children}</span>
    </Skeleton>
  );
}
