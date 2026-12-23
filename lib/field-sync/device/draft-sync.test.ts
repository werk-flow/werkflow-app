import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test';
import { preserveTestProperties } from '@/lib/testing/test-properties';
import { IDBObjectStore } from 'fake-indexeddb';
import { installMemoryLocalStorage } from '@/lib/testing/fixtures/memory-local-storage';
import { installFakeIndexedDB } from '@/lib/testing/fixtures/fake-indexed-db';

import { z } from '@/lib/zod';
import { TODAY_WIPE_KEY } from './today-wipe';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import { changeDraftOnDevice, listDraftsOnDevice, type DraftHolder, type StoredDraft } from './draft-store';

// The send of the report drafts a phone keeps (decision record 0010, the
// report draft amendment), against the real device store (fake-indexeddb).
// The upload path, the access reader and the sync handler are stand-ins that
// record what the device sent them.

type UploadCall = {
  name: string;
  jobId: string | null;
  category: string | undefined;
  transferred: unknown;
  expectedUploaderId: string | undefined;
};
const uploads: UploadCall[] = [];
/** What the upload path answers, as far as the sender reads it. */
type UploadAnswer =
  | { status: 'saved'; saved: { id: string } | null }
  | { status: 'failed'; reason: string; transferred: unknown };
const uploadSignals: Array<AbortSignal | null> = [];
let uploadAnswers: Array<() => UploadAnswer | Promise<UploadAnswer>> = [];
let accessAnswer: { success: true } | { success: false; error: string } = { success: true };
const accessReads: unknown[] = [];

function savedAs(id: string): UploadAnswer {
  return { status: 'saved', saved: { id } };
}

mock.module('@/lib/documents/upload-client', () => ({
  uploadDocumentDirect: (input: {
    file: File;
    target: { kind: string; jobId?: string };
    category?: string;
    transferred: unknown;
    signal?: AbortSignal;
    expectedUploaderId?: string;
  }) => {
    uploadSignals.push(input.signal ?? null);
    const call = {
      name: input.file.name,
      jobId: input.target.jobId ?? null,
      category: input.category,
      transferred: input.transferred,
      expectedUploaderId: input.expectedUploaderId,
    };
    uploads.push(call);
    const answer = uploadAnswers.shift();
    if (!answer) throw new Error(`Unexpected upload of ${call.name}`);
    return Promise.resolve(answer());
  },
}));
/** localStorage, shared by every tab of an origin: where a sign-out or a sign-in page leaves its wipe signal. */
const storage = installMemoryLocalStorage();
installFakeIndexedDB();
mock.module('@/lib/data/background-read-client', () => ({
  readInBackground: (kind: string, input: unknown) => {
    accessReads.push([kind, input]);
    return Promise.resolve(accessAnswer);
  },
}));

const { keepDraftOpen, sendDraft, startDraftSync } = await import('./draft-sync');

const holder: DraftHolder = {
  userId: '9d000000-0000-4000-8000-000000000001',
  organizationId: '9d000000-0000-4000-8000-0000000000a1',
};
const otherPerson: DraftHolder = { ...holder, userId: '9d000000-0000-4000-8000-000000000002' };
/** The device clock of every test: the sender reads it for the seven-day limit and the send time. */
const NOW = new Date('2026-11-09T08:00:00.000Z');
const DRAFT_ID = '9d000000-0000-4000-8000-000000000010';
const JOB_ID = '9d000000-0000-4000-8000-000000000020';

function draft(overrides: Partial<StoredDraft> = {}): StoredDraft {
  return {
    ...holder,
    id: DRAFT_ID,
    revisionId: '9d000000-0000-4000-8000-000000000011',
    operationId: '9d000000-0000-4000-8000-000000000012',
    jobId: JOB_ID,
    kind: 'work_report',
    visibility: 'internal_only',
    capturedAt: '2026-11-09T07:00:00.000Z',
    title: 'Heizung gewartet',
    content: { performedWork: 'Brenner gereinigt' },
    photos: ['foto-1.jpg', 'foto-2.jpg'].map((name, index) => ({
      id: `9d000000-0000-4000-8000-00000000003${index + 1}`,
      name,
      blob: new Blob([`synthetic ${name}`], { type: 'image/jpeg' }),
      transferred: null,
      documentId: null,
    })),
    ready: true,
    updatedAt: NOW.toISOString(),
    sealed: false,
    refusal: null,
    ...overrides,
  };
}

