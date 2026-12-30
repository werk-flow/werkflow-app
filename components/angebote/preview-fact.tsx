import type { ReactNode } from 'react';

/** One line of a preview's facts, in a `dl`. */
export function PreviewFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2.5" style={{ paddingBlock: 'calc(var(--spacing) * 2.25)' }}>
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 wrap-anywhere">{children}</dd>
    </div>
  );
}
