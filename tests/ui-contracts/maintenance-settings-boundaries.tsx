import { useEffect, useState } from 'react';
import { MaintenanceLookaheadCard } from '@/components/settings/maintenance-lookahead-card';
import { BannerProvider } from '@/components/ui/banner';
import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    uiContractMaintenanceRefresh: (days: number) => void;
  }
}

export async function updateMaintenanceLookahead(input: { organizationId: string; days: number }) {
  const refusal = await holdWrite('maintenance-lookahead', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, days: input.days };
}

export function useRealtimeRouterRefresh() {
  return () => undefined;
}

export function MaintenanceSettingsContractFixture() {
  const [days, setDays] = useState(14);
  useEffect(() => {
    window.uiContractMaintenanceRefresh = setDays;
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <MaintenanceLookaheadCard organizationId="20000000-0000-4000-8000-00000000000a" days={days} />
      </main>
    </BannerProvider>
  );
}
