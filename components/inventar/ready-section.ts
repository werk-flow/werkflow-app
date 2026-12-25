import type { ReactNode } from 'react';

/** A titled group of a record whose content is known. */
export function readySection(id: string, title: string, content: ReactNode) {
  return { id, title, state: { kind: 'ready', content } } as const;
}
