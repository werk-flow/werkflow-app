import { expect } from 'bun:test';
import type golden from './stored-records.golden.json';
import { createOperationStore } from '../operations/operation-store';
import { createPhotoStore, registrationAnswered } from '../photos/photo-store';
import { anna, ben, JOB } from '../photos/fixtures';
import { createDayStore, type Owner } from './day-store';
import type { DeviceStore } from './device-store';
import { keptOf } from './fixtures';

// The writers and readers of the work a phone keeps beside its clock, for stored-records.golden.test.ts.

type Records = (typeof golden.records)[number];
const takenAt = '2026-12-23T11:05:00.000Z';
const photoId = (index: number) => `f0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

/** One photo in every state a phone can stop in, and a registration before and after the server's answer. */
async function writePhotos(device: DeviceStore) {
  await createDayStore(device).save(keptOf(anna.userId));
  const photos = createPhotoStore(device);
  const operations = createOperationStore(device);
  let index = 0;
  async function add(owner: Owner) {
    const documentId = photoId(++index);
    await photos.add(
      owner,
      {
        documentId,
        jobId: JOB,
        fileName: `IMG_${index}.jpg`,
        contentType: 'image/jpeg',
        sizeBytes: 2_000_000 + index,
        takenAt,
      },
      `file:///cache/${index}.heic`,
    );
    return documentId;
  }
  const answer = async (code: string, means: 'waiting' | 'refused') => {
    const operation = (await operations.read(anna)).at(-1);
    if (!operation) throw new Error('The registration must wait in the box.');
    const outcome = means === 'waiting' ? 'retry' : 'rejected';
    await operations.settle(anna, operation, { outcome, code, means }, registrationAnswered);
  };
  const upload = async () => {
    const documentId = await add(anna);
    const photo = (await photos.read(anna)).find((entry) => entry.documentId === documentId);
    if (!photo) throw new Error('The photo must be on the phone.');
    await photos.uploaded(anna, photo);
  };

  await add(anna);
  await photos.discarded('file:///cache/1.heic');
  await photos.uploading(anna, await add(anna));
  await photos.registered(anna, await add(anna));
  await photos.stop(anna, await add(anna), 'file_missing');
  await upload();
  await answer('forbidden', 'refused');
  await upload();
  await answer('unavailable', 'waiting');
  await upload();
  await add(ben);
}

export const workWriters = [writePhotos];

/** Every reader returns each stored row to its owner, in the stored order. */
export async function expectWork(device: DeviceStore, records: Records) {
  const { photos = [], operations = [], photo_cleanup: sources = [] } = records;
  for (const { userId, organizationId } of [anna, ben]) {
    const own = (row: { user_id: string; organization_id: string }) =>
      row.user_id === userId && row.organization_id === organizationId;
    expect(await createPhotoStore(device).read({ userId, organizationId })).toEqual(
      photos.filter(own).map((row) => ({
        documentId: row.document_id,
        jobId: row.job_id,
        fileName: row.file_name,
        contentType: row.content_type,
        sizeBytes: row.size_bytes,
        takenAt: row.taken_at,
        state: row.state,
        reason: row.reason,
      })),
    );
    expect(await createOperationStore(device).read({ userId, organizationId })).toEqual(
      operations.filter(own).map((row) => ({
        operationId: row.operation_id,
        kind: row.kind,
        capturedAt: row.captured_at,
        payload: row.payload,
        state: row.state,
      })),
    );
  }
  expect(await createPhotoStore(device).pendingSources()).toEqual(sources);
}
