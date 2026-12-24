import type { ReactElement, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';

// The places of a draft's parts, shared by the form and its loading view, so that neither moves the other.

/** Facts over the fields, in pairs from a desktop's width on, with the small headings of a record's facts. */
export function DraftFacts({ children }: { children: ReactNode }) {
  return (
    <div className="@container/record-label">
      <div className="grid grid-cols-1 gap-4 text-sm wrap-anywhere sm:gap-x-6 md:grid-cols-2">{children}</div>
    </div>
  );
}

/** A field that stands alone keeps the width of a field in a pair. */
export function DraftHalf({ children }: { children: ReactElement }) {
  return <div className="grid grid-cols-1 sm:gap-x-6 md:grid-cols-2">{children}</div>;
}

/**
 * One line of a draft and the place of its parts: the number in front, the name over the full width with
 * the remove button at its end, then the rest. The four amount fields share a row on a desktop, the net
 * amount at its end.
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
  remove: ReactElement;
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
            <div className="mt-6.5 shrink-0">{remove}</div>
          </div>
          {children}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
            {amounts}
            <div className="text-right text-sm font-semibold whitespace-nowrap tabular-nums sm:min-w-28 md:pt-8.5">
              {net}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

/** Somebody else saved the draft while this one holds changes of its own. */
export function NewerDraftNotice({ onReload }: { onReload: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-warning-soft p-4 text-sm text-warning-soft-foreground">
      <p className="min-w-0 flex-1">
        Jemand hat die Rechnung inzwischen geändert. Lade sie neu, deine Eingaben gehen dabei verloren.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onReload}>
        Neu laden
      </Button>
    </div>
  );
}
