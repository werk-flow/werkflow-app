import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

/** A button's words. A placeholder that stands in for a button takes them too, so it is as wide as the button. */
export const BUTTON_TEXT_CLASS = 'text-action font-semibold';

const BUTTON_PADDING = 'px-4 py-2 has-[>svg]:px-3';
/** 44 px on the phone, 36 px from the tablet on, as the mockups draw every bedienbar button. */
const DEFAULT_BUTTON_SIZE = `h-11 md:h-9 ${BUTTON_PADDING}`;
export const BUTTON_WIDTH = {
  'form-submit': 'max-md:w-full',
  'dialog-action': 'w-full sm:w-auto',
} as const;

export const BUTTON_VARIANTS = {
  variant: {
    default: 'bg-primary text-primary-foreground hover:bg-primary-hover press-primary',
    destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive-hover press-destructive',
    outline: 'border bg-background hover:underline',
    /** A toggle that is on, or the chosen one of several buttons. */
    selected: 'bg-accent text-accent-foreground',
    ghost: 'hover:underline',
    link: 'text-primary-text underline-offset-4 hover:underline press-link',
  },
  size: {
    default: DEFAULT_BUTTON_SIZE,
    'form-submit': `${DEFAULT_BUTTON_SIZE} max-md:h-13 ${BUTTON_WIDTH['form-submit']}`,
    'dialog-action': `${BUTTON_PADDING} h-11 sm:h-9 ${BUTTON_WIDTH['dialog-action']}`,
    /** 44 px on the phone, a finger's target; 30 px from the tablet on, the mockups' compact row button. */
    sm: 'h-11 md:h-7.5 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
    lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
    /** A square icon button: 44 px on the phone, 36 px from the tablet on. */
    icon: 'size-11 md:size-9',
    /** A suggested answer can run to a second line. */
    choice: 'min-h-11 max-w-full px-4 py-1.5 text-left whitespace-normal md:min-h-9',
    /** A square that holds text, such as a calendar day; an icon takes an `icon` size and its label. */
    cell: 'size-9',
    /** 44 px at every width: the clock's controls and its dialogs' fields, which the owner keeps as they are. */
    touch: `h-11 ${BUTTON_PADDING}`,
    /** A row in the clock's list of next actions: at least 48 px, its words may wrap. */
    'list-action': `min-h-12 ${BUTTON_PADDING} text-base whitespace-normal`,
    /** The round clock button that floats over the phone's footer: 56 px. */
    'icon-float': 'size-14 rounded-full',
    /** A choice tile with its icon above its words: at least 64 px. */
    tile: `min-h-16 flex-col gap-1.5 ${BUTTON_PADDING}`,
    /** A control inside a dense cell, such as a month day's „+N mehr“: 44 px on the phone, 24 px from the tablet on. */
    inline: 'h-11 md:h-6 px-1.5 text-xs',
    /** The sidebar's search field: 32 px, as the navigation mockup draws it. */
    nav: 'h-8 px-2 has-[>svg]:px-2',
  },
  shape: {
    default: '',
    'round-on-phone': 'max-md:rounded-full',
    /** A link to a record under a WerkFlow KI answer („Quellen“), round as the KI mockup draws it. */
    round: 'rounded-full',
  },
} as const;

const buttonVariants = cva(
  [
    BUTTON_TEXT_CLASS,
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md btn transition disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-control aria-invalid:border-destructive",
    PRESS_FEEDBACK_CLASS,
    FIELD_WORKER_TARGET_CLASS,
  ],
  {
    variants: BUTTON_VARIANTS,
    compoundVariants: [
      {
        variant: ['outline', 'ghost'],
        size: 'icon',
        className: 'hover:bg-muted',
      },
    ],
    defaultVariants: {
      variant: 'default',
      size: 'default',
      shape: 'default',
    },
  },
);

type IconSize = Extract<keyof typeof BUTTON_VARIANTS.size, `icon${string}`>;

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
    /**
     * For a `ghost` or `link` button of size `sm` that stands below text, or wraps there: its words
     * start at the text's edge, and its press area keeps its size. At the right end of a row nothing moves.
     */
    flushStart?: boolean;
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
      shape,
      label,
      title,
      asChild = false,
      pending = false,
      flushStart = false,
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
          buttonVariants({ variant, size, shape, className }),
          flushStart && '-ml-3 has-[>svg]:-ml-2.5',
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
