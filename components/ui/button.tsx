import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[color,background-color,border-color,box-shadow] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-control aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
    PRESS_FEEDBACK_CLASS,
    FIELD_WORKER_TARGET_CLASS,
  ],
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90 press-primary',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive-hover press-destructive',
        outline:
          'border bg-background hover:bg-accent hover:text-accent-foreground press-outline dark:bg-input/30 dark:border-input dark:hover:bg-input/50',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80 press-secondary',
        ghost: 'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        link: 'text-primary-text underline-offset-4 hover:underline hover:text-primary-text-hover press-link',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
        /** A square that holds text, such as a calendar day; an icon takes an `icon` size and its label. */
        cell: 'size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

type IconSize = 'icon' | 'icon-sm' | 'icon-lg';

type ButtonProps = Omit<React.ComponentProps<'button'>, 'aria-label'> &
  Omit<VariantProps<typeof buttonVariants>, 'size'> & {
    asChild?: boolean;
    /**
     * A running action: the button is busy (`aria-busy`) and disabled at
     * once, and a spinner takes the place of its leading icon, so an icon
     * button keeps its size. The spinner shows after a second (the wait
     * ladder in lib/ui/wait-ladder.ts).
     */
    pending?: boolean;
  } & (
    | {
        /** An icon-only button (eslint-rules/ui-rules.mjs refuses one in another size). */
        size: IconSize;
        /** German name: the accessible name and, unless `title` says more, the desktop tooltip. */
        label: string;
        'aria-label'?: never;
      }
    | {
        size?: Exclude<VariantProps<typeof buttonVariants>['size'], IconSize>;
        label?: never;
        'aria-label'?: string | undefined;
      }
  );

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      label,
      title,
      asChild = false,
      pending = false,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';
    // A slotted child renders its own content, so it cannot take the spinner.
    const busy = pending && !asChild;

    return (
      <Comp
        data-slot="button"
        className={cn(
          buttonVariants({ variant, size, className }),
          busy && '[&>svg:not([data-slot=spinner])]:hidden',
        )}
        ref={ref}
        disabled={disabled || busy || undefined}
        aria-busy={busy || undefined}
        aria-label={label}
        title={title ?? label}
        {...props}
      >
        {busy ? (
          <>
            <Spinner />
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
