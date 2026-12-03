import { useEffect, useState } from 'react';
import { AuftraegeColumnSettingsForm } from '@/components/settings/auftraege-column-settings-form';
import type { AuftraegeColumnId, AuftraegeColumnPreferencesValues } from '@/lib/jobs/auftraege-table-columns';
import { MaintenanceLookaheadCard } from '@/components/settings/maintenance-lookahead-card';
import { BannerProvider } from '@/components/ui/banner';
import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    uiContractMaintenanceRefresh: (days: number) => void;
    uiContractColumnsRefresh: (columns: AuftraegeColumnId[]) => void;
  }
}

export async function updateMaintenanceLookahead(input: { organizationId: string; days: number }) {
  const refusal = await holdWrite('maintenance-lookahead', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, days: input.days };
}

export async function saveAuftraegeColumnPreferences(input: AuftraegeColumnPreferencesValues) {
  const refusal = await holdWrite('column-preferences', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, visibleColumns: input.visibleColumns };
}

export function useRealtimeRouterRefresh() {
  return () => undefined;
}

export function MaintenanceSettingsContractFixture() {
  const [days, setDays] = useState(14);
  const [columns, setColumns] = useState<AuftraegeColumnId[]>(['nr', 'bezeichnung']);
  useEffect(() => {
    window.uiContractMaintenanceRefresh = setDays;
    window.uiContractColumnsRefresh = setColumns;
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <AuftraegeColumnSettingsForm
          initialVisibleColumns={[...columns]}
          organizationName="Haustechnik Sonnenberg GmbH"
        />
        <MaintenanceLookaheadCard organizationId="20000000-0000-4000-8000-00000000000a" days={days} />
      </main>
    </BannerProvider>
  );
}