/** Lets queued tasks and IndexedDB events run until the condition holds; no clock is involved. */
async function until(condition: () => boolean): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) {
    if (condition()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('The condition never held.');
}

function save(entry: StoredDraft): Promise<StoredDraft | null> {
  return changeDraftOnDevice(entry, entry.id, () => entry);
}

async function stored(owner: DraftHolder = holder): Promise<StoredDraft[]> {
  return listDraftsOnDevice(owner);
}

const sentOperationSchema = z.object({
  operationId: z.string(),
  kind: z.string(),
  capturedAt: z.string(),
  sentAt: z.string(),
  organizationId: z.string(),
  actorUserId: z.string().optional(),
  payload: z.object({
    artifactId: z.string(),
    revisionId: z.string(),
    authorId: z.string(),
    jobId: z.string(),
    photos: z.array(z.unknown()),
  }),
});
const sent: z.infer<typeof sentOperationSchema>[] = [];
let handlerAnswers: Array<() => Response | Promise<Response>> = [];
let onOnline: ((event: { key: string | null }) => void) | null = null;
let onStorage: ((event: { key: string | null }) => void) | null = null;
const realFetch = globalThis.fetch;

function results(outcome: string, code: string, reference?: string): () => Response {
  return () => Response.json({ results: [{ operationId: 'echo', outcome, code, reference }] });
}

beforeEach(async () => {
  setSystemTime(NOW);
  storage.clear();
  uploads.length = 0;
  uploadSignals.length = 0;
  accessReads.length = 0;
  sent.length = 0;
  uploadAnswers = [];
  handlerAnswers = [];
  accessAnswer = { success: true };
  Object.assign(globalThis, {
    window: {
      addEventListener: (type: string, listener: (event: { key: string | null }) => void) => {
        if (type === 'online') onOnline = listener;
        if (type === 'storage') onStorage = listener;
      },
      removeEventListener: (type: string) => {
        if (type === 'storage') onStorage = null;
      },
    },
    fetch: (url: string, init: RequestInit) => {
      expect(url).toBe('/api/field-sync/v1/operations');
      expect(init.method).toBe('POST');
      const body = z
        .object({ operations: z.array(sentOperationSchema) })
        .parse(JSON.parse(String(init.body)));
      sent.push(...body.operations);
      const answer = handlerAnswers.shift();
      if (!answer) throw new Error('Unexpected request to the sync handler');
      return Promise.resolve(answer());
    },
  });
  // The page names the holder before anything is sent; the app start's send finds no draft yet.
  await startDraftSync(holder).send();
});

/** Whether a module loaded again under another URL is the sender. */
function isSenderModule(value: unknown): value is typeof import('./draft-sync') {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sendDraft' in value &&
    typeof value.sendDraft === 'function' &&
    'startDraftSync' in value &&
    typeof value.startDraftSync === 'function'
  );
}

const restoreWindow = preserveTestProperties(globalThis, 'window');

afterEach(async () => {
  setSystemTime();
  restoreWindow();
  globalThis.fetch = realFetch;
  await clearDraftStore();
});

