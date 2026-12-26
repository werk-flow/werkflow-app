'use client';

import { SlidersHorizontal } from 'lucide-react';

import { RecordRow } from '@/components/shared/record-rows';
import { StatusPill } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { filterBarRow } from './active-section-frame';
import { WorkStatusTabs } from './work-status-tabs';

/** The work of a customer or a person while the page loads. It loads no row menu and no dialog. */
export function WorkListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="min-w-0 space-y-4">
      <WorkStatusTabs loading />
      <div className="grid min-w-0 gap-2">
        {filterBarRow({
          search: <Skeleton className="h-9 w-full" />,
          toggle: (
            <ButtonSkeleton variant="outline">
              <SlidersHorizontal aria-hidden />
              <span className="hidden sm:inline">Filter</span>
            </ButtonSkeleton>
          ),
        })}
        <div className="divide-y">
          {Array.from({ length: rows }, (_, row) => (
            <RecordRow
              key={row}
              loading
              kind="dated"
              date=""
              title=""
              meta="Nummer"
              status={
                <StatusPill domain="work" state="not_started">
                  Nicht begonnen
                </StatusPill>
              }
              actions
            />
          ))}
        </div>
      </div>
    </div>
  );
}
