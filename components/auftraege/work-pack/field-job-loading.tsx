'use client';

import JobDetailLoading from '@/components/auftraege/work-pack/job-detail-loading';
import { useOrganization } from '@/components/organization/organization-context';
import { FIELD_TABS, FieldRecordFrame } from '@/components/shared/field-record-page';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';

const row = <Skeleton className="h-11 w-full" />;
const line = <Skeleton className="h-4 w-48 max-w-full" />;
const block = (
  <div className="space-y-3">
    {line}
    {row}
    {row}
    {row}
  </div>
);

export default function FieldJobLoading() {
  const { activeOrg } = useOrganization();
  if (activeOrg?.role !== 'employee') return <JobDetailLoading />;
  return (
    <FieldRecordFrame
      tab="work"
      strip={<TabStripSkeleton items={FIELD_TABS} />}
      placeholder={<Skeleton className="h-13 w-full md:h-9 md:w-40" />}
      parts={{
        title: null,
        status: <Skeleton className="h-5 w-32" />,
        goal: line,
        place: (
          <div className="space-y-2">
            {line}
            {line}
          </div>
        ),
        quick: (
          <>
            {row}
            {row}
          </>
        ),
        contact: line,
        steps: block,
        photos: (
          <div className="space-y-3">
            {line}
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="aspect-square w-full" />
              ))}
            </div>
          </div>
        ),
        material: block,
        proofs: block,
        time: block,
      }}
    />
  );
}
