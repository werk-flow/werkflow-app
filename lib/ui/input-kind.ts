import type { InputHTMLAttributes } from 'react';

/**
 * What a typed `Input` (`kind`) does (werkflow-design skill, "Forms forgive";
 * werk-flow/werkflow-planning#923, N13): the right keyboard and autofill, and
 * when the field is left the value is normalized and a problem shows in its
 * `Field`.
 *
 * The behavior travels with the kind, never in `Input`: `Input` sits on every
 * page, and only the pages with a typed field carry this code
 * (`lab.admin.settings-open`, `lab.field.job-open`).
 */
export type NormalizedInput = { value: string; invalid?: string };

/** The part of a `Field` a typed control reports its problem to (components/ui/field.tsx). */
type ProblemReport = { controlError: string | null; setControlError: (message: string | null) => void };

type InputProps = InputHTMLAttributes<HTMLInputElement>;

export type InputKind = {
  normalize: (text: string) => NormalizedInput;
  /** The props `Input` puts over the caller's: the caller's own attributes win, its handlers still run. */
  bind: (props: InputProps, field: ProblemReport | null) => InputProps;
};

/** What waits for the press that is down to end, or `null` without one. A finger's tap sends the same events. */
let waiting: (() => void)[] | null = null;

function endPress() {
  const reports = waiting ?? [];
  waiting = null;
  for (const report of reports) report();
}

if (typeof document !== 'undefined') {
  // Only the main button can miss its target. Another one opens a menu, which may swallow the `mouseup`.
  document.addEventListener(
    'mousedown',
    ({ button }) => {
      if (button === 0) waiting ??= [];
    },
    true,
  );
  // A press that turns into a drag ends without a `mouseup`.
  for (const end of ['mouseup', 'dragend']) document.addEventListener(end, endPress, true);
  // Nor does a disabled field send a `mouseup`. The timer runs after the click of an ordinary press, and
  // ends only the press it was set for.
  document.addEventListener(
    'pointerup',
    () => {
      const press = waiting;
      setTimeout(() => {
        if (waiting === press) endPress();
      });
    },
    true,
  );
}

/**
 * Reports a problem, but never while a press is down. The press takes the focus at its start; a sentence
 * appearing then would push the pressed button away, and the press would miss it.
 */
function reportAfterPress(input: HTMLInputElement, report: () => void) {
  if (!waiting) return report();
  waiting.push(() => {
    // Whoever is back in the field may have changed it. It reports when it is left again.
    if (document.activeElement !== input) report();
  });
}

/** Writes a normalized value the way typing does, so `onChange` and form libraries see it. */
function replaceTypedValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * A kind from its keyboard and its normalizer. Autofill stays off: most typed
 * fields hold a customer's data, where the browser would offer the user's own;
 * a field for the company's own data names its `autoComplete`.
 */
export function inputKind(
  attributes: Pick<InputProps, 'type' | 'inputMode' | 'autoCapitalize' | 'spellCheck'>,
  normalize: InputKind['normalize'],
): InputKind {
  return {
    normalize,
    bind: (props, field) => ({
      type: props.type ?? attributes.type,
      inputMode: props.inputMode ?? attributes.inputMode,
      autoComplete: props.autoComplete ?? 'off',
      autoCapitalize: props.autoCapitalize ?? attributes.autoCapitalize,
      spellCheck: props.spellCheck ?? attributes.spellCheck,
      onChange: (event) => {
        props.onChange?.(event);
        // Once a problem shows, it leaves as soon as the value is right again.
        if (field?.controlError) field.setControlError(normalize(event.target.value).invalid ?? null);
      },
      onBlur: (event) => {
        const { value, invalid } = normalize(event.target.value);
        if (value !== event.target.value) replaceTypedValue(event.target, value);
        reportAfterPress(event.target, () => field?.setControlError(invalid ?? null));
        props.onBlur?.(event);
      },
    }),
  };
}
