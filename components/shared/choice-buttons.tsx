import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type SubmitChoice = { label: string; value: string; selected?: boolean };
/** The form ends in a choice: outlined buttons, each sending its own value. Enter sends none of them. */
export type ChoiceSubmit = {
  /** Names the buttons as a group. */
  label: string;
  /** The form field that carries the pressed button's value. */
  name: string;
  choices: readonly [SubmitChoice, ...SubmitChoice[]];
  pending: boolean;
  /** The value being sent: its button is busy, the others wait. */
  pendingValue: string | null;
  disabled?: never;
  blockedReason?: never;
};

/** Makes room for the spinner and its gap, so a pressed choice keeps its width and no button wraps. */
const PENDING_CHOICE_PADDING = { paddingInline: 'var(--spacing)' };

/** Equal widths side by side, one below the other on the phone. */
export function ChoiceButtons({
  submit,
  look,
}: {
  submit: ChoiceSubmit;
  look: Pick<ComponentProps<typeof Button>, 'size' | 'variant' | 'className'>;
}) {
  const { choices } = submit;
  const variable = choices.some((choice) => choice.selected !== undefined);
  return (
    <div
      role="group"
      aria-label={submit.label}
      className={cn(
        'grid gap-2',
        choices.length > 1 && (choices.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'),
        variable && '-mx-1 min-w-0 max-h-48 overflow-y-auto p-1',
      )}
    >
      {choices.map(({ label, value, selected }) => {
        const pressedPending = submit.pending && submit.pendingValue === value;
        return (
          <Button
            key={value}
            type="submit"
            name={submit.name}
            value={value}
            {...look}
            size={variable ? 'choice' : look.size}
            aria-pressed={selected}
            variant={selected ? 'selected' : 'outline'}
            style={pressedPending ? PENDING_CHOICE_PADDING : undefined}
            pending={pressedPending}
            disabled={submit.pending}
          >
            {variable ? <span className="min-w-0 wrap-anywhere">{label}</span> : label}
          </Button>
        );
      })}
    </div>
  );
}
