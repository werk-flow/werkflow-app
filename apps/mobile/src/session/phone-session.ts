import type { FieldSyncMe } from '@werkflow/contracts/me';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { randomUUID } from 'expo-crypto';
import { addNetworkStateListener } from 'expo-network';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Linking } from 'react-native';
import { createFieldSyncClient, type ChoiceResult } from '@/api/field-sync-client';
import { createClock, type ClockState } from '@/clock/clock';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { endAfterQuestion } from '@/heute/time-card';
import type { MaterialState } from '@/material/material';
import { createLeaving, type LeavingQuestions } from '@/outbox/leaving';
import { createOutbox } from '@/outbox/outbox';
import { createOutboxStore } from '@/outbox/outbox-store';
import { createUnsentTime, type UnsentTimeState } from '@/outbox/unsent-time';
import { createOwnTime, type OwnTimeState } from '@/own-time/own-time-store';
import type { WorkKind } from '@/outbox/unsent-work';
import { phonePhotoFiles } from '@/photos/phone-photo-files';
import type { ReportsState } from '@/reports/reports';
import { RUNNING_APP } from '@/running-app';
import { createAuth } from '@/session/auth';
import { createFieldWork } from '@/session/field-work';
import { onNetworkReturn } from '@/session/network-return';
import { createPhoneClock } from '@/session/phone-clock';
import { phoneVault } from '@/session/phone-vault';
import { createSession, type SessionState, type SignInFailure } from '@/session/session';
import { createSessionStore } from '@/session/session-store';
import { createDay, type DayState } from '@/store/day';
import { clearingDay, createDayStore } from '@/store/day-store';
import { createDeviceStore } from '@/store/device-store';
import { createDocumentOpener } from '@/store/documents';
import { createPackStore } from '@/store/pack-store';
import { createPacks, type PackState } from '@/store/packs';
import { phoneDatabase } from '@/store/phone-database';
import { APP_VARIANTS, supabaseOf } from '@/variant';
import type { VisitOutcomesState } from '@/visit-outcome/visit-outcomes';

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
  app: RUNNING_APP,
  backendUrl: APP_VARIANTS[EMBEDDED_VARIANT].backendUrl,
  onAnswer: (...answer) => {
    phoneClock.answered(...answer);
    clock.reached(true);
  },
  onOffline: () => clock.reached(false),
});
const day = createDay({ session, request: client.request, store: dayStore });
const ownTime = createOwnTime({ session, client });
const outbox = createOutbox({
  session,
  client,
  onRecorded: ownTime.recorded,
  store: outboxStore,
  createId: randomUUID,
});
const unsentTime = createUnsentTime({
  session,
  store: outboxStore,
  outbox,
  confirmed: () => clock.confirmed(),
});
const clock = createClock({
  session,
  request: client.request,
  checkAccess: client.checkAccess,
  store: outboxStore,
  outbox,
  unsent: unsentTime,
  phoneClock,
});
const packs = createPacks({
  session,
  request: client.request,
  store: createPackStore(device, (ids) => {
    material.counted(ids);
    visitOutcomes.counted(ids);
  }),
  day,
  clock,
});

const work = createFieldWork({
  session,
  client,
  device,
  files: phonePhotoFiles,
  platform: RUNNING_APP.platform,
  outbox,
  outboxStore,
  unsentTime,
  clock,
  packs,
  createId: randomUUID,
  onOutcomeAnswered: () => void refreshToday(),
});
const { reports, material, visitOutcomes } = work;
const leaving = createLeaving({
  session,
  store: outboxStore,
  checkAccess: client.checkAccess,
  work: work.unsent,
  send: work.send,
  clock,
});

/** Signs this phone out, after the questions about the running clock and about work that is not saved or not sent. */
export const signOutHere = (questions: LeavingQuestions): Promise<boolean> =>
  leaving({ scope: 'person', ...questions, leave: session.signOutHere });
/** Ask before the request, then check for taps made while the server answered. */
export const chooseOrganization = (
  to: string,
  { ask, askUnsaved }: LeavingQuestions,
): Promise<ChoiceResult> =>
  client.chooseOrganization(to, (leave) => leaving({ scope: 'organization', to, ask, askUnsaved, leave }));

