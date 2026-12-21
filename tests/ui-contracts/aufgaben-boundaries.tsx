import { AufgabenContent } from '@/components/aufgaben/aufgaben-content';
import { BannerProvider } from '@/components/ui/banner';
import type { AttentionOverview } from '@/lib/attention/types';

declare global {
  interface Window {
    uiContractAufgaben: {
      /** Reads of the own personnel actions, one per mounted section. */
      ownActionReads: number;
      /** Answers the held overview read; null until the page asked for it. */
      releaseOverview: (() => void) | null;
    };
  }
}

window.uiContractAufgaben = { ownActionReads: 0, releaseOverview: null };

const EMPTY_OVERVIEW: AttentionOverview = {
  businessDate: '2026-10-01',
  tasks: [],
  notifications: [],
  ownRequests: [],
};

/** The overview read waits until the spec releases it, so the page shows its loading state first. */
export async function readAttentionOverviewContract(): Promise<{
  success: true;
  overview: AttentionOverview;
}> {
  await new Promise<void>((resolve) => {
    window.uiContractAufgaben.releaseOverview = resolve;
  });
  return { success: true, overview: EMPTY_OVERVIEW };
}

/** Stand-in for the badge provider; Aufgaben hands it its counts, which this contract does not judge. */
export function useAttentionCountsFromOverview(): void {}

/** Stand-ins for marking notifications read; the overview here holds no notification. */
export async function markAttentionNotificationRead(): Promise<{ success: true }> {
  return { success: true };
}
export async function markAllAttentionNotificationsRead(): Promise<{ success: true }> {
  return { success: true };
}

export function AufgabenContractFixture() {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <AufgabenContent />
      </main>
    </BannerProvider>
  );
}