/** Empties the draft store between tests, whoever's drafts it holds. */
async function clearDraftStore(): Promise<void> {
  const database = await openDraftDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('drafts', 'readwrite');
    transaction.objectStore('drafts').clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

function openDraftDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('werkflow-drafts', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('drafts', { keyPath: 'id' });
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}

describe('a report draft is sent', () => {
  test('both photos go to storage first, then one operation attaches the draft and both documents, and the draft leaves the phone', async () => {
    await save(draft());
    uploadAnswers = [() => savedAs('doc-1'), () => savedAs('doc-2')];
    handlerAnswers = [results('accepted', 'accepted')];

    expect(await sendDraft(holder, DRAFT_ID)).toBe('sent');

    expect(uploads.map((call) => [call.name, call.jobId, call.category])).toEqual([
      ['foto-1.jpg', JOB_ID, 'photo'],
      ['foto-2.jpg', JOB_ID, 'photo'],
    ]);
    expect(sent.length).toBe(1);
    expect(sent[0]?.kind).toBe('work_artifact.draft');
    expect(sent[0]?.organizationId).toBe(holder.organizationId);
    expect(sent[0]?.payload.photos).toEqual([
      { linkId: '9d000000-0000-4000-8000-000000000031', documentId: 'doc-1' },
      { linkId: '9d000000-0000-4000-8000-000000000032', documentId: 'doc-2' },
    ]);
    expect(await stored()).toEqual([]);
  });

  test('a replayed attach creates one revision: the resend repeats the operation, the revision and the captured time, uploads nothing again, and the answer removes the draft', async () => {
    await save(draft());
    uploadAnswers = [() => savedAs('doc-1'), () => savedAs('doc-2')];
    // The first answer is lost on the way back.
    handlerAnswers = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      results('replayed', 'replayed'),
    ];

    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    const [waiting] = await stored();
    expect(waiting?.sealed).toBe(true);
    expect(await sendDraft(holder, DRAFT_ID)).toBe('sent');

    expect(uploads.length).toBe(2);
    expect(sent.length).toBe(2);
    const [first, second] = sent;
    expect(second?.operationId).toBe(first?.operationId ?? '');
    expect(second?.capturedAt).toBe(first?.capturedAt ?? '');
    expect(second?.payload).toEqual(first?.payload);
    expect(await stored()).toEqual([]);
  });

  test('an interrupted upload keeps its stored bytes, and the retry registers them instead of sending the photo again', async () => {
    await save(draft());
    const transferred = { documentId: 'doc-1', version: null, storagePath: 'org/doc-1/foto-1.jpg' };
    uploadAnswers = [() => ({ status: 'failed', reason: 'interrupted', transferred })];

    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    expect(sent).toEqual([]);
    expect((await stored())[0]?.sealed).toBe(false);

    // The earlier try's lost answer had registered the photo: the retry is saved without a document.
    uploadAnswers = [() => ({ status: 'saved', saved: null }), () => savedAs('doc-2')];
    handlerAnswers = [results('accepted', 'accepted')];
    expect(await sendDraft(holder, DRAFT_ID)).toBe('sent');

    expect(uploads[1]?.transferred).toEqual(transferred);
    expect(sent[0]?.payload.photos).toEqual([
      { linkId: '9d000000-0000-4000-8000-000000000031', documentId: 'doc-1' },
      { linkId: '9d000000-0000-4000-8000-000000000032', documentId: 'doc-2' },
    ]);
  });
});

describe('lost access', () => {
  test('a removed assignment rejects the attach: the draft stays, marked, and is never sent again', async () => {
    await save(draft({ photos: [] }));
    handlerAnswers = [results('rejected', 'forbidden')];

    expect(await sendDraft(holder, DRAFT_ID)).toBe('no_access');
    const [kept] = await stored();
    expect(kept?.refusal?.kind).toBe('no_access');
    expect(kept?.sealed).toBe(false);

    const { send } = startDraftSync(holder);
    await send();
    expect(await sendDraft(holder, DRAFT_ID)).toBe('no_access');
    expect(sent.length).toBe(1);
    expect((await stored()).length).toBe(1);
  });

  test('a revoked membership refuses the whole request: the draft is marked the same way', async () => {
    await save(draft({ photos: [] }));
    handlerAnswers = [() => Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })];

    expect(await sendDraft(holder, DRAFT_ID)).toBe('no_access');
    expect((await stored())[0]?.refusal?.kind).toBe('no_access');
  });

  test("a refused photo upload asks the server whether the job is still the person's: without access no photo and no draft is sent", async () => {
    await save(draft());
    uploadAnswers = [() => ({ status: 'failed', reason: 'refused', transferred: null })];
    accessAnswer = { success: false, error: 'not_authorized' };

    expect(await sendDraft(holder, DRAFT_ID)).toBe('no_access');

    expect(accessReads).toEqual([['work-artifacts', { targetType: 'job', targetId: JOB_ID }]]);
    expect(uploads.length).toBe(1);
    expect(sent).toEqual([]);
    expect((await stored())[0]?.refusal?.kind).toBe('no_access');
  });

  test('a refused photo upload with the job still accessible is a refusal the person can send again, and one that cannot be asked waits', async () => {
    await save(draft());
    uploadAnswers = [() => ({ status: 'failed', reason: 'refused', transferred: null })];
    accessAnswer = { success: false, error: 'background_read_failed' };
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    expect((await stored())[0]?.refusal).toBeNull();

    uploadAnswers = [() => ({ status: 'failed', reason: 'refused', transferred: null })];
    accessAnswer = { success: true };
    expect(await sendDraft(holder, DRAFT_ID)).toBe('refused');
    expect((await stored())[0]?.refusal?.kind).toBe('failed');
  });
});

describe('what is sent by itself', () => {
  test('a retry answer keeps the draft waiting and sealed; a session that needs a new sign-in is such an answer', async () => {
    await save(draft({ photos: [] }));
    handlerAnswers = [
      () => Response.json({ outcome: 'retry', code: 'unauthenticated' }, { status: 401 }),
      results('retry', 'unavailable'),
      () => new Response('<html>captive portal</html>', { status: 200 }),
    ];
    for (let attempt = 0; attempt < 3; attempt += 1)
      expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    const [kept] = await stored();
    expect(kept?.refusal).toBeNull();
    expect(kept?.sealed).toBe(true);
  });

  test('a rejected or conflicted draft is kept whole as refused, unsealed, less only a reference the server does not hold: it holds up no other draft, never expires, and only the person sends it again', async () => {
    const otherId = '9d000000-0000-4000-8000-000000000040';
    // What a server refuses as `invalid`: a field it does not know and text the database cannot hold.
    const text = { performedWork: 'Brenner\u0000gereinigt', ...{ boilerPressure: '1,5 bar' } };
    const whole = { ...text, siteId: '9d000000-0000-4000-8000-000000000060' };
    const kept = draft({ content: whole, photos: [], sealed: true });
    const dead = results('rejected', 'not_found', 'siteId');
    for (const refusal of [results('conflict', 'version_conflict'), results('rejected', 'invalid'), dead]) {
      setSystemTime(NOW);
      sent.length = 0;
      await save(kept);
      await save(draft({ id: otherId, photos: [] }));
      handlerAnswers = [refusal, results('accepted', 'accepted')];
      const { send } = startDraftSync(holder);
      await send();
      setSystemTime(new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000));
      onOnline?.({ key: null });
      await send();
      expect(sent.map((operation) => operation.payload.artifactId)).toEqual([DRAFT_ID, otherId]);
      const content = refusal === dead ? text : whole;
      const at = NOW.toISOString();
      expect(await stored()).toEqual([{ ...kept, content, sealed: false, refusal: { kind: 'failed', at } }]);

      handlerAnswers = [results('accepted', 'accepted')];
      expect(await sendDraft(holder, DRAFT_ID)).toBe('sent');
    }
  });

  test('an unknown outcome of a newer server is a retry for a server failure and a refusal otherwise', async () => {
    await save(draft({ photos: [] }));
    handlerAnswers = [() => Response.json({ outcome: 'postponed', code: 'later' }, { status: 503 })];
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    handlerAnswers = [results('postponed', 'later')];
    expect(await sendDraft(holder, DRAFT_ID)).toBe('refused');
  });

  test('a draft open in the editor, an incomplete one and one unchanged for more than seven days are not sent by themselves', async () => {
    const old = '2026-11-02T07:59:00.000Z';
    await save(draft({ photos: [] }));
    await save(draft({ id: '9d000000-0000-4000-8000-000000000040', photos: [], ready: false }));
    await save(draft({ id: '9d000000-0000-4000-8000-000000000050', photos: [], updatedAt: old }));
    const close = keepDraftOpen(DRAFT_ID);
    const { send } = startDraftSync(holder);
    await send();
    expect(sent).toEqual([]);

    // Closed, the complete recent draft goes; the person can still send the old one.
    close();
    handlerAnswers = [results('accepted', 'accepted'), results('accepted', 'accepted')];
    await send();
    expect(sent.map((operation) => operation.payload.artifactId)).toEqual([DRAFT_ID]);
    expect(await sendDraft(holder, '9d000000-0000-4000-8000-000000000050')).toBe('sent');
    expect((await stored()).map((entry) => entry.id)).toEqual(['9d000000-0000-4000-8000-000000000040']);
  });

  test("a draft reopened before the first editor's guard is released stays out of the send until the second editor closes too", async () => {
    await save(draft({ photos: [] }));
    const closeFirst = keepDraftOpen(DRAFT_ID);
    const closeSecond = keepDraftOpen(DRAFT_ID);
    const { send } = startDraftSync(holder);
    // The first editor's delayed release, and a second call of it, leave the second editor's guard.
    closeFirst();
    closeFirst();
    await send();
    expect(sent).toEqual([]);

    closeSecond();
    handlerAnswers = [results('accepted', 'accepted')];
    await send();
    expect(sent.map((operation) => operation.payload.artifactId)).toEqual([DRAFT_ID]);
  });

  test('without signal the pass tries once, not once per draft', async () => {
    await save(draft({ photos: [] }));
    await save(draft({ id: '9d000000-0000-4000-8000-000000000040', photos: [] }));
    const noSignal = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));
    // Two passes: the app start and one more trigger.
    handlerAnswers = [noSignal, noSignal];
    const { send } = startDraftSync(holder);
    await send();
    expect(sent.map((operation) => operation.payload.artifactId)).toEqual([DRAFT_ID, DRAFT_ID]);

    // The signal returns: the `online` event sends what waited.
    handlerAnswers = [results('replayed', 'replayed'), results('accepted', 'accepted')];
    onOnline?.({ key: null });
    await send();
    expect(await stored()).toEqual([]);
  });
});

