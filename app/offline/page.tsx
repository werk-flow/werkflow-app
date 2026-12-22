import type { Metadata } from 'next';

import { OfflineToday } from '@/components/auftraege/work-pack/offline-today';
import { OfflineClock } from '@/components/clock-offline';
import { StandaloneMessage } from '@/components/shared/standalone-message';
import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { ReturnOnSignal } from './return-on-signal';
import { RetryButton } from './retry-button';

export const metadata: Metadata = {
  title: 'Kein Netz',
};

// The service worker (/sw.js) answers a navigation with this page when
// the network fails, under the address the person opened, so „Erneut
// versuchen“ reloads exactly that page, and so does the signal coming back
// (return-to-app.ts). It is prerendered and proxy.ts never
// runs on it, so it holds nothing about the person; the worker caches it only
// when the answer is not marked private or no-store. A field
// worker's phone shows today's assignments from its own storage instead
// (components/auftraege/work-pack/offline-today.tsx), and a phone that holds
// unsent clock events shows its clock above them (components/clock-offline.tsx).
export default function OfflinePage() {
  return (
    <StandaloneScreen>
      <ReturnOnSignal />
      <OfflineClock>
        <OfflineToday withoutDay={<NoSignal />} />
      </OfflineClock>
    </StandaloneScreen>
  );
}

function NoSignal() {
  return (
    <StandaloneMessage
      kind="offline"
      title="Gerade kein Netz"
      description="Dein Gerät hat gerade keine Verbindung. Sobald du wieder Empfang hast, öffnet sich WerkFlow von selbst, oder du tippst auf „Erneut versuchen“."
    >
      <RetryButton />
    </StandaloneMessage>
  );
}
