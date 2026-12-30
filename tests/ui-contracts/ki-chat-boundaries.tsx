// The chat page over a held turn: `sendTurn` stands in for the turn route's
// client (components/ki/turn-client.ts), so the spec decides when the message
// is saved, each batch of the answer, and how the turn ends. `useKiLive`
// stands in for the thread's live channel (components/ki/use-ki-live.ts): the
// spec sees which thread the page joined and sends its events. The thread
// reads go to `/api/background-read`, which the spec routes.
import { useEffect, useState } from 'react';

import { CalendarOrganizationContext } from './calendar-service-boundaries';
import { KiChat } from '@/components/ki/ki-chat';
import { KiPanel, type KiPanelKept } from '@/components/ki/ki-panel';
import { describeTurnRefusal, type TurnEvent, type TurnOutcome } from '@/components/ki/turn-client';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { KiPageSkeleton } from '@/components/loading-states/ki-page-skeleton';
import { PANEL_THREAD } from './ki-panel-thread';
import type { KiLiveEvent } from '@/lib/ai/live/events';
import type { UserProfile } from '@/lib/profile-reference';
import type { OrgRole } from '@/lib/roles';
import type { AiThreadHeading, AiThreadSummary, AiThreadWindow } from '@/lib/ai/thread-types';
import type { KiStarter } from '@/lib/ui/ki-starters';
import { answerReads } from './background-read-boundaries';

export { describeTurnRefusal };

type HeldTurn = {
  calls: { threadId: string; commandId: string; text: string; fileIds: readonly string[] }[];
  emit: ((event: TurnEvent) => void) | null;
  resolve: ((outcome: TurnOutcome) => void) | null;
  /** Each „Stopp“ the page sent, and whether the server takes the next one. */
  stops: { threadId: string; commandId: string }[];
  stopTaken: boolean;
};

declare global {
  interface Window {
    uiContractKiTurn: HeldTurn;
    uiContractKiHeldStops: { release: (taken: boolean) => void }[] | null;
    /** Set by the spec: every thread read fails with this code, as a lost connection or a refusal does. */
    uiContractKiReadsFail: 'background_read_failed' | 'not_found' | false;
    /** Set by the spec to a list: each thread read waits there, with its answer, until the spec releases it. */
    uiContractKiHeldReads: { threadId: unknown; release: (answer?: unknown) => void }[] | null;
    /** Set by the spec: what a listed thread's read answers, in place of an empty window. */
    uiContractKiWindows: Record<string, AiThreadWindow>;
    /** Every thread read's input, in the order the page sent them. */
    uiContractKiReadInputs: unknown[];
    /** Set by the spec: what an opened tool row's detail read answers, by row key. */
    uiContractKiToolDetails: Record<string, unknown>;
    /** Every tool row detail read's input: a row reads its detail only once it is opened. */
    uiContractKiDetailReads: unknown[];
    /** The live channel the page joined: its thread, null for none, and what the spec sends on it. */
    uiContractKiLive: {
      threadId: string | null;
      joins: string[];
      emit: ((event: KiLiveEvent) => void) | null;
      join: (() => void) | null;
    };
    uiContractKiPlannedDate?: string;
    uiContractKiJobStatus?: 'fertig' | 'nicht_bearbeitet';
    uiContractKiRole?: OrgRole;
    /** Set by the spec before the fixture mounts (`page.addInitScript`): the threads the list shows. */
    uiContractKiListedThreads?: AiThreadSummary[];
    /** Set by the spec: the person's chats in all, when the list loaded only the newest of them. */
    uiContractKiThreadTotal?: number;
    /** Set by the spec: the thread the page opens on, as its address names it. */
    uiContractKiOpenThreadId?: string;
    /** Set by the spec: the opened thread's heading, as the page's read of it gives it. */
    uiContractKiOpenThread?: AiThreadHeading;
    /** Set by the spec: the start's questions from the person's own work. */
    uiContractKiStarters?: KiStarter[];
    /** Set by the spec: one of the start's reads failed. */
    uiContractKiStartersFailed?: boolean;
    /** Set by the fixture: false takes the chat off the page, as a client-side navigation away does; true brings it back. */
    uiContractKiShowChat: (shown: boolean) => void;
  }
}

window.uiContractKiTurn = { calls: [], emit: null, resolve: null, stops: [], stopTaken: true };
window.uiContractKiHeldStops = null;
window.uiContractKiReadsFail = false;
// A spec may hold the reads and set the windows before the fixture mounts, as the list reads ahead at once.
window.uiContractKiHeldReads ??= null;
window.uiContractKiWindows ??= {};
window.uiContractKiReadInputs = [];
window.uiContractKiToolDetails = {};
window.uiContractKiDetailReads = [];
window.uiContractKiLive = { threadId: null, joins: [], emit: null, join: null };

/** The live channel's stand-in: it joins at once and hands the spec the thread's event handler. */
export function useKiLive(input: {
  threadId: string | null;
  onEvent: (threadId: string, event: KiLiveEvent) => void;
  onJoin: (threadId: string) => void;
}): void {
  const { threadId, onEvent, onJoin } = input;
  useEffect(() => {
    const live = window.uiContractKiLive;
    live.threadId = threadId;
    if (threadId === null) return;
    live.joins.push(threadId);
    live.emit = (event) => onEvent(threadId, event);
    live.join = () => onJoin(threadId);
    return () => {
      live.threadId = null;
      live.emit = null;
      live.join = null;
    };
  }, [threadId, onEvent, onJoin]);
}

/**
 * A listed thread, or one the spec set a window for, opens with that window, or empty: the spec drives each
 * turn. Any other thread is not the person’s.
 */
function answerKiThreadWindow(threadId: unknown) {
  if (window.uiContractKiReadsFail) return { success: false, error: window.uiContractKiReadsFail };
  const id = typeof threadId === 'string' ? threadId : '';
  const known =
    listedThreads().some((thread) => thread.id === id) || Object.hasOwn(window.uiContractKiWindows, id);
  return known
    ? { success: true, window: window.uiContractKiWindows[id] ?? { messages: [], hasOlder: false } }
    : { success: false, error: 'not_found' };
}

export function readKiThreadWindowContract(input: unknown) {
  const threadId = input && typeof input === 'object' && 'threadId' in input ? input.threadId : null;
  window.uiContractKiReadInputs.push(input);
  const answer = answerKiThreadWindow(threadId);
  const held = window.uiContractKiHeldReads;
  if (!held) return answer;
  // A release may answer otherwise, as a read that fails after it left does.
  return new Promise((resolve) => held.push({ threadId, release: (other) => resolve(other ?? answer) }));
}

export function readKiToolDetailContract(input: unknown) {
  window.uiContractKiDetailReads.push(input);
  const key = input && typeof input === 'object' && 'key' in input ? String(input.key) : '';
  const detail = window.uiContractKiToolDetails[key];
  return detail ? { success: true, detail } : { success: false, error: 'not_found' };
}

export function sendTurn(input: {
  threadId: string;
  commandId: string;
  text: string;
  fileIds?: readonly string[];
  signal: AbortSignal;
  onEvent: (event: TurnEvent) => void;
}): Promise<TurnOutcome> {
  const held = window.uiContractKiTurn;
  held.calls.push({
    threadId: input.threadId,
    commandId: input.commandId,
    text: input.text,
    fileIds: input.fileIds ?? [],
  });
  return new Promise((resolve) => {
    held.emit = input.onEvent;
    held.resolve = (outcome) => {
      held.emit = null;
      held.resolve = null;
      resolve(outcome);
    };
    input.signal.addEventListener('abort', () => held.resolve?.({ kind: 'stopped' }));
  });
}

export function stopTurn(input: { threadId: string; commandId: string }): Promise<boolean> {
  const held = window.uiContractKiTurn;
  held.stops.push({ threadId: input.threadId, commandId: input.commandId });
  const stops = window.uiContractKiHeldStops;
  return stops ? new Promise((resolve) => stops.push({ release: resolve })) : Promise.resolve(held.stopTaken);
}

