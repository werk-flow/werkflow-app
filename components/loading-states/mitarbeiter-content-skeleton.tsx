'use client';

import { Clock, Users } from 'lucide-react';

import { MembersTabsRow, QuickStat, QuickStatsRow } from '@/components/mitarbeiter/members-overview-parts';
import { MembersTableSkeleton } from '@/components/mitarbeiter/members-table-columns';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';

export function MitarbeiterContentSkeleton() {
  return (
    <>
      <QuickStatsRow>
        <QuickStat icon={<Users className="h-4 w-4 text-muted-foreground" />}>
          <Skeleton className="h-5 w-20" />
        </QuickStat>
        <QuickStat icon={<Clock className="h-4 w-4 text-success-text" />}>
          <Skeleton className="h-5 w-28" />
        </QuickStat>
      </QuickStatsRow>

      <Tabs defaultValue="members" className="w-full" panels={false}>
        <MembersTabsRow
          tabs={
            // Mitglieder, Einladungen, Teams and Qualifikationen.
            <div className="flex h-9 w-fit min-w-0 items-center gap-1 overflow-hidden rounded-md bg-muted p-0.5">
              <Skeleton className="h-8 w-28 bg-background" />
              <Skeleton className="h-8 w-28 bg-background" />
              <Skeleton className="h-8 w-16 bg-background" />
              <Skeleton className="h-8 w-32 bg-background" />
            </div>
          }
          refresh={<Skeleton className="size-8 shrink-0" />}
        />
        <div className="mt-4">
          <MembersTableSkeleton count={5} showActions />
        </div>
      </Tabs>
    </>
  );
}
