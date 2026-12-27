import type { ReactNode } from 'react';
import { RoleLoading } from '@/components/organization/organization-context';
import { FieldRecordFrame } from '@/components/shared/field-record-frame';
import { photoGridProps } from '@/components/shared/photo-grid';
import { Skeleton } from '@/components/ui/skeleton';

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

export default function FieldJobLoading({ office }: { office: ReactNode }) {
  return <RoleLoading office={office} field={<FieldPlaceholder />} />;
}

function FieldPlaceholder() {
  return (
    <FieldRecordFrame
      tab="work"
      strip={
        <div className="flex h-11 items-center gap-5 border-b">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-12" />
          <Skeleton className="h-4 w-16" />
        </div>
      }
      placeholder={<Skeleton className="h-13 w-full md:h-9 md:w-40" />}
      parts={{
        title: <Skeleton className="h-7 w-64 max-w-full md:h-8" />,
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
            <div {...photoGridProps}>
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
