import { ContextualDocumentsEmptyState } from '@/components/dokumente/contextual-documents-empty-state';
import { MetadataSection } from '@/components/shared/metadata-section';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** A company's name and an address wrap in the narrow facts column, and fit the full width below it. */
const WRAPPED_LINE_CLASS = 'hidden @4xl/detail:flex';

/** The customer's name and contact, line by line. */
export function RequestCustomerSkeleton() {
  return (
    <>
      <div className="flex h-6 items-center">
        <Skeleton className="h-4 w-3/4" />
      </div>
      <div className={cn('h-6 items-center', WRAPPED_LINE_CLASS)}>
        <Skeleton className="h-4 w-1/3" />
      </div>
      <div className="mt-1 flex h-5 items-center">
        <Skeleton className="h-3 w-2/3" />
      </div>
    </>
  );
}

/** The site's name and address. */
export function RequestSiteSkeleton() {
  return (
    <>
      <div className="flex h-5 items-center">
        <Skeleton className="h-3 w-3/4" />
      </div>
      {['w-2/3', 'w-1/2'].map((width) => (
        <div key={width} className={cn('h-5 items-center', WRAPPED_LINE_CLASS)}>
          <Skeleton className={cn('h-3', width)} />
        </div>
      ))}
    </>
  );
}

/** One line of a value in the text size around it. */
function ValueLine({ className }: { className: string }) {
  return (
    <span className={cn('flex h-lh items-center', className)}>
      <Skeleton className="h-3 w-full" />
    </span>
  );
}

/** A company's name, which wraps on a phone. */
const NAME = (
  <>
    <ValueLine className="w-3/4" />
    <ValueLine className="w-1/3 sm:hidden" />
  </>
);

/** The labels are known before the request is read; only their values wait. */
const FACTS = [
  { label: 'Zuständig' },
  { label: 'Rückruf bis' },
  { label: 'Anlage' },
  { label: 'Auftraggeber', value: NAME },
  {
    label: 'Rechnung an',
    value: (
      <>
        {NAME}
        {/* Where the recipient comes from, and since when. */}
        <span className="block text-xs">
          <ValueLine className="w-1/2" />
          <ValueLine className="w-1/4 sm:hidden" />
        </span>
      </>
    ),
  },
  { label: 'Kategorie' },
  { label: 'Eingang über' },
  { label: 'Eingegangen' },
].map(({ label, value = <ValueLine className="w-3/4" /> }) => ({ label, value }));

export function RequestFactsSkeleton() {
  return <MetadataSection variant="compact" isEditable={false} fields={FACTS} />;
}

/** The first line of the description, which wraps on a phone. */
export function RequestDescriptionSkeleton() {
  return (
    <div className="text-sm">
      <ValueLine className="w-3/4" />
      <ValueLine className="w-1/2 sm:hidden" />
    </div>
  );
}

/** Reserves the lines of the empty message at the available width. */
export function RequestDocumentsPlaceholder() {
  return (
    <Skeleton>
      <div className="invisible">
        <ContextualDocumentsEmptyState
          canUpload
          canAttach={false}
          context={{}}
          contextLabel="dieser Anfrage"
        />
      </div>
    </Skeleton>
  );
}
