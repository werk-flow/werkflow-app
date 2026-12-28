import type { FieldSyncMe } from '@werkflow/contracts/me';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import {
  DOCUMENT_REGISTER_KIND,
  MATERIAL_BOOKING_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { randomUUID } from 'expo-crypto';
import { addNetworkStateListener } from 'expo-network';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Linking } from 'react-native';
import { createFieldSyncClient, type ChoiceResult } from '@/api/field-sync-client';
import { createClock, type ClockState } from '@/clock/clock';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { endAfterQuestion } from '@/heute/time-card';
import { createRecentStore } from '@/material/articles';
import { createBookingStore } from '@/material/booking-store';
import { createMaterial, type MaterialState } from '@/material/material';
import { createOperationStore } from '@/operations/operation-store';
import { createOperations } from '@/operations/operations';
import { createLeaving, type LeavingQuestions } from '@/outbox/leaving';
import { createOutbox } from '@/outbox/outbox';
import { createOutboxStore } from '@/outbox/outbox-store';
import { createUnsentTime, type UnsentTimeState } from '@/outbox/unsent-time';
import { createOwnTime, type OwnTimeState } from '@/own-time/own-time-store';
import { createUnsentWork, type WorkKind } from '@/outbox/unsent-work';
import { phonePhotoFiles } from '@/photos/phone-photo-files';
import { createPhotoStore, registrationAnswered } from '@/photos/photo-store';
import { createPhotos } from '@/photos/photos';
import { createReportStore } from '@/reports/report-store';
import { createReports, type ReportsState } from '@/reports/reports';
import { RUNNING_APP } from '@/running-app';
import { createAuth } from '@/session/auth';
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
  store: createPackStore(device, (ids) => material.counted(ids)),
  day,
  clock,
});

// The photos, and every operation that is not time.
const operations = createOperations({
  session,
  client,
  store: createOperationStore(device),
  rules: {
    [DOCUMENT_REGISTER_KIND]: registrationAnswered,
    [WORK_ARTIFACT_DRAFT_KIND]: (...answer) => reports.answered(...answer),
    [MATERIAL_BOOKING_KIND]: (...answer) => material.answered(...answer),
  },
  onSettled: (operation, answer) => {
    if (operation.kind === MATERIAL_BOOKING_KIND) material.settled();
    if (answer.means !== 'done') return;
    void photos.tidy();
    void reports.refresh();
  },
});
const photos = createPhotos({
  session,
  client,
  store: createPhotoStore(device),
  files: phonePhotoFiles,
  sendOperations: () => {
    void reports.refresh();
    return operations.send();
  },
  createId: randomUUID,
});

// The Arbeitsnachweise, which hold back their photos until they are saved.
const reports = createReports({
  session,
  client,
  store: createReportStore(device),
  photos,
  sendOperations: operations.send,
  createId: randomUUID,
  // The Einsatz lists it, also without signal.
  onArrived: (jobId) => void packs.renew(jobId),
});

const material = createMaterial({
  session,
  request: client.request,
  store: createBookingStore(device),
  recents: createRecentStore(device),
  packs,
  sendOperations: operations.send,
  createId: randomUUID,
});

/** Sends everything that waits on this phone. The unsent time goes first. */
const sendWork = async (): Promise<void> =>
  void (await Promise.all([outbox.send(), photos.send(), operations.send(), reports.send()]));
const unsentWork = createUnsentWork(device, outboxStore);
const leaving = createLeaving({
  session,
  store: outboxStore,
  checkAccess: client.checkAccess,
  work: unsentWork,
  send: sendWork,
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
  await Promise.all([unsentTime.refresh(), photos.tidy(), reports.refresh(), material.refresh()]);
};
export const { send: sendUnsentTime } = outbox;
export const { resend: resendUnsentTime, remove: deleteUnsentTime } = unsentTime;
export const {
  start: startReport,
  opening: openingReport,
  write: writeReport,
  canRecover: canRecoverPictures,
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
export function usePack(jobId: string): PackState {
  useEffect(() => packs.watch(jobId), [jobId]);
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

/** The kinds of work this phone holds that no server has yet, of anybody. It names nobody: the phone may be shared. */
export function useHeldWork() {
  const [held, setHeld] = useState<readonly WorkKind[]>([]);
  const [failed, setFailed] = useState(false);
  const retry = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    const notice = unsentWork.watch(
      (look) => {
        const stopReports = reports.subscribe(look);
        const stopMaterial = material.subscribe(look);
        return () => {
          stopReports();
          stopMaterial();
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
        void sendWork();
        void client.networkReturned();
      }),
    );
    return () => {
      changes.remove();
      network.remove();
    };
  }, []);
}
