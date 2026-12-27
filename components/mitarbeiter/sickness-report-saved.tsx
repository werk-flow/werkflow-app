import type { ReactNode } from 'react';

import { focusOnMount } from '@/lib/ui/focus-on-mount';

/** The submit disappears on save. Keep focus on the way out, which a screen reader reads with the notes. */
function focusDone(summary: HTMLDivElement | null) {
  if (!summary) return;
  const done = summary
    .closest('[role="dialog"]')
    ?.querySelector<HTMLElement>('[data-pattern-region="actions"] button');
  if (!done) return;
  const notes = [...summary.querySelectorAll('[data-saved-absence-note]')].map((note) => note.id);
  if (notes.length > 0) done.setAttribute('aria-describedby', notes.join(' '));
  focusOnMount(done);
}

/** What a saved sickness dialog leaves to read, in place of its form. */
export function SavedSicknessSummary({ children }: { children: ReactNode }) {
  return (
    <div ref={focusDone} className="grid gap-4">
      {children}
    </div>
  );
}

/** A saved sickness dialog: what the office should read, and the way out, until the office closes it. */
export function savedSicknessContent(content: ReactNode, onDone: () => void) {
  return {
    content: <SavedSicknessSummary>{content}</SavedSicknessSummary>,
    secondaryActions: [{ label: 'Fertig', onClick: onDone }],
  };
}
