import {
  DOCUMENT_REGISTER_KIND,
  MATERIAL_BOOKING_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import { createRecentStore } from '@/material/articles';
import { createBookingStore } from '@/material/booking-store';
import { createMaterial } from '@/material/material';
import { createOperationStore } from '@/operations/operation-store';
import { createOperations } from '@/operations/operations';
import type { createOutbox } from '@/outbox/outbox';
import type { OutboxStore } from '@/outbox/outbox-store';
import { createUnsentWork } from '@/outbox/unsent-work';
import { createPhotoStore, registrationAnswered } from '@/photos/photo-store';
import { createPhotos, type PhotoFiles } from '@/photos/photos';
import { createReportStore } from '@/reports/report-store';
import { createReports } from '@/reports/reports';
import type { AppSession } from '@/session/session';
import type { DeviceStore } from '@/store/device-store';
import type { createPacks } from '@/store/packs';

/**
 * Everything a person records on site beside their time, and its one way to the server. It knows no phone
 * parts, so a test drives the wiring the app runs (visit-outcome/work-order.test.ts).
 */
export function createFieldWork({
  session,
  client,
  device,
  files,
  outbox,
  outboxStore,
  packs,
  createId,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess'>;
  device: DeviceStore;
  files: PhotoFiles;
  outbox: Pick<ReturnType<typeof createOutbox>, 'send'>;
  outboxStore: OutboxStore;
  packs: Pick<ReturnType<typeof createPacks>, 'reload' | 'renew'>;
  createId: () => string;
}) {
  const operations = createOperations({
    session,
    client,
    store: createOperationStore(device),
    rules: {
      [DOCUMENT_REGISTER_KIND]: registrationAnswered,
      [WORK_ARTIFACT_DRAFT_KIND]: (...answer) => reports.answered(...answer),
      [MATERIAL_BOOKING_KIND]: (...answer) => material.answered(...answer),
    },
    onDone: () => {
      void photos.tidy();
      void reports.refresh();
    },
  });
  const photos = createPhotos({
    session,
    client,
    store: createPhotoStore(device),
    files,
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
    onArrived: (jobId) => void packs.reload(jobId),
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

  return {
    reports,
    material,
    unsent: createUnsentWork(device, outboxStore),
    /** Sends everything that waits on this phone. The unsent time goes first. */
    send: async (): Promise<void> =>
      void (await Promise.all([outbox.send(), photos.send(), operations.send(), reports.send()])),
    /** Reads what waits anew, from a store its person started anew, and deletes the photos only the old one named. */
    startAnew: async (): Promise<void> =>
      void (await Promise.all([photos.tidy(), reports.refresh(), material.refresh()])),
  };
}
