type Buttons<Button> = { cancel: Button; send: Button | null; leave: Button };

/**
 * The buttons of a leaving question in the order React Native wants them, so that both phones show „Jetzt senden“
 * first, „Trotzdem …“ second and „Abbrechen“ last. An iPhone puts the cancel button last by itself. Android has no
 * styles: it fills its dialog from the end of the list, and stacks three buttons in that order.
 */
export function leavingButtons<Button>(os: string, { cancel, send, leave }: Buttons<Button>): Button[] {
  if (!send) return [cancel, leave];
  return os === 'android' ? [cancel, leave, send] : [cancel, send, leave];
}
