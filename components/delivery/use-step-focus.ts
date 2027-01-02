import { useEffect, useRef, type RefObject } from 'react';

/** The dialog's sends, or one of the two ways to send. */
export type Step = 'overview' | 'email' | 'manual';

/** The button among the sends that opens a step. */
export const openerId = (step: Exclude<Step, 'overview'>) => `delivery-open-${step}`;

/** The email step's note about what the recipient may already have. */
export const SENT_BEFORE_ID = 'delivery-sent-before';

/** The sends' note that they changed while a step was open. */
export const CHANGED_ID = 'delivery-changed';

/**
 * A step, a running request and a settled read replace or disable the pressed control, which would drop
 * the focus onto the dialog's frame. It goes on to the step's first field or, among the sends, to a failed
 * read's retry, the note that the sends changed, the button that opened the last step or the first one shown: a phone
 * hides „Schließen“. The note comes before the buttons, so an Enter still held from the refused press opens nothing.
 * An email step that just opened stays at its top, so a short screen shows the note above its first field.
 */
export function useStepFocus(
  frameRef: RefObject<HTMLDivElement | null>,
  shown: Step,
  step: Step,
  busy: boolean,
): void {
  const opened = useRef(false);
  const lastStep = useRef<Step>('overview');
  const lastShown = useRef<Step>('overview');
  useEffect(() => {
    const entered = lastShown.current !== shown;
    lastShown.current = shown;
    if (step !== 'overview') lastStep.current = step;
    if (shown === 'overview' && busy) return;
    // The dialog places its first focus itself.
    if (!opened.current) {
      opened.current = true;
      return;
    }
    const frame = frameRef.current;
    const active = document.activeElement;
    if (!frame || (active !== frame && frame.contains(active) && !active?.matches(':disabled'))) return;
    const targets = {
      email: ['#delivery-recipient'],
      manual: ['#delivery-note'],
      overview: [
        '[data-slot="section-error"] button:enabled',
        `#${CHANGED_ID}`,
        `#delivery-open-${lastStep.current}:enabled`,
        '[data-pattern-region="actions"] button:enabled',
        'button:enabled',
      ],
    }[shown];
    for (const target of targets) {
      const control = [...frame.querySelectorAll<HTMLElement>(target)].find((item) => item.checkVisibility());
      if (control)
        return control.focus({
          preventScroll: entered && frame.querySelector(`#${SENT_BEFORE_ID}`) !== null,
        });
    }
  }, [frameRef, shown, step, busy]);
}
