import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { useState, useEffect } from 'react';
import { CalendarOrganizationContext } from './calendar-service-boundaries';
import { AufgabenContent } from '@/components/aufgaben/aufgaben-content';
import { BannerProvider } from '@/components/ui/banner';
import type { AttentionOverview, AttentionTask } from '@/lib/attention/types';
import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    uiContractTaskRole?: 'admin' | 'buero' | 'employee';
    uiContractAufgaben: {
      /** Reads of the own personnel actions, one per mounted section. */
      ownActionReads: number;
      switchOrg?: (org: string) => void;
      /** Answers the held overview read; null until the page asked for it. */
      releaseOverview: (() => void) | null;
    };
    /** What the overview read answers at once. Without it, the read waits for `releaseOverview` and is empty. */
    uiContractAttentionRead?: {
      rejectRead: boolean;
      tasks: AttentionTask[];
      notifications?: AttentionOverview['notifications'];
      ownRequests?: AttentionOverview['ownRequests'];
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

/** The spec's own answer, or an empty one once the spec releases it, so the page shows its loading state first. */
export async function readAttentionOverviewContract(): Promise<
  { success: true; overview: AttentionOverview } | { success: false; error: string }
> {
  const answer = window.uiContractAttentionRead;
  if (answer?.rejectRead) return { success: false, error: 'fetch_failed' };
  if (answer) return { success: true, overview: { ...EMPTY_OVERVIEW, ...answer } };
  await new Promise<void>((resolve) => {
    window.uiContractAufgaben.releaseOverview = resolve;
  });
  return { success: true, overview: EMPTY_OVERVIEW };
}

export function useAttentionCounts() {
  return { approvalsCount: 0 };
}

/** The badge provider takes the counts once the overview arrives. */
export function useAttentionCountsFromOverview(): void {}

/** Stand-ins for marking notifications read; the overview holds the bulk write. */
export async function markAttentionNotificationRead(): Promise<{ success: true }> {
  return { success: true };
}
export async function markAllAttentionNotificationsRead() {
  const error = await holdWrite('read-all', null);
  if (error) return { success: false, error };
  for (const n of window.uiContractAttentionRead?.notifications ?? []) n.unread = false;
  return { success: true };
}

/** Settles refused phone work once the spec answers the held write; an accepted one leaves the next read. */
export async function settleRefusedPhoneWork(
  refusalId: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const refusal = await holdWrite('settle-refused-phone-work', refusalId);
  if (refusal !== null) return { success: false, error: refusal };
  const answer = window.uiContractAttentionRead;
  if (answer) answer.tasks = answer.tasks.filter((task) => task.sourceId !== refusalId);
  return { success: true };
}

export function useOrganization() {
  return { activeOrg: { role: window.uiContractTaskRole ?? 'admin' } };
}

export function AufgabenContractFixture() {
  const [org, setOrg] = useState('org-a');
  useEffect(() => {
    window.uiContractAufgaben.switchOrg = setOrg;
    return () => {
      delete window.uiContractAufgaben.switchOrg;
    };
  }, []);
  return (
    <CalendarOrganizationContext value={org}>
      <RealtimeProvider>
        <BannerProvider>
          <main>
            <h1>Komponentenverträge</h1>
            <AufgabenContent key={org} />
          </main>
        </BannerProvider>
      </RealtimeProvider>
    </CalendarOrganizationContext>
  );
}
