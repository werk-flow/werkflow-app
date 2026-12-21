'use client';

import { Clock, Users } from 'lucide-react';

import { MembersTabsRow, QuickStat, QuickStatsRow } from '@/components/mitarbeiter/members-overview-parts';
import { MembersTableSkeleton } from '@/components/mitarbeiter/members-table-columns';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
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
          tabs={<TabStripSkeleton labels={['Mitglieder', 'Einladungen', 'Teams', 'Qualifikationen']} />}
          refresh={<IconButtonSkeleton />}
        />
        <div className="mt-4">
          <MembersTableSkeleton count={5} showActions />
        </div>
      </Tabs>
    </>
  );
}
