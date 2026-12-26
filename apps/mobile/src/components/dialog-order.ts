type Buttons<Button> = { cancel: Button; propose: Button | null; leave: Button };

/**
 * The buttons of a leaving question in the order React Native wants them, so that both phones show „Jetzt senden“
 * or „Erneut versuchen“ first, „Trotzdem …“ second and „Abbrechen“ last. An iPhone puts the cancel button last by
 * itself. Android has no styles: it fills its dialog from the end of the list, and stacks three buttons in that order.
 */
export function leavingButtons<Button>(os: string, { cancel, propose, leave }: Buttons<Button>): Button[] {
  if (!propose) return [cancel, leave];
  return os === 'android' ? [cancel, leave, propose] : [cancel, propose, leave];
}
