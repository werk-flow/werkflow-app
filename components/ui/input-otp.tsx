'use client';

import * as React from 'react';
import { OTPInput, OTPInputContext } from 'input-otp';
import { MinusIcon } from 'lucide-react';

import { useFieldContext } from '@/components/ui/field';
import { cn } from '@/lib/utils';

type InputOTPProps = React.ComponentProps<typeof OTPInput> & {
  containerClassName?: string;
};

// Inside a `Field`, the id, describedby, invalid and required attributes come from the field context.
function InputOTP({ className, containerClassName, ...props }: InputOTPProps) {
  const field = useFieldContext();
  return (
    <OTPInput
      data-slot="input-otp"
      id={field?.controlId}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      aria-required={field?.required || undefined}
      // The invisible input reserves extra room for a password manager badge on focus.
      containerClassName={cn(
        'flex items-center gap-2 has-disabled:opacity-50',
        field?.form && 'w-fit max-w-full overflow-hidden',
        containerClassName,
      )}
      className={cn('disabled:cursor-not-allowed', className)}
      {...props}
    />
  );
}

function InputOTPGroup({
  sixDigits,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & { sixDigits?: boolean }) {
  return (
    <div
      data-slot="input-otp-group"
      className={cn('flex items-center', sixDigits && 'min-w-0 gap-1.5 md:gap-2.5', className)}
      {...props}
    >
      {sixDigits
        ? [0, 1, 2, 3, 4, 5].map((index) => <InputOTPSlot key={index} index={index} separate />)
        : children}
    </div>
  );
}

function InputOTPSlot({
  index,
  separate,
  className,
  ...props
}: React.ComponentProps<'div'> & {
  index: number;
  separate?: boolean;
}) {
  const field = useFieldContext();
  const inputOTPContext = React.useContext(OTPInputContext);
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        'focus-field border-input bg-background relative flex items-center justify-center text-sm transition-all data-[active=true]:z-10',
        separate
          ? 'size-11 rounded-md border tabular-nums md:size-12'
          : 'h-9 w-9 border-y border-r first:rounded-l-md first:border-l last:rounded-r-md',
        field?.invalid && 'border-destructive',
        separate && (field?.invalid ? 'ring-1 ring-inset ring-destructive' : 'hover:border-muted-foreground'),
        className,
      )}
      {...props}
    >
      {char}
      {hasFakeCaret ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="animate-caret-blink bg-foreground h-4 w-px duration-1000" />
        </div>
      ) : null}
    </div>
  );
}

function InputOTPSeparator({ ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="input-otp-separator" role="separator" {...props}>
      <MinusIcon />
    </div>
  );
}

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator };
