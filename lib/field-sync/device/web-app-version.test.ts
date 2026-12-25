import { afterEach, beforeEach, expect, test } from 'bun:test';
import { APP_HEADERS } from '@werkflow/contracts/app-headers';
import { UPDATE_REQUIRED } from '@werkflow/contracts/outcomes';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { WORKER, capture, command, installTimeOutboxStorage } from '@/lib/testing/fixtures/time-outbox';
import { MORNING, answer, holder, snapshot } from '@/lib/testing/fixtures/today-device';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { changeDraftOnDevice, listDraftsOnDevice, type StoredDraft } from './draft-store';
import { sendDraft, startDraftSync } from './draft-sync';
import { sendTimeOutbox } from './time-outbox-send';
import { readTimeOutbox } from './time-outbox-store';
import { readTodayOnDevice, saveTodayOnDevice } from './today-store';
import { claimToday, refreshTodayOnDevice } from './today-sync';

// The web has no version to update to: a person must never meet the phone app's minimum version
// there (decision record 0010, the amendment on the minimum app version). Each of the web's three
// senders runs for real, and what it sent goes through the server's gate. Should an answer ever
// say `update_required` all the same, the device keeps the work as for any other retry.

installTimeOutboxStorage();

const restoreGlobals = preserveTestProperties(globalThis, 'window', 'fetch');
beforeEach(() => {
  localStorage.clear();
  Object.assign(globalThis, { window: { addEventListener() {}, removeEventListener() {} } });
});
afterEach(restoreGlobals);

const updateRequired = () => answer(Response.json(UPDATE_REQUIRED, { status: 426 }));

function expectNeverGated(requests: readonly Request[]): void {
  expect(requests).toHaveLength(1);
  for (const request of requests) {
    expect(refuseOutdatedApp(request)).toBeNull();
    // Not one of the app's headers, so a higher minimum refuses no web request either.
    for (const header of Object.values(APP_HEADERS)) expect(request.headers.has(header), header).toBe(false);
  }
}

test('a clock event the web sends is never too old for the server, and update_required keeps it waiting', async () => {
  const start = command('start');
  await capture(WORKER, start);
  const { send, requests } = updateRequired();

  await sendTimeOutbox(WORKER, {
    fetch: send,
    now: () => MORNING,
    holdersToken: () => Promise.resolve('token-of-the-holder'),
  });

  expectNeverGated(requests);
  const { events } = await readTimeOutbox(WORKER);
  expect(events.map(({ operationId, verdict }) => ({ operationId, verdict }))).toEqual([
    { operationId: start.operationId, verdict: null },
  ]);
});

test('a report draft the web sends is never too old for the server, and update_required keeps it waiting', async () => {
  const { send, requests } = updateRequired();
  Object.assign(globalThis, { fetch: send });
  await startDraftSync(holder).send();
  const draft: StoredDraft = {
    ...holder,
    id: '9e000000-0000-4000-8000-000000000010',
    revisionId: '9e000000-0000-4000-8000-000000000011',
    operationId: '9e000000-0000-4000-8000-000000000012',
    jobId: '9e000000-0000-4000-8000-000000000020',
    kind: 'work_report',
    visibility: 'internal_only',
    capturedAt: MORNING.toISOString(),
    title: 'Heizung gewartet',
    content: { performedWork: 'Brenner gereinigt' },
    photos: [],
    ready: true,
    updatedAt: MORNING.toISOString(),
    sealed: false,
    refusal: null,
  };
  await changeDraftOnDevice(holder, draft.id, () => draft);

  expect(await sendDraft(holder, draft.id)).toBe('waiting');

  expectNeverGated(requests);
  expect(await listDraftsOnDevice(holder)).toEqual([{ ...draft, sealed: true }]);
});

test('the day the web refreshes is never too old for the server, and update_required keeps the stored day', async () => {
  claimToday(holder);
  await saveTodayOnDevice(snapshot(), MORNING);
  const { send, requests } = updateRequired();

  expect(await refreshTodayOnDevice(holder, { fetch: send, now: () => MORNING })).toBe('kept');

  expectNeverGated(requests);
  expect((await readTodayOnDevice(MORNING))?.snapshot).toEqual(snapshot());
});
