import { Pencil } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const LOADING = {
  role: 'status',
  'aria-label': 'Auftraggeber und Rechnung werden geladen',
} as const;
const announcement = <span className="sr-only">Auftraggeber und Rechnung werden geladen.</span>;

// The recipient's origin and the site's address stand on a second line, as high as its words.
const FACTS = [
  ['Auftraggeber'],
  ['Rechnungsempfänger', 'h-4'],
  ['Einsatzort', 'h-5'],
  ['Zugangskontakt'],
] as const;

/** One group of a record among others: its heading, its button's place and its four facts. */
function BareSkeleton() {
  return (
    <div {...LOADING}>
      {announcement}
      <div data-pattern-region="heading" className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div>
            <SectionTitle as="h2" fact>
              Auftraggeber und Rechnung
            </SectionTitle>
          </div>
        </div>
        <ButtonSkeleton variant="outline" size="sm">
          <Pencil className="size-4" />
          Ändern
        </ButtonSkeleton>
      </div>
      <div className="mt-3 grid gap-3">
        {FACTS.map(([label, second]) => (
          <div key={label} className="min-w-0">
            <p className="text-xs text-muted-foreground">{label}</p>
            <div className="mt-0.5 flex h-5 items-center">
              <Skeleton className="h-3.5 w-3/4" />
            </div>
            {second && (
              <div className={cn('flex items-center', second)}>
                <Skeleton className="h-3 w-1/2" />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The billing section's place while its browser-only chunk or its own read
 * loads. Without it the section showed nothing and no busy signal, then drew
 * in under content that looked settled.
 */
export function WorkBillingPartiesSkeleton({ bare = false }: { bare?: boolean }) {
  if (bare) return <BareSkeleton />;
  return (
    <div className="rounded-lg border bg-card p-4 sm:p-5" {...LOADING}>
      {announcement}
      <Skeleton className="h-5 w-48" />
      <div className="mt-4 space-y-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}