export const KI_CONTRACT_THREADS: AiThreadSummary[] = [
  {
    id: '00000000-0000-4000-8000-0000000000c1',
    title: 'Material für die Heizung',
    createdAt: '2026-11-26T09:00:00.000Z',
    updatedAt: '2026-11-26T09:00:00.000Z',
    preview: 'Welche Rohre brauchen wir für die Heizung?',
    waiting: [],
  },
  {
    id: '00000000-0000-4000-8000-0000000000c2',
    title: 'Entlüften',
    createdAt: '2026-11-25T09:00:00.000Z',
    updatedAt: '2026-11-25T09:00:00.000Z',
    preview: 'Wie entlüfte ich den Heizkörper?',
    waiting: [],
  },
];

const listedThreads = (): AiThreadSummary[] => window.uiContractKiListedThreads ?? KI_CONTRACT_THREADS;

/** The signed-in person the KI greets; synthetic. */
const PROFILE: UserProfile = {
  id: '00000000-0000-4000-8000-0000000000b1',
  firstName: 'Tobias',
  lastName: 'Sonnenberg',
  email: 'tobias@example.com',
  avatarPath: null,
  avatarUrl: null,
};

export function KiChatContractFixture(): React.JSX.Element {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    window.uiContractKiShowChat = setShown;
  }, []);
  return (
    <BannerProvider>
      <UserProfileProvider initialProfile={PROFILE}>
        <main className="flex h-dvh flex-col">
          <h1>Komponentenverträge</h1>
          {shown && (
            <CalendarOrganizationContext.Provider value="00000000-0000-4000-8000-0000000000a1">
              <KiChat
                organizationId="00000000-0000-4000-8000-0000000000a1"
                userId="00000000-0000-4000-8000-0000000000b1"
                role={window.uiContractKiRole ?? 'buero'}
                initialThreadId={window.uiContractKiOpenThreadId ?? null}
                initialThreads={{
                  threads: listedThreads(),
                  hasMore: (window.uiContractKiThreadTotal ?? 0) > listedThreads().length,
                  total: window.uiContractKiThreadTotal ?? listedThreads().length,
                }}
                initialWindow={window.uiContractKiWindows[window.uiContractKiOpenThreadId ?? ''] ?? null}
                initialThread={window.uiContractKiOpenThread ?? null}
                renderedAt="2026-11-26T10:00:00.000Z"
                starters={{
                  starters: window.uiContractKiStarters ?? [],
                  failed: window.uiContractKiStartersFailed ?? false,
                }}
              />
            </CalendarOrganizationContext.Provider>
          )}
        </main>
      </UserProfileProvider>
    </BannerProvider>
  );
}

/** The KI page's loading view (components/loading-states/ki-page-skeleton.tsx), released, in the spec's role. */
export function KiLoadingContractFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <UserProfileProvider initialProfile={PROFILE}>
        <main className="flex h-dvh flex-col">
          <h1>Komponentenverträge</h1>
          <KiPageSkeleton />
        </main>
      </UserProfileProvider>
    </BannerProvider>
  );
}

/** A job page's WerkFlow KI panel (components/ki/ki-panel.tsx) that kept a thread, opened by the spec. */
export function KiPanelContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState<KiPanelKept | null>({
    threadId: PANEL_THREAD,
    window: { messages: [], hasOlder: false },
  });
  return (
    <BannerProvider>
      <UserProfileProvider initialProfile={PROFILE}>
        <main>
          <h1>Komponentenverträge</h1>
          <Button onClick={() => setOpen(true)}>Panel öffnen</Button>
          <KiPanel
            open={open}
            onOpenChange={setOpen}
            organizationId="00000000-0000-4000-8000-0000000000a1"
            userId="00000000-0000-4000-8000-0000000000b1"
            role="employee"
            subject={{ kind: 'auftrag', id: '00000000-0000-4000-8000-0000000000f1' }}
            kept={kept}
            onKeep={setKept}
          />
        </main>
      </UserProfileProvider>
    </BannerProvider>
  );
}

answerReads({
  // The chat's threads open empty: the spec drives each turn.
  'ki-thread-window': (input) => readKiThreadWindowContract(input),
  'ki-tool-detail': (input) => readKiToolDetailContract(input),
});