export const { wipe, isOutdated, bindQuestion } = session;
export const { checkAccess } = client;
export const { reload: reloadDay } = day;
/** Asks the server for the person, the day and the clock again. Ends once the day's answer is there. */
export const refreshToday = (): Promise<void> => client.checkAccess().then(day.answered);
export const {
  reload: reloadOwnTime,
  refresh: refreshOwnTime,
  show: showOwnTime,
  isCurrent: isCurrentCorrection,
  correct: correctOwnTime,
} = ownTime;
/** Deletes a store nobody can read, and the photos only it named. The rest then reads the new one. */
export const startNewStore = async (): Promise<void> => {
  await day.startNewStore();
  await Promise.all([unsentTime.refresh(), work.startAnew()]);
};
export const { send: sendUnsentTime } = outbox;
export const { resend: resendUnsentTime, remove: deleteUnsentTime } = unsentTime;
export const {
  decisions: reportDecisions,
  start: startReport,
  opening: openingReport,
  write: writeReport,
  canRecover: canRecoverPictures,
  picker: reportPicker,
  left: leftReport,
  finish: finishReport,
  open: openReport,
  resend: resendReport,
  remove: deleteReport,
  send: sendReports,
  refresh: refreshReports,
  importOf: reportImport,
  discardPhotos: discardReportPhotos,
  addPhotos: addReportPhotos,
  savePhotos: saveReportPhotos,
  removePhoto: removeReportPhoto,
  retryPhoto: retryReportPhoto,
} = reports;
export const {
  press: pressOutcome,
  save: saveOutcome,
  resend: resendOutcome,
  remove: deleteOutcome,
  refresh: refreshOutcomes,
} = visitOutcomes;
/** „Jetzt senden“ at the report of a visit: everything it waits for goes first. */
export const { send: sendOutcomes } = work;
export const {
  act: actOnClock,
  saveAgain: saveTapAgain,
  refresh: refreshClock,
  retry: retryClock,
  watch: watchClock,
} = clock;
/** A confirmation belongs to the sign-in and organization that opened the question. */
export function prepareEnd(asked: LiveClockState) {
  const binding = session.binding();
  return () =>
    binding && session.isLive(binding) ? endAfterQuestion(clock, asked) : Promise.resolve('refused' as const);
}

/** Signs in and asks the server for the person's access. Returns why it failed, or null. */
export async function signIn(email: string, password: string): Promise<SignInFailure | null> {
  const result = await session.signIn(email, password);
  if (result !== 'signed_in') return result;
  await checkAccess();
  return null;
}

export const useHasOrganization = (): boolean =>
  useSyncExternalStore(session.subscribe, () => !!session.binding()?.organizationId);
export const useSessionState = (): SessionState => useSyncExternalStore(session.subscribe, session.state);
/** Whether the server refused this version of the app, also while nobody is signed in. */
export const useOutdated = (): boolean => useSyncExternalStore(session.subscribe, session.isOutdated);
export const useDay = (): DayState => useSyncExternalStore(day.subscribe, day.state);
export const useOwnTime = (): OwnTimeState => useSyncExternalStore(ownTime.subscribe, ownTime.state);
export const useClock = (): ClockState => useSyncExternalStore(clock.subscribe, clock.state);

export const { reload: reloadPack } = packs;
/** Asks the server for the person, the day, the clock and the work pack of one job again. */
export const refreshVisit = async (jobId: string): Promise<void> =>
  void (await Promise.all([refreshToday(), packs.reload(jobId)]));
/** Opens a job's document in the browser while its list is shown. Returns why it did not open, or null. */
export const openDocument = createDocumentOpener({
  session,
  request: client.request,
  packs,
  openAddress: (address) => Linking.openURL(address),
});
/** The work pack of one job, kept up to date while a screen shows it. */
export function usePack(jobId: string, watch = true): PackState {
  // A list can observe access loss without fetching a work pack for each row.
  useEffect(() => (watch && jobId ? packs.watch(jobId) : undefined), [jobId, watch]);
  return useSyncExternalStore(
    packs.subscribe,
    useCallback(() => packs.state(jobId), [jobId]),
  );
}

export const {
  begin: beginBooking,
  save: saveBooking,
  remove: deleteBooking,
  search: searchArticles,
  retryRecent,
  article: articleWithStock,
} = material;
export const refreshMaterial = () => material.refresh().catch(() => undefined);
/** The person's bookings of material that no pack counts yet, and their recent articles. */
export const useMaterial = (): MaterialState => useSyncExternalStore(material.subscribe, material.state);

/** What the signed-in person's clock holds unsent in their organization. */
export const useUnsentTime = (): UnsentTimeState =>
  useSyncExternalStore(unsentTime.subscribe, unsentTime.state);

/** The signed-in person's Arbeitsnachweise on this phone. */
export const useReports = (): ReportsState => useSyncExternalStore(reports.subscribe, reports.state);

/** The signed-in person's reports of how visits ended, on this phone. */
export const useVisitOutcomes = (): VisitOutcomesState =>
  useSyncExternalStore(visitOutcomes.subscribe, visitOutcomes.state);

/** The kinds of work this phone holds that no server has yet, of anybody. It names nobody: the phone may be shared. */
export function useHeldWork() {
  const [held, setHeld] = useState<readonly WorkKind[]>([]);
  const [failed, setFailed] = useState(false);
  const retry = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    const notice = work.unsent.watch(
      (look) => {
        const stopReports = reports.subscribe(look);
        const stopMaterial = material.subscribe(look);
        const stopOutcomes = visitOutcomes.subscribe(look);
        return () => {
          stopReports();
          stopMaterial();
          stopOutcomes();
        };
      },
      (kinds) => {
        setFailed(!kinds);
        if (kinds) setHeld(kinds);
      },
    );
    retry.current = notice.retry;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void notice.retry();
    });
    return () => {
      notice.end();
      subscription.remove();
    };
  }, []);
  return {
    held,
    failed,
    retry: () => retry.current(),
  };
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
    // The app listens to the phone's network here and nowhere else. The confirmed check brings the day
    // and the clock.
    const network = addNetworkStateListener(
      onNetworkReturn(() => {
        void work.send();
        void client.networkReturned();
      }),
    );
    return () => {
      changes.remove();
      network.remove();
    };
  }, []);
}
