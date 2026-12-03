import { MaintenanceLookaheadCard } from '@/components/settings/maintenance-lookahead-card';
import { BannerProvider } from '@/components/ui/banner';
import { holdWrite } from './held-write-boundary';

export async function updateMaintenanceLookahead(input: { days: number }) {
  const refusal = await holdWrite('maintenance-lookahead', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, days: input.days };
}

export function useRealtimeRouterRefresh() {
  return () => undefined;
}

export function MaintenanceSettingsContractFixture() {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <MaintenanceLookaheadCard days={14} />
      </main>
    </BannerProvider>
  );
}
