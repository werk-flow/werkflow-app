import type { ReactNode } from 'react';

import { focusOnMount } from '@/lib/ui/focus-on-mount';

/** The submit disappears on save. Keep focus on the way out. */
function focusDone(summary: HTMLDivElement | null) {
  if (!summary) return;
  const dialog = summary.closest('[role="dialog"]');
  focusOnMount(dialog?.querySelector<HTMLElement>('[data-pattern-region="actions"] button') ?? null);
}

/** A saved sickness dialog: what the office should read, and the way out, until the office closes it. */
export function savedSicknessContent(content: ReactNode, onDone: () => void) {
  return {
    content: (
      <div ref={focusDone} className="grid gap-4">
        {content}
      </div>
    ),
    secondaryActions: [{ label: 'Fertig', onClick: onDone }],
  };
}
