'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SectionError } from '@/components/ui/section-error';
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
  children,
}: {
  tab: MaintenanceTab;
  onTabChange: (tab: MaintenanceTab) => void;
  totals: MaintenanceWorkspace['totals'] | null;
  billing: BillingView;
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
          Fälligkeiten <span className="text-xs text-muted-foreground">{totals?.due.total ?? '…'}</span>
        </TabsTrigger>
        <TabsTrigger value="plans">
          Pläne <span className="text-xs text-muted-foreground">{totals?.plans.total ?? '…'}</span>
        </TabsTrigger>
        <TabsTrigger value="coverages">
          Abdeckungen <span className="text-xs text-muted-foreground">{totals?.coverages.total ?? '…'}</span>
        </TabsTrigger>
        <TabsTrigger value="billing">
          Abrechnung{' '}
          <span className="text-xs text-muted-foreground">{billing.live.data?.openCount ?? '…'}</span>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="billing" className="space-y-3">
        <MaintenanceBilling view={billing} />
      </TabsContent>
      {children}
    </Tabs>
  );
}

export function MaintenanceWorkspaceFailure({ onRetry }: { onRetry: () => Promise<void> }) {
  return (
    <>
      {(['due', 'plans', 'coverages'] as const).map((value) => (
        <TabsContent key={value} value={value}>
          <SectionError onRetry={onRetry}>Die Wartungsübersicht konnte nicht geladen werden.</SectionError>
        </TabsContent>
      ))}
    </>
  );
}
