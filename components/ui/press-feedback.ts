/** Enter a press immediately; the control's existing hover and release motion stays intact. */
export const PRESS_TRANSITION_CLASS = '[&:is(:active,[data-pressed])]:transition-none';

/** Quiet actions, navigation and selected tabs share the same pressed surface. */
export const PRESS_FEEDBACK_CLASS = [
  PRESS_TRANSITION_CLASS,
  '[&:is(:active,[data-pressed])]:bg-accent/70 [&:is(:active,[data-pressed])]:text-accent-foreground',
  'data-[state=active]:[&:is(:active,[data-pressed])]:bg-accent/70 data-[state=active]:[&:is(:active,[data-pressed])]:text-accent-foreground',
  'data-[state=checked]:[&:is(:active,[data-pressed])]:bg-accent/70 data-[state=checked]:[&:is(:active,[data-pressed])]:text-accent-foreground',
  'data-[highlighted]:[&:is(:active,[data-pressed])]:bg-accent/70 data-[highlighted]:[&:is(:active,[data-pressed])]:text-accent-foreground',
  'data-[variant=destructive]:[&:is(:active,[data-pressed])]:text-destructive data-[variant=destructive]:data-[highlighted]:[&:is(:active,[data-pressed])]:bg-accent/70',
].join(' ');
