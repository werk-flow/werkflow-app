import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export function MemberDay({ ring, children }: { ring: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-6">
      {ring}
      <div className="min-w-0 flex-1 basis-64 space-y-2 wrap-anywhere">{children}</div>
    </div>
  );
}

export function MemberDayLoading() {
  return (
    <MemberDay ring={<Skeleton className="size-72 rounded-full" />}>
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
    </MemberDay>
  );
}

export function MemberWeekLoading() {
  return (
    <>
      <Skeleton className="mb-6 h-4 w-full" />
      <Skeleton style={{ height: 204 }} />
      <Skeleton className="mt-3 h-4 w-64 max-w-full" />
    </>
  );
}
