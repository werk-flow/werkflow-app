import type { AppPlatform } from '@werkflow/contracts/app-headers';
import {
  DOCUMENT_REGISTER_KIND,
  JOB_VISIT_OUTCOME_KIND,
  MATERIAL_BOOKING_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { createClock } from '@/clock/clock';
import { createRecentStore } from '@/material/articles';
import { createBookingStore } from '@/material/booking-store';
import { createMaterial } from '@/material/material';
import { createOperationStore } from '@/operations/operation-store';
import { createOperations } from '@/operations/operations';
import type { createOutbox } from '@/outbox/outbox';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { createUnsentTime } from '@/outbox/unsent-time';
import { createUnsentWork } from '@/outbox/unsent-work';
import { createPhotoStore, registrationAnswered } from '@/photos/photo-store';
import { createPhotos, type PhotoFiles } from '@/photos/photos';
import { createReportStore } from '@/reports/report-store';
import { createReports } from '@/reports/reports';
import { watchRetention } from '@/session/retention';
import type { AppSession } from '@/session/session';
import type { DeviceStore } from '@/store/device-store';
import type { createPacks } from '@/store/packs';
import { createOutcomeStore, outcomeAnswered } from '@/visit-outcome/outcome-store';
import { createVisitOutcomes } from '@/visit-outcome/visit-outcomes';

/**
 * Everything a person records on site beside their time, and its one way to the server. It knows no phone
 * parts, so a test drives the wiring the app runs (visit-outcome/work-order.test.ts).
 */
export function createFieldWork({
  session,
  client,
  device,
  files,
  platform,
  outbox,
  outboxStore,
  unsentTime,
  clock,
  packs,
  createId,
  onOutcomeAnswered,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess' | 'putSignature'>;
  device: DeviceStore;
  files: PhotoFiles;
  platform: AppPlatform;
  outbox: Pick<ReturnType<typeof createOutbox>, 'send'>;
  outboxStore: OutboxStore;
  clock: Pick<ReturnType<typeof createClock>, 'retainedTaps' | 'subscribe'>;
  unsentTime: Pick<ReturnType<typeof createUnsentTime>, 'subscribe'>;
  /** Never `reload`: it can hand back an answer from before what the server just recorded. */
  packs: Pick<ReturnType<typeof createPacks>, 'renew'>;
  createId: () => string;
  /** The server answered how a visit to this job ended, with a yes or a no. */
  onOutcomeAnswered: (jobId: string) => void;
}) {
  const operations = createOperations({
    session,
    client,
    store: createOperationStore(device, clock.retainedTaps),
    rules: {
      [DOCUMENT_REGISTER_KIND]: registrationAnswered,
      [WORK_ARTIFACT_DRAFT_KIND]: (...answer) => reports.answered(...answer),
      [MATERIAL_BOOKING_KIND]: (...answer) => material.answered(...answer),
      [JOB_VISIT_OUTCOME_KIND]: outcomeAnswered,
    },
    onSettled: (operation, answer) => {
      if (operation.kind === MATERIAL_BOOKING_KIND) return material.settled();
      if (operation.kind === JOB_VISIT_OUTCOME_KIND) {
        visitOutcomes.settled(operation, answer);
        return;
      }
      if (answer.means === 'done') void photos.tidy();
      void reports.refresh();
    },
  });
  const photos = createPhotos({
    session,
    client,
    store: createPhotoStore(device),
    files,
    platform,
    sendOperations: () => {
      void reports.refresh();
      return operations.send();
    },
    createId,
  });
  // The Arbeitsnachweise, which hold back their photos until they are saved.
  const reports = createReports({
    session,
    client,
    store: createReportStore(device),
    photos,
    sendOperations: operations.send,
    createId,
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
    createId,
  });

  // How visits ended. A report goes after the time and the other work of its job.
  const outcomeStore = createOutcomeStore(device, clock.retainedTaps);
  // A decision's receipt can wake outcomes. That pass must neither wait on another job's
  // drawing nor start another decision attempt through its own prerequisite notices.
  const sendBefore = () => Promise.all([photos.send(), operations.send(), reports.sendDrafts()]);
  const visitOutcomes = createVisitOutcomes({
    session,
    client,
    store: outcomeStore,
    sendBefore,
    sendOperations: operations.send,
    createId,
    onAnswered: onOutcomeAnswered,
    renew: packs.renew,
  });
  watchRetention(session, reports, outcomeStore, material);
  unsentTime.subscribe(visitOutcomes.prerequisitesChanged);
  // Only a change in retained taps needs a fresh read, not each tick of the clock.
  let retained = clock.retainedTaps().length;
  clock.subscribe(() => {
    const count = clock.retainedTaps().length;
    if (count === retained) return;
    retained = count;
    void visitOutcomes.prerequisitesChanged();
  });
  // Photo changes reach the list through their Arbeitsnachweis.
  reports.subscribe(visitOutcomes.prerequisitesChanged);
  material.subscribe(visitOutcomes.prerequisitesChanged);

  return {
    reports,
    material,
    visitOutcomes,
    unsent: createUnsentWork(device, outboxStore, outcomeStore),
    /** Sends everything that waits on this phone: the unsent time first, and how visits ended last. */
    async send(): Promise<void> {
      await Promise.all([
        outbox.send(),
        photos.send(),
        operations.send(),
        reports.send(),
        visitOutcomes.send(),
      ]);
      // A late visit pass can accept a draft, whose decision in turn releases another visit.
      // Join only work already started by those receipts.
      for (;;) {
        const pending =
          visitOutcomes.prerequisitesChanged.settled() ?? reports.settled() ?? visitOutcomes.send.settled();
        if (!pending) return;
        await pending;
      }
    },
    /** Reads what waits anew, from a store its person started anew, and deletes the photos only the old one named. */
    startAnew: async (): Promise<void> =>
      void (await Promise.all([
        photos.tidy(),
        reports.refresh(),
        material.refresh(),
        visitOutcomes.refresh(),
      ])),
  };
}
