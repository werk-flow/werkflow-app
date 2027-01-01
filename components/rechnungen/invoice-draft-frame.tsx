import type { ReactElement, ReactNode } from 'react';

import { Separator } from '@/components/ui/separator';

// The places of a draft's parts, shared by the form and its loading view, so that neither moves the other.

/** A field that stands alone keeps the width of a field in a pair. */
export function DraftHalf({ children }: { children: ReactElement }) {
  return <div className="grid grid-cols-1 sm:gap-x-6 md:grid-cols-2">{children}</div>;
}

/** One fact over the fields: its name as a field's label, its value to read. */
export function DraftFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-1.5 wrap-anywhere">
      <span className="text-action leading-normal font-medium">{label}</span>
      <div className="text-sm">{children}</div>
    </div>
  );
}

/**
 * One line of a draft and the place of its parts: the number in front, the name over the full width with
 * the remove button at its end, then the rest. The four amount fields share a row where it has the room, the
 * net amount at its end.
 */
export function DraftLineFrame({
  index,
  name,
  remove,
  children,
  amounts,
  net,
}: {
  index: number;
  name: ReactElement;
  remove: ReactElement | null;
  children: ReactNode;
  amounts: ReactNode;
  net: ReactNode;
}) {
  return (
    <li className="grid gap-4 md:gap-4.5">
      {index > 0 && <Separator />}
      <div className="flex gap-2.5">
        <span className="mt-6.5 flex h-11 items-center text-sm text-muted-foreground tabular-nums md:h-9">
          {index + 1}.
        </span>
        <div className="grid min-w-0 flex-1 gap-4 md:gap-4.5">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">{name}</div>
            {remove && <div className="mt-6.5 shrink-0">{remove}</div>}
          </div>
          {children}
          <div className="grid grid-cols-1 gap-4 sm:gap-x-6 lg:grid-cols-5">
            {amounts}
            {/* An amount wider than its column grows into the gap, never past the edge. */}
            <div className="flex justify-end pt-0.5 text-sm font-semibold whitespace-nowrap tabular-nums lg:mt-8">
              {net}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}
