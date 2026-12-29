/** What a screen reader says of a notice: the one that came or changed while its screen is open, and nothing of one that left. */
export const newNotice = (before: string | null, now: string | null, isOpen: boolean): string | null =>
  isOpen && now !== before ? now : null;
