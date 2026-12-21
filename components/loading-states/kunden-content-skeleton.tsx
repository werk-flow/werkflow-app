'use client';

import { RefreshCw } from 'lucide-react';
import { ClientsListBar } from '@/components/kunden/clients-list-bar';
import { ClientsTableSkeleton } from '@/components/kunden/clients-table-frame';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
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
            <ButtonSkeleton variant="ghost" size="icon" className="shrink-0">
              <RefreshCw />
            </ButtonSkeleton>
          </>
        }
      />

      <ClientsTableSkeleton count={5} />
    </>
  );
}
