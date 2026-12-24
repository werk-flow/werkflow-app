import type { FieldSyncMe } from '@werkflow/contracts/me';
import { randomUUID } from 'expo-crypto';
import { addNetworkStateListener } from 'expo-network';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { createFieldSyncClient } from '@/api/field-sync-client';
import { createClock, type ClockState } from '@/clock/clock';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import {
  createLeaving,
  type LeavingChoice,
  type LeavingQuestion,
  type RunningChoice,
  type RunningQuestion,
} from '@/outbox/leaving';
import { createOutbox } from '@/outbox/outbox';
import { createOutboxStore } from '@/outbox/outbox-store';
import { createUnsentTime, type UnsentTimeState } from '@/outbox/unsent-time';
import { createAuth } from '@/session/auth';
import { onNetworkReturn } from '@/session/network-return';
import { createPhoneClock } from '@/session/phone-clock';
import { phoneVault } from '@/session/phone-vault';
import { createSession, type SessionState, type SignInFailure } from '@/session/session';
import { createSessionStore } from '@/session/session-store';
import { createDay, type DayState } from '@/store/day';
import { clearingDay, createDayStore } from '@/store/day-store';
import { createDeviceStore } from '@/store/device-store';
import { phoneDatabase } from '@/store/phone-database';
import { APP_VARIANTS, supabaseOf } from '@/variant';

// The one session of this app and its way to the server, on the phone's own parts.
const device = createDeviceStore(phoneDatabase);
const dayStore = createDayStore(device);
const outboxStore = createOutboxStore(device);
const session = createSession({
  store: clearingDay(createSessionStore(phoneVault), dayStore),
  auth: createAuth(supabaseOf(EMBEDDED_VARIANT)),
});
const phoneClock = createPhoneClock();
const client = createFieldSyncClient({
  session,
  backendUrl: APP_VARIANTS[EMBEDDED_VARIANT].backendUrl,
  onAnswer: (...answer) => {
    phoneClock.answered(...answer);
    clock.reached(true);
  },
  onOffline: () => clock.reached(false),
});
const day = createDay({ session, request: client.request, store: dayStore });
const outbox = createOutbox({ session, client, store: outboxStore, createId: randomUUID });
const unsentTime = createUnsentTime({
  session,
  store: outboxStore,
  send: outbox.send,
  confirmed: () => clock.confirmed(),
});
const clock = createClock({
  session,
  request: client.request,
  checkAccess: client.checkAccess,
  store: outboxStore,
  outbox,
  unsent: unsentTime,
});
const leaving = createLeaving({ session, store: outboxStore, send: outbox.send, clock });

type Ask = (question: LeavingQuestion) => Promise<LeavingChoice>;
type AskRunning = (question: RunningQuestion) => Promise<RunningChoice>;
/** Signs this phone out, after `askRunning` when the clock runs and `ask` when time of the person is still unsent. */
export const signOutHere = (ask: Ask, askRunning: AskRunning): Promise<boolean> =>
  leaving({ scope: 'person', ask, askRunning, leave: session.signOutHere });
/** Whether the person may leave the organization they are in: nothing of it is unsent, or they go anyway. */
export const mayLeaveOrganization = (ask: Ask): Promise<boolean> =>
  leaving({ scope: 'organization', ask, leave: () => undefined });

export const { wipe } = session;
export const { checkAccess, chooseOrganization } = client;
export const { reload: reloadDay } = day;
/** Deletes a store nobody can read. The day and the unsent time then read the new one. */
export const startNewStore = (): Promise<void> => day.startNewStore().then(unsentTime.refresh);
export const { send: sendUnsentTime } = outbox;
export const { resend: resendUnsentTime, remove: deleteUnsentTime } = unsentTime;
export const { act: actOnClock, saveAgain: saveTapAgain, refresh: refreshClock, retry: retryClock } = clock;

/** Signs in and asks the server for the person's access. Returns why it failed, or null. */
export async function signIn(email: string, password: string): Promise<SignInFailure | null> {
  const result = await session.signIn(email, password);
  if (result !== 'signed_in') return result;
  await checkAccess();
  return null;
}

export const useSessionState = (): SessionState => useSyncExternalStore(session.subscribe, session.state);
export const useDay = (): DayState => useSyncExternalStore(day.subscribe, day.state);
export const useClock = (): ClockState => useSyncExternalStore(clock.subscribe, clock.state);
/** What the signed-in person's clock holds unsent in their organization. */
export const useUnsentTime = (): UnsentTimeState =>
  useSyncExternalStore(unsentTime.subscribe, unsentTime.state);
/** Whether the server's last answer says that this phone's clock is wrong. */
export const usePhoneClockWrong = (): boolean =>
  useSyncExternalStore(phoneClock.subscribe, phoneClock.isWrong);

/** Whether this phone holds time that no server has yet, of anybody. It names nobody: the phone may be shared. */
export function useUnsentTimeWaits(): boolean {
  const [waits, setWaits] = useState(false);
  useEffect(() => {
    let shown = true;
    // A store that does not answer says nothing, and the sign-in needs no answer.
    outboxStore.holdsAny().then(
      (holds) => shown && setWaits(holds),
      () => undefined,
    );
    return () => void (shown = false);
  }, []);
  return waits;
}

/** Who is signed in, as the server last said; null before its first answer. */
export const useMe = (): FieldSyncMe | null => useSyncExternalStore(session.subscribe, session.me);

/** Opens the kept session at the start, and asks the server again each time the app comes back. */
export function useSessionLifecycle(): void {
  useEffect(() => {
    let foreground = AppState.currentState !== 'background';
    session.setForeground(foreground);
    void session.restore().then(checkAccess);
    const changes = AppState.addEventListener('change', (next) => {
      const returned = !foreground && next !== 'background';
      foreground = next !== 'background';
      session.setForeground(foreground);
      if (returned) void checkAccess();
    });
    // The app listens to the phone's network here and nowhere else. The unsent time goes first; the
    // confirmed check then brings the day and the clock.
    const network = addNetworkStateListener(
      onNetworkReturn(() => {
        void outbox.send();
        void checkAccess();
      }),
    );
    return () => {
      changes.remove();
      network.remove();
    };
  }, []);
}