describe('a save sends the state of the draft it decided on', () => {
  test('a draft another tab changed since the save decided is neither uploaded nor sealed, and the send answers changed', async () => {
    const decided = draft({ updatedAt: '2026-11-09T07:30:00.000Z' });
    // Another tab wrote its own text after this save read the draft.
    await save({
      ...decided,
      content: { performedWork: 'Text aus dem anderen Fenster' },
      updatedAt: NOW.toISOString(),
    });
    expect(await sendDraft(holder, DRAFT_ID, decided.updatedAt)).toBe('changed');
    expect(uploads).toEqual([]);
    expect(sent).toEqual([]);
    expect((await stored())[0]).toMatchObject({ sealed: false, refusal: null });
  });

  test("a draft another tab sealed with its own state is not this save's to send", async () => {
    const decided = draft({ photos: [], updatedAt: '2026-11-09T07:30:00.000Z' });
    await save({ ...decided, sealed: true, updatedAt: NOW.toISOString() });
    expect(await sendDraft(holder, DRAFT_ID, decided.updatedAt)).toBe('changed');
    expect(sent).toEqual([]);
  });

  test("an upload cut off while another tab changed the draft answers changed, not waiting, so the form keeps this save's text", async () => {
    const decided = draft({ photos: draft().photos.slice(0, 1) });
    await save(decided);
    uploadAnswers = [
      async () => {
        // Another tab writes its own text while the photo is on its way, then the connection drops.
        await save({
          ...decided,
          content: { performedWork: 'Text aus dem anderen Fenster' },
          updatedAt: '2026-11-09T07:59:00.000Z',
        });
        return { status: 'failed', reason: 'interrupted', transferred: null };
      },
    ];
    expect(await sendDraft(holder, DRAFT_ID, decided.updatedAt)).toBe('changed');
    expect(sent).toEqual([]);
    expect((await stored())[0]).toMatchObject({
      sealed: false,
      content: { performedWork: 'Text aus dem anderen Fenster' },
    });
  });
});

