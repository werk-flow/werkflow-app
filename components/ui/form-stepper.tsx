'use client';

import type { ClassValue } from 'clsx';
import type { ComponentProps, ReactElement } from 'react';
import { Minus, Plus, type LucideIcon } from 'lucide-react';

import { formControlClass } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { plainButtonClassName } from '@/components/ui/plain-button';
import { cn } from '@/lib/utils';

type Step = { label: string; onStep: () => void; disabled?: boolean };

/** The number's own input inside a `FormStepper`: as wide as its digits. */
export const FORM_STEPPER_INPUT_CLASS =
  'h-full bg-transparent text-base outline-none placeholder:text-muted-foreground field-sizing-content ml-1 max-w-40 text-right min-w-5 md:text-action';

/** One step of a number field, up or down. `look` sizes it for its frame. */
export function StepButton({
  icon: Icon,
  step,
  disabled = false,
  look,
  iconSize = 'size-4',
}: {
  icon: LucideIcon;
  step: Step;
  disabled?: boolean | undefined;
  look: ClassValue;
  iconSize?: string;
}) {
  return (
    <button
      type="button"
      onClick={step.onStep}
      disabled={disabled || step.disabled}
      aria-label={step.label}
      className={plainButtonClassName(
        cn(
          'flex shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:pointer-events-none',
          look,
        ),
        'surface',
      )}
    >
      <Icon className={iconSize} />
    </button>
  );
}

/** A number in a form field: one frame with the step down, the digits, their unit and the step up. */
export function FormStepper({
  decrease,
  increase,
  unit,
  disabled = false,
  invalid,
  className,
  children,
}: {
  decrease: Step;
  increase: Step;
  unit?: string | undefined;
  disabled?: boolean | undefined;
  invalid: ComponentProps<'input'>['aria-invalid'];
  className?: string | undefined;
  /** The input, in `FORM_STEPPER_INPUT_CLASS`. */
  children: ReactElement;
}): ReactElement {
  // A disabled field mutes the whole frame; at its limit only that step fades.
  const look = ['aspect-square h-full min-h-11 md:min-h-0', !disabled && 'disabled:opacity-50'];
  return (
    <div
      aria-invalid={invalid}
      className={cn(
        'flex w-full items-center rounded-md border border-input transition-[color,box-shadow] focus-field',
        FIELD_WORKER_TARGET_CLASS,
        formControlClass(disabled, invalid),
        'h-11 gap-0.5 px-0 font-bold text-base aria-invalid:border-destructive md:h-9',
        className,
      )}
    >
      <StepButton icon={Minus} step={decrease} disabled={disabled} look={look} />
      {children}
      {unit && <span className="mr-1 ml-0.5">{unit}</span>}
      <StepButton icon={Plus} step={increase} disabled={disabled} look={look} />
    </div>
  );
}
