'use client';

import type { ReactNode } from 'react';
import { TabCount } from '@/components/ui/page-tab-label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { MaintenanceWorkspace } from '@/lib/maintenance/types';
import { MAINTENANCE_PAGE_PARAMS } from '@/lib/maintenance/workspace-page';
import { MaintenanceBilling, type BillingView } from './maintenance-billing';

export type MaintenanceTab = keyof typeof MAINTENANCE_PAGE_PARAMS | 'billing';

function isMaintenanceTab(value: string): value is MaintenanceTab {
  return value === 'billing' || Object.hasOwn(MAINTENANCE_PAGE_PARAMS, value);
}

/** The authorized tab shell stays available when either independent reader fails. */
export function MaintenanceTabsShell({
  tab,
  onTabChange,
  totals,
  billing,
  onClearSearch,
  children,
}: {
  tab: MaintenanceTab;
  onTabChange: (tab: MaintenanceTab) => void;
  totals: MaintenanceWorkspace['totals'] | null;
  billing: BillingView;
  onClearSearch: () => void;
  children: ReactNode;
}) {
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (isMaintenanceTab(value)) onTabChange(value);
      }}
      className="gap-4"
    >
      <TabsList aria-label="Wartungsbereiche">
        <TabsTrigger value="due">
          Fälligkeiten <TabCount>{totals?.due.total}</TabCount>
        </TabsTrigger>
        <TabsTrigger value="plans">
          Pläne <TabCount>{totals?.plans.total}</TabCount>
        </TabsTrigger>
        <TabsTrigger value="coverages">
          Verträge <TabCount>{totals?.coverages.total}</TabCount>
        </TabsTrigger>
        <TabsTrigger value="billing">
          Abrechnung <TabCount>{billing.live.data?.openCount}</TabCount>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="billing" className="space-y-3">
        <MaintenanceBilling view={billing} onClearSearch={onClearSearch} />
      </TabsContent>
      {children}
    </Tabs>
  );
}

export function MaintenanceWorkspaceFailure() {
  return (
    <>
      {(['due', 'plans', 'coverages'] as const).map((value) => (
        <TabsContent key={value} value={value}>
          <RegionLoadError title="Die Wartungsübersicht konnte nicht geladen werden" />
        </TabsContent>
      ))}
    </>
  );
}