describe('the end of a lost-access draft', () => {
  test("the next person's sync start deletes a former holder's draft seven days after its lost access, without anyone opening the list", async () => {
    const lostAt = new Date(NOW.getTime() - DRAFT_NO_ACCESS_KEPT_MS).toISOString();
    await changeDraftOnDevice(otherPerson, DRAFT_ID, () => ({
      ...draft({ refusal: { kind: 'no_access', at: lostAt } }),
      ...otherPerson,
    }));
    const keptId = '9d000000-0000-4000-8000-000000000013';
    const lostRecently = new Date(NOW.getTime() - DRAFT_NO_ACCESS_KEPT_MS + 60_000).toISOString();
    await changeDraftOnDevice(otherPerson, keptId, () => ({
      ...draft({ id: keptId, refusal: { kind: 'no_access', at: lostRecently } }),
      ...otherPerson,
    }));
    await startDraftSync(holder).send();
    // Read at a time before any lost access ends, so this read deletes nothing itself.
    const left = await listDraftsOnDevice(otherPerson, new Date(0));
    expect(left.map((entry) => entry.id)).toEqual([keptId]);
    expect(uploads).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('the draft belongs to its author and its sending', () => {
  test('a sign-in page of another person since the sync started stops the old tab: no photo leaves and nothing is attached', async () => {
    // The app start's send finds nothing yet.
    await startDraftSync(holder).send();
    await save(draft());
    // The (auth) pages wipe on landing: a coworker signing in on this phone writes the signal.
    storage.set(TODAY_WIPE_KEY, 'coworker-sign-in');
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    expect(uploads).toEqual([]);
    expect(sent).toEqual([]);
    expect((await stored())[0]?.sealed).toBe(false);
  });

  test("every attach names the draft's author, whose session alone may send it", async () => {
    await startDraftSync(holder).send();
    await save(draft({ photos: [] }));
    handlerAnswers = [results('accepted', 'accepted')];
    expect(await sendDraft(holder, DRAFT_ID)).toBe('sent');
    expect(sent[0]?.payload.authorId).toBe(holder.userId);
    expect(sent[0]?.actorUserId).toBe(holder.userId);
  });

  test('an upload that ends after another tab sealed the draft never changes what was sealed', async () => {
    await startDraftSync(holder).send();
    await save(draft());
    let releaseUpload = (): void => undefined;
    uploadAnswers = [
      () =>
        new Promise<UploadAnswer>((resolve) => {
          releaseUpload = () => resolve(savedAs('doc-from-this-tab'));
        }),
    ];
    const sending = sendDraft(holder, DRAFT_ID);
    await until(() => uploads.length === 1);
    // Another tab uploaded both photos and sealed its attach, whose answer it lost.
    await changeDraftOnDevice(holder, DRAFT_ID, (current) =>
      current
        ? {
            ...current,
            sealed: true,
            photos: current.photos.map((photo, index) => ({ ...photo, documentId: `doc-other-${index}` })),
          }
        : null,
    );
    handlerAnswers = [results('replayed', 'replayed')];
    releaseUpload();
    await sending;
    // The resend repeats the sealed content, so the server answers replayed.
    expect(sent[0]?.payload.photos).toEqual([
      { linkId: '9d000000-0000-4000-8000-000000000031', documentId: 'doc-other-0' },
      { linkId: '9d000000-0000-4000-8000-000000000032', documentId: 'doc-other-1' },
    ]);
  });

  test("the tabs of a phone send one after the other: a second tab's sender waits for the draft-send lock", async () => {
    // A lock of one name that grants one holder at a time, in the order asked, as the browser's does.
    const realNavigator: unknown = Reflect.get(globalThis, 'navigator');
    const requested: string[] = [];
    let tail: Promise<unknown> = Promise.resolve();
    Object.assign(globalThis, {
      navigator: {
        locks: {
          request: (name: string, run: () => Promise<unknown>) => {
            requested.push(name);
            const granted = tail.then(run);
            // The next holder waits for this one to end, however it ends; the caller gets its failure.
            tail = granted.then(
              () => 'released',
              () => 'released',
            );
            return granted;
          },
        },
      },
    });
    // A second tab: the same sender module, loaded again with its own in-tab queue.
    const secondTabSpecifier = './draft-sync?tab=2';
    const loaded: unknown = await import(secondTabSpecifier);
    if (!isSenderModule(loaded)) throw new Error('The second tab did not load the sender.');
    const secondTab = loaded;
    try {
      await secondTab.startDraftSync(holder).send();
      await save(draft({ photos: draft().photos.slice(0, 1) }));
      let finishUpload = (): void => undefined;
      uploadAnswers = [
        () =>
          new Promise<UploadAnswer>((resolve) => {
            finishUpload = () => resolve(savedAs('9d000000-0000-4000-8000-000000000041'));
          }),
      ];
      handlerAnswers = [results('accepted', 'accepted')];
      const first = sendDraft(holder, DRAFT_ID);
      await until(() => uploads.length === 1);
      const second = secondTab.sendDraft(holder, DRAFT_ID);
      // The second tab asked for the lock and waits: it neither uploads nor sends while the first holds it.
      await until(() => requested.length >= 2);
      for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
      expect(uploads).toHaveLength(1);
      expect(sent).toEqual([]);
      finishUpload();
      expect(await first).toBe('sent');
      // Once the first send removed the draft, the second finds nothing to send.
      expect(await second).toBe('skipped');
      expect(uploads).toHaveLength(1);
      expect(sent).toHaveLength(1);
      expect(requested.every((name) => name === 'werkflow-draft-send')).toBe(true);
    } finally {
      Object.assign(globalThis, { navigator: realNavigator });
    }
  });

  test('an organization mismatch after a lost answer keeps the seal: the resend repeats the same content', async () => {
    await startDraftSync(holder).send();
    await save(draft({ photos: [] }));
    handlerAnswers = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      results('rejected', 'organization_mismatch'),
    ];
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    expect((await stored())[0]?.sealed).toBe(true);
  });
});

describe('round 2: a send never strands or splits a draft', () => {
  test('a photo another tab adds during an upload is uploaded too before the seal, and the draft goes with all its photos', async () => {
    const [firstPhoto, secondPhoto] = draft().photos;
    if (!firstPhoto || !secondPhoto) throw new Error('The fixture draft holds two photos.');
    await save(draft({ photos: [firstPhoto] }));
    let releaseFirst = (): void => undefined;
    uploadAnswers = [
      () =>
        new Promise<UploadAnswer>((resolve) => {
          releaseFirst = () => resolve(savedAs('doc-1'));
        }),
      () => savedAs('doc-2'),
    ];
    handlerAnswers = [results('accepted', 'accepted')];
    const sending = sendDraft(holder, DRAFT_ID);
    await until(() => uploads.length === 1);
    // Another tab's dialog takes a second photo meanwhile.
    await changeDraftOnDevice(holder, DRAFT_ID, (current) =>
      current ? { ...current, photos: [...current.photos, secondPhoto] } : null,
    );
    releaseFirst();
    expect(await sending).toBe('sent');
    expect(sent[0]?.payload.photos).toEqual([
      { linkId: '9d000000-0000-4000-8000-000000000031', documentId: 'doc-1' },
      { linkId: '9d000000-0000-4000-8000-000000000032', documentId: 'doc-2' },
    ]);
  });

  test('a sign-out or sign-in in another tab during an upload aborts the transfer, and nothing is attached', async () => {
    await save(draft());
    let failUpload = (): void => undefined;
    uploadAnswers = [
      () =>
        new Promise<UploadAnswer>((resolve) => {
          failUpload = () => resolve({ status: 'failed', reason: 'interrupted', transferred: null });
        }),
    ];
    const sending = sendDraft(holder, DRAFT_ID);
    await until(() => uploads.length === 1);
    storage.set(TODAY_WIPE_KEY, 'coworker-sign-in');
    onStorage?.({ key: TODAY_WIPE_KEY });
    expect(uploadSignals[0]?.aborted).toBe(true);
    failUpload();
    expect(await sending).toBe('waiting');
    expect(uploads.length).toBe(1);
    expect(sent).toEqual([]);
  });
});

describe('round 3: a queued send stays with the person it was queued for', () => {
  test("a send of one person queued behind another tab's lock does nothing after a sign-in of another person took over the tab", async () => {
    const realNavigator: unknown = Reflect.get(globalThis, 'navigator');
    let releaseLock = (): void => undefined;
    const lockHeld = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    Object.assign(globalThis, {
      navigator: {
        locks: {
          request: async (_name: string, run: () => Promise<unknown>) => {
            await lockHeld;
            return run();
          },
        },
      },
    });
    try {
      await save(draft());
      const queued = sendDraft(holder, DRAFT_ID);
      // A sign-in of a coworker writes the wipe signal, and the page names the coworker.
      storage.set(TODAY_WIPE_KEY, 'coworker-sign-in');
      startDraftSync(otherPerson);
      releaseLock();
      expect(await queued).toBe('waiting');
      expect(uploads).toEqual([]);
      expect(sent).toEqual([]);
    } finally {
      Object.assign(globalThis, { navigator: realNavigator });
    }
  });
});

describe('round 4: an account switch around the seal or the attach', () => {
  test('a switch while the seal is written sends nothing', async () => {
    await save(draft({ photos: [] }));
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (typeof value === 'object' && value !== null && Reflect.get(value, 'sealed') === true) {
        storage.set(TODAY_WIPE_KEY, 'coworker-sign-in');
        startDraftSync(otherPerson);
      }
      return put.call(this, value, key);
    };
    try {
      expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    expect(sent).toEqual([]);
  });

  test("a refusal that answers another person's session never marks the author's draft as lost", async () => {
    await save(draft({ photos: [] }));
    handlerAnswers = [
      () => {
        // The coworker's sign-in lands while the attach is on its way.
        storage.set(TODAY_WIPE_KEY, 'coworker-sign-in');
        startDraftSync(otherPerson);
        return Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 });
      },
    ];
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    startDraftSync(holder);
    expect((await stored())[0]?.refusal).toBeNull();
  });
});

describe('round 5: an account switch on the photo refusal path', () => {
  test("a switch while a refused photo is written never lets the next person's access read mark the author's draft", async () => {
    await save(draft());
    uploadAnswers = [() => ({ status: 'failed', reason: 'refused', transferred: null })];
    accessAnswer = { success: false, error: 'not_authorized' };
    const put = IDBObjectStore.prototype.put;
    let switched = false;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (!switched) {
        switched = true;
        storage.set(TODAY_WIPE_KEY, 'coworker-sign-in');
        startDraftSync(otherPerson);
      }
      return put.call(this, value, key);
    };
    try {
      expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    startDraftSync(holder);
    expect((await stored())[0]?.refusal).toBeNull();
    expect(accessReads).toEqual([]);
  });
});

describe("the upload names the draft's author", () => {
  test("every photo upload names the draft's author, and a refusal for another person's session leaves the draft waiting, unmarked", async () => {
    await save(draft());
    uploadAnswers = [() => ({ status: 'failed', reason: 'uploader_changed', transferred: null })];
    accessAnswer = { success: false, error: 'not_authorized' };
    expect(await sendDraft(holder, DRAFT_ID)).toBe('waiting');
    expect(uploads[0]?.expectedUploaderId).toBe(holder.userId);
    expect(accessReads).toEqual([]);
    expect(sent).toEqual([]);
    expect((await stored())[0]?.refusal).toBeNull();
  });
});
