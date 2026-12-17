'use client';

import { RefreshButton } from '@/components/ui/refresh-button';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MembersTabsRow } from './members-overview-parts';

type MitarbeiterTabsBarProps = {
  memberCount: number;
  pendingCount: number;
  onRefreshStatus: () => Promise<unknown>;
};

/** The tab triggers with their counts and the refresh button. */
export function MitarbeiterTabsBar({ memberCount, pendingCount, onRefreshStatus }: MitarbeiterTabsBarProps) {
  return (
    <MembersTabsRow
      tabs={
        <TabsList className="min-w-0 shrink gap-1">
          <TabsTrigger value="members" className="group">
            Mitglieder
            <span className="ml-1 flex h-5 w-5 items-center justify-center rounded-full bg-background text-xs font-semibold text-foreground group-data-[state=active]:bg-neutral-soft group-data-[state=active]:text-neutral-soft-foreground">
              {memberCount}
            </span>
          </TabsTrigger>
          <TabsTrigger value="invitations" className="group">
            Einladungen
            {pendingCount > 0 && (
              <span className="ml-1 flex h-5 w-5 items-center justify-center rounded-full bg-background text-xs font-semibold text-foreground group-data-[state=active]:bg-neutral-soft group-data-[state=active]:text-neutral-soft-foreground">
                {pendingCount}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          <TabsTrigger value="qualifications">Qualifikationen</TabsTrigger>
        </TabsList>
      }
      refresh={
        // Route refresh plus the member status refetch; rows stay on screen.
        <RefreshButton
          label="Tabellen aktualisieren"
          onRefresh={async () => {
            await onRefreshStatus();
          }}
          withRouteRefresh
        />
      }
    />
  );
}
