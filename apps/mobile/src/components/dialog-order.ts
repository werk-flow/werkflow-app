/**
 * The buttons of a dialog so that the step the app proposes stands first on both phones, above leaving:
 * the iPhone stacks them as listed, Android from the last one up. Cancel is the lowest on both.
 */
export function dialogOrder<Button>(
  os: string,
  { cancel, proposed, leave }: { cancel: Button; proposed: Button | null; leave: Button },
): Button[] {
  if (!proposed) return [cancel, leave];
  return os === 'android' ? [cancel, leave, proposed] : [cancel, proposed, leave];
}
