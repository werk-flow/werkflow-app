'use client';

import { createContext, useContext, useLayoutEffect, useId, useState, type ReactNode } from 'react';

import { ErrorText } from '@/components/ui/error-text';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/**
 * The one label-plus-control stack. Before 2026-09-03 seventy-six files
 * hand-built it with three spellings, and the files that used a bare `div`
 * shipped labels glued to their inputs. `Field` owns the gap, the required
 * marker, the helper text, the error slot, and the ARIA wiring; `Input`,
 * `Textarea`, and the registry controls read the context so callers pass
 * nothing twice.
 *
 * A control also reports to its field: a typed `Input` (`kind`) the problem it
 * found when it was left, and a control with `maxLength` how many characters
 * remain once few do (werk-flow/werkflow-planning#923).
 */

interface FieldContextValue {
  controlId: string;
  labelId: string;
  requiredDescriptionId: string | undefined;
  describedBy: string | undefined;
  form: boolean;
  invalid: boolean;
  required: boolean;
  /** The problem a typed control found when it was left; the field's own `error` wins. */
  controlError: string | null;
  setControlError: (message: string | null) => void;
  setRemaining: (remaining: number | null) => void;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export function useFieldContext(): FieldContextValue | null {
  return useContext(FieldContext);
}

/** Limits below this are codes, such as a PLZ or a one-time code, and count no characters. */
const COUNTED_LIMIT = 20;

/**
 * Reports the characters left of a controlled text control's `maxLength` to
 * its field, once a fifth or less remains.
 */
export function useRemainingCharacters(value: unknown, maxLength: number | undefined): void {
  const setRemaining = useFieldContext()?.setRemaining;
  const remaining =
    typeof value === 'string' && maxLength !== undefined && maxLength >= COUNTED_LIMIT
      ? maxLength - value.length
      : null;
  const shown =
    remaining !== null && maxLength !== undefined && remaining <= maxLength / 5 ? remaining : null;
  // Before the paint, so the line never appears a frame late and moves what stands below.
  useLayoutEffect(() => {
    setRemaining?.(shown);
  }, [setRemaining, shown]);
  useLayoutEffect(() => () => setRemaining?.(null), [setRemaining]);
}

/** Frame shared by editable controls in the form layout. An invalid one is red at its edge and just inside it. */
export function formControlClass(
  disabled: boolean | undefined,
  invalid: React.AriaAttributes['aria-invalid'],
) {
  const wrong = invalid === true || invalid === 'true';
  return cn(
    'bg-card px-2.5 md:text-action',
    disabled ? 'border-border bg-muted text-muted-foreground' : !wrong && 'hover:border-muted-foreground',
    wrong && 'border-destructive ring-1 ring-inset ring-destructive',
  );
}

export interface FieldProps {
  /** `table` is a cell of `FieldTable`: the control keeps its look, and its error never widens the column. */
  density?: 'form' | 'table' | undefined;
  label: ReactNode;
  /** Control id. Generated when omitted; the control reads it from context. */
  htmlFor?: string;
  required?: boolean;
  /** Short helper text under the control, wired via `aria-describedby`. */
  description?: ReactNode;
  /** Field-level error, rendered as `ErrorText` and wired via `aria-describedby`. */
  error?: ReactNode;
  /** Visually hidden label (search fields with a placeholder that says it all). */
  hideLabel?: boolean;
  className?: string;
  children: ReactNode;
}

const OPTIONAL_SUFFIX = ' (optional)';

/** In a form, „(optional)“ steps back behind the label it follows. Its words stay in the accessible name. */
function formLabel(label: ReactNode): ReactNode {
  if (typeof label !== 'string' || !label.endsWith(OPTIONAL_SUFFIX)) return label;
  return (
    <>
      {label.slice(0, -OPTIONAL_SUFFIX.length)}
      <span className="font-normal text-muted-foreground">{OPTIONAL_SUFFIX}</span>
    </>
  );
}

function focusField(event: React.MouseEvent<HTMLLabelElement>) {
  const control = document.getElementById(event.currentTarget.htmlFor);
  // A group heading points at a radio for focus, but only its own option label should select it.
  if (control?.matches('[role="radiogroup"] input[type="radio"]')) event.preventDefault();
  control?.focus();
}

function fieldLayoutClass(density: FieldProps['density']): string {
  if (density === 'form') return 'min-w-0 self-start gap-1.5';
  return density === 'table' ? 'gap-1.5' : 'gap-2';
}

function fieldLabelClass(form: boolean, hideLabel: boolean): string {
  return cn(
    form && 'text-action leading-normal',
    // The label's 44 px target reaches into the gap above and under its own control, so its text keeps its place.
    form && !hideLabel && '-my-3.5 py-3.5',
    hideLabel && 'sr-only',
  );
}

export function Field({
  label,
  htmlFor,
  density,
  required = false,
  description,
  error,
  hideLabel = false,
  className,
  children,
}: FieldProps) {
  const form = density === 'form';
  const generatedId = useId();
  const [controlError, setControlError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const controlId = htmlFor ?? generatedId;
  const labelId = `${controlId}-label`;
  const requiredDescriptionId = required ? `${controlId}-required` : undefined;
  const helpClass = cn('text-xs text-muted-foreground', form && 'leading-normal');
  const descriptionId = description ? `${controlId}-description` : undefined;
  const shownError = error || controlError;
  const errorId = shownError ? `${controlId}-error` : undefined;
  const remainingId = remaining === null ? undefined : `${controlId}-remaining`;
  const describedBy = [errorId, descriptionId, remainingId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider
      value={{
        form,
        controlId,
        labelId,
        requiredDescriptionId,
        describedBy,
        invalid: Boolean(shownError),
        required,
        controlError,
        setControlError,
        setRemaining,
      }}
    >
      <div data-slot="field" className={cn('grid', fieldLayoutClass(density), className)}>
        <Label
          id={labelId}
          htmlFor={controlId}
          className={fieldLabelClass(form, hideLabel)}
          onClick={focusField}
        >
          <span>
            {form ? formLabel(label) : label}
            {required && (
              <span aria-hidden="true" className="text-muted-foreground">
                {' '}
                *
              </span>
            )}
          </span>
        </Label>
        {requiredDescriptionId && (
          <span id={requiredDescriptionId} className="sr-only">
            Pflichtfeld
          </span>
        )}
        {children}
        {description && (
          <p id={descriptionId} className={helpClass}>
            {description}
          </p>
        )}
        {remaining !== null && (
          <p id={remainingId} className={cn(helpClass, 'tabular-nums')}>
            {remaining > 0 ? `Noch ${remaining} Zeichen` : 'Zeichenlimit erreicht'}
          </p>
        )}
        <ErrorText id={errorId} field={!!density} className={cn(density === 'table' && 'w-0 min-w-full')}>
          {shownError}
        </ErrorText>
      </div>
    </FieldContext.Provider>
  );
}
