import { MetadataSection } from '@/components/shared/metadata-section';
import { RecordRow } from '@/components/shared/record-rows';
import { Skeleton } from '@/components/ui/skeleton';

/** A name, a role and the lines under it: one contact or one site. */
export function FactLinesSkeleton() {
  return (
    <div className="grid gap-2">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-3/4" />
    </div>
  );
}

export function FactsSkeleton({ labels }: { labels: readonly string[] }) {
  return (
    <div className="hyphens-auto">
      <MetadataSection
        variant="compact"
        loading
        isEditable={false}
        fields={labels.map((label) => ({ label, value: null }))}
      />
    </div>
  );
}

export function OfferRowsSkeleton() {
  return (
    <div className="divide-y border-y">
      {[0, 1, 2].map((row) => (
        <RecordRow key={row} loading kind="file" icon="offer" title="" meta="Angebot" />
      ))}
    </div>
  );
}

export function HistoryRowsSkeleton() {
  return (
    <div className="divide-y border-b">
      {[0, 1, 2, 3].map((row) => (
        <RecordRow key={row} loading kind="history" date="">
          {null}
        </RecordRow>
      ))}
    </div>
  );
}

export function TextLineSkeleton() {
  return <Skeleton className="h-5 w-3/4" />;
}
