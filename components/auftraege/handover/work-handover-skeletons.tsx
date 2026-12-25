import type { ReactElement } from 'react';

import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

/** Lines of body text while a handover section loads. */
export function HandoverLinesSkeleton({ widths }: { widths: readonly string[] }): ReactElement {
  return (
    <div className="grid gap-1">
      {widths.map((width) => (
        <div key={width} className="flex h-5 items-center">
          <Skeleton className={`h-3.5 max-w-full ${width}`} />
        </div>
      ))}
    </div>
  );
}

/** The customer's name over the contact and the phone number. */
export function HandoverCustomerSkeleton(): ReactElement {
  return (
    <div className="grid gap-1">
      <Skeleton className="my-0.5 h-5 w-3/4" />
      <HandoverLinesSkeleton widths={['w-1/2', 'w-2/3']} />
    </div>
  );
}

/** The two checks, each a sign with its words. */
export function HandoverChecksSkeleton(): ReactElement {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {['w-56', 'w-48'].map((width) => (
        <div key={width} className="flex items-center gap-1.5">
          <Skeleton className="size-5.5 shrink-0 rounded-full" />
          <Skeleton className={`h-3.5 max-w-full ${width}`} />
        </div>
      ))}
    </div>
  );
}

/** One content: most work brings a single report. */
export function HandoverSourcesSkeleton(): ReactElement {
  return (
    <div role="status" aria-label="Übergabe wird geladen">
      <ListRow variant="record" skeleton className="flex items-start gap-3">
        <Skeleton className="size-4.5 shrink-0" />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <HandoverLinesSkeleton widths={['w-56', 'w-64']} />
        </div>
      </ListRow>
    </div>
  );
}

/** The four warnings and the sentence on what nobody assessed; its text holds the room of every width. */
export function HandoverHintsSkeleton(): ReactElement {
  return (
    <div className="divide-y text-action">
      {['w-64', 'w-48', 'w-56', 'w-40'].map((width) => (
        <div key={width} className="py-2">
          <HandoverLinesSkeleton widths={[width]} />
        </div>
      ))}
      <div className="py-2">
        <Skeleton className="w-fit">
          <span className="invisible">
            Nicht automatisch bewertet: Vollständigkeit der Zeitsegmente, Materialverbrauch, Werkzeugverbleib,
            Vollständigkeit der Aufmaße, Kundenentscheidung, Unterschrift, Abrechenbarkeit, Rechnungsreife.
          </span>
        </Skeleton>
      </div>
    </div>
  );
}

/** The label of the Übergabevermerk over its field. */
export function HandoverNoteSkeleton(): ReactElement {
  return (
    <div className="grid gap-1.5">
      <HandoverLinesSkeleton widths={['w-32']} />
      <Skeleton className="h-16" />
    </div>
  );
}
