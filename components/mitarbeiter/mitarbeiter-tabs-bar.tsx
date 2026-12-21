'use client';

import { RefreshButton } from '@/components/ui/refresh-button';
import { TabCount } from '@/components/ui/page-tab-label';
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
        <TabsList>
          <TabsTrigger value="members">
            Mitglieder
            <TabCount>{memberCount}</TabCount>
          </TabsTrigger>
          <TabsTrigger value="invitations">
            Einladungen
            {pendingCount > 0 && <TabCount>{pendingCount}</TabCount>}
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
