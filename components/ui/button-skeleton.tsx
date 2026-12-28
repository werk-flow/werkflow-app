import type { ReactElement, ReactNode } from 'react';
import type { VariantProps } from 'class-variance-authority';

import { BUTTON_VARIANTS, BUTTON_WIDTH, buttonVariants } from '@/components/ui/button';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type ButtonSkeletonProps = VariantProps<typeof buttonVariants> & {
  /** What the button holds: its icon and its words. */
  children: ReactNode;
  className?: string;
  /** Sizing overrides from the ready button belong on the element that measures its content. */
  buttonClassName?: string;
};

/**
 * A button that still loads. It renders the button's own classes around the
 * button's own content, unseen, so it has the button's size in every width.
 */
export function ButtonSkeleton(props: ButtonSkeletonProps): ReactElement {
  return buttonSkeleton(props);
}

/** Static button markup for repeated controls in a loading view. */
export function buttonSkeleton({
  children,
  variant,
  size,
  shape,
  className,
  buttonClassName,
}: ButtonSkeletonProps): ReactElement {
  return (
    <div
      {...skeletonProps(
        cn(
          'flex w-fit max-w-full shrink-0',
          shape && BUTTON_VARIANTS.shape[shape],
          (size === 'form-submit' || size === 'dialog-action') && BUTTON_WIDTH[size],
          className,
        ),
      )}
    >
      <span className={cn(buttonVariants({ variant, size, shape }), buttonClassName, 'invisible flex-1')}>
        {children}
      </span>
    </div>
  );
}

/**
 * An icon button that still loads: the `icon` size's square, without the
 * button inside it. Rows repeat it, and the whole button would add its classes
 * and its icon to the page once per row.
 */
export function IconButtonSkeleton({ className }: { className?: string }): ReactElement {
  return <Skeleton className={cn(BUTTON_VARIANTS.size.icon, 'shrink-0', className)} />;
}
