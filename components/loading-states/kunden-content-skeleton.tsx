'use client';

import { ClientsListBar } from '@/components/kunden/clients-list-bar';
import { ClientsTableSkeleton } from '@/components/kunden/clients-table-frame';
import { Skeleton } from '@/components/ui/skeleton';

export function KundenContentSkeleton() {
  return (
    <>
      <ClientsListBar
        view={<Skeleton className="h-8 w-44" />}
        count={<Skeleton className="h-5 w-20" />}
        search={
          <>
            <Skeleton className="h-8 w-full sm:max-w-xs" />
            <Skeleton className="size-8 shrink-0" />
          </>
        }
      />

      <ClientsTableSkeleton count={5} />
    </>
  );
}
