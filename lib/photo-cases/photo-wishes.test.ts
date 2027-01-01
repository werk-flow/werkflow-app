import { expect, spyOn, test } from 'bun:test';
import type { ActionResult } from '@/lib/action-result';
import type { CustomerPhotoName } from './customer-client';
import type { UnsettledPhoto } from './customer-draft';
import type { PhotoVerdict } from './photo-check';
import { PhotoWishes, unsettledOf } from './photo-wishes';

// What the page keeps for each photo it asks for: a reload forgets no removal, and sending waits for every call.

const DEVICE = { topic: 'heizung', slot: 'geraet' } as const;
const PLATE = { topic: 'heizung', slot: 'typenschild' } as const;
const stored: CustomerPhotoName = { ...DEVICE, id: 'stored' };
const picture = async () => new Blob(['picture']);
const LOST: ActionResult = { success: false, error: 'unavailable' };

/** Lets everything that waited for an answer go on. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** The page's photos, whose calls wait in order until the test answers them. */
function open(listed: readonly CustomerPhotoName[] = [], unsettled: readonly UnsettledPhoto[] = []) {
  const calls: { kind: 'store' | 'remove'; id: string; answer: (result: ActionResult) => void }[] = [];
  const hold = (kind: 'store' | 'remove', id: string) =>
    new Promise<ActionResult>((answer) => calls.push({ kind, id, answer }));
  const checks = new Map<string, (verdict: PhotoVerdict) => void>();
  const photos = new PhotoWishes('token', listed, unsettled, {
    storePhoto: (_token, { id }) => hold('store', id),
    removePhoto: (_token, id) => hold('remove', id),
    checkPhoto: (_token, id) => new Promise((resolve) => checks.set(id, resolve)),
  });
  return {
    photos,
    calls: () => calls.map(({ kind, id }) => [kind, id]),
    /** Answers a call and lets everything that waited for it go on. */
    answer: async (call: number, result: ActionResult) => {
      calls[call]?.answer(result);
      await flush();
    },
    /** Answers the check of the photo with this id, which must have been asked for. */
    checked: async (id: string, verdict: PhotoVerdict) => {
      const resolve = checks.get(id);
      if (!resolve) throw new Error(`no check was asked for ${id}`);
      resolve(verdict);
      await flush();
    },
    unsettled: () => unsettledOf(photos.read()),
  };
}

/** Whether a promise has ended, without waiting for it. */
function watch(promise: Promise<unknown>) {
  const watched = { ended: false };
  void promise.then(() => (watched.ended = true));
  return watched;
}

test('a removal is kept from the press on, and a reload repeats it before sending', async () => {
  const first = open([stored]);
  expect(first.unsettled()).toEqual([]);
  first.photos.remove(DEVICE);
  const unsettled = [{ ...stored, wanted: false }];
  expect(first.unsettled()).toEqual(unsettled);
  await first.answer(0, LOST);
  expect(first.unsettled()).toEqual(unsettled);

  const reloaded = open([stored], first.unsettled());
  expect(reloaded.photos.photoOf(DEVICE)).toBeUndefined();
  expect(reloaded.photos.progressOf(DEVICE)).toBe('undeleted');
  const settled = reloaded.photos.settle('heizung');
  expect(reloaded.calls()).toEqual([['remove', 'stored']]);
  await reloaded.answer(0, { success: true });
  expect(await settled).toBeNull();
  expect(reloaded.photos.progressOf(DEVICE)).toBe('none');
  expect(reloaded.unsettled()).toEqual([]);
});

test('a place is taken while a removal runs or failed, and free when a reload interrupted it', async () => {
  const { photos, answer } = open([stored]);
  photos.remove(DEVICE);
  expect(photos.isTaken(DEVICE)).toBe(true);
  await answer(0, LOST);
  expect(photos.isTaken(DEVICE)).toBe(true);
  photos.remove(DEVICE);
  await answer(1, { success: true });
  expect(photos.isTaken(DEVICE)).toBe(false);
  // The server had removed it, only the answer was lost: nothing runs that could free the place later.
  expect(open([], [{ ...stored, wanted: false }]).photos.isTaken(DEVICE)).toBe(false);
});

test('a removed, replaced or refused photo needs a new choice, even after reconnecting', async () => {
  for (const error of ['photo_missing', 'photo_refused', 'photo_too_large']) {
    const { photos, calls, answer } = open();
    photos.choose(DEVICE, picture);
    await flush();
    await answer(0, { success: false, error });
    expect(photos.photoOf(DEVICE)?.remedy, error).toBe('another');
    photos.reconnect();
    await flush();
    expect(calls(), error).toHaveLength(1);
  }
});

test('a late photo_missing after removal leaves no failed photo to show or retry', async () => {
  const { photos, calls, answer, unsettled } = open();
  photos.choose(DEVICE, picture);
  await flush();
  const photo = photos.photoOf(DEVICE);
  if (!photo) throw new Error('The chosen photo is missing before removal.');
  photos.remove(DEVICE);
  await answer(0, { success: false, error: 'photo_missing' });
  expect(photos.photoOf(DEVICE)).toBeUndefined();
  expect(calls()).toEqual([
    ['store', photo.id],
    ['remove', photo.id],
  ]);
  await answer(1, { success: true });
  photos.reconnect();
  expect(photos.progressOf(DEVICE)).toBe('none');
  expect(photos.isHeldBack('heizung', [])).toBe(false);
  expect(unsettled()).toEqual([]);
  expect(calls()).toHaveLength(2);
});

test('a removal that fails again is the reason why nothing is sent', async () => {
  const { photos, answer } = open([stored], [{ ...stored, wanted: false }]);
  const settled = photos.settle('heizung');
  await answer(0, { success: false, error: 'too_many_for_link' });
  expect(await settled).toBe('too_many_for_link');
});

test('a reload keeps the photo in the place of a removed one apart from it', () => {
  const other = { ...DEVICE, id: 'other' };
  const kept = [
    { ...other, wanted: true },
    { ...stored, wanted: false },
  ];
  for (const unsettled of [kept, kept.toReversed()]) {
    const page = open([stored], unsettled);
    expect(page.photos.photoOf(DEVICE)).toMatchObject({ id: 'other', state: 'failed', remedy: 'another' });
    expect(page.unsettled()).toHaveLength(2);
  }
  // The other one had arrived, which put it in the place of the first.
  const arrived = open([other], kept);
  expect(arrived.photos.photoOf(DEVICE)).toMatchObject({ id: 'other', state: 'stored' });
  expect(arrived.photos.missingOf('heizung')).toEqual([]);
});

test('settling waits for an upload the returning connection starts again, also twice in a row', async () => {
  const { photos, calls, answer } = open();
  photos.choose(DEVICE, picture);
  photos.choose(PLATE, picture);
  await flush();
  const settled = photos.settle('heizung');
  const waiting = watch(settled);
  await answer(0, LOST);
  photos.reconnect();
  photos.reconnect();
  expect(calls()).toHaveLength(3);
  await answer(2, LOST);
  photos.reconnect();
  expect(calls()).toHaveLength(4);
  await answer(1, { success: true });
  expect(waiting.ended).toBe(false);
  expect(photos.missingOf('heizung')).toMatchObject([{ ...DEVICE, state: 'uploading' }]);
  await answer(3, { success: true });
  expect(await settled).toBeNull();
  expect(photos.missingOf('heizung')).toEqual([]);
});

test('the returning connection sends every photo it had stopped again, not only the first', async () => {
  const { photos, calls, answer } = open();
  photos.choose(DEVICE, picture);
  photos.choose(PLATE, picture);
  await flush();
  await answer(0, LOST);
  await answer(1, LOST);
  const lost = calls();
  photos.reconnect();
  await flush();
  // Each of the two once more; which goes first does not matter.
  expect(calls().slice(lost.length).toSorted()).toEqual(lost.toSorted());
  await answer(2, { success: true });
  await answer(3, { success: true });
  expect(photos.missingOf('heizung')).toEqual([]);
});

test('a removal the returning connection repeated while sending waits is no reason any more', async () => {
  const { photos, calls, answer } = open([stored]);
  photos.choose(PLATE, picture);
  photos.remove(DEVICE);
  await flush();
  const settled = photos.settle('heizung');
  const removal = calls().findIndex(([kind]) => kind === 'remove');
  await answer(removal, LOST);
  photos.reconnect();
  await answer(2, { success: true });
  await answer(1 - removal, { success: true });
  expect(await settled).toBeNull();
});

test('a photo keeps when it failed last, and one a reload interrupted has no such moment', async () => {
  const { photos, answer } = open([], [{ ...PLATE, id: 'interrupted', wanted: true }]);
  photos.choose(DEVICE, picture);
  await flush();
  const clock = spyOn(performance, 'now').mockReturnValue(5000);
  await answer(0, LOST);
  expect(photos.photoOf(DEVICE)?.failedAt).toBe(5000);
  photos.reconnect();
  clock.mockReturnValue(9000);
  await answer(1, LOST);
  clock.mockRestore();
  expect(photos.photoOf(DEVICE)?.failedAt).toBe(9000);
  expect(photos.photoOf(PLATE)).toMatchObject({ state: 'failed' });
  expect(photos.photoOf(PLATE)?.failedAt).toBeUndefined();
});

test('sending is held back by a lost photo nobody left behind, and by a removal from its failure to its repeat', async () => {
  const { photos, answer } = open([stored]);
  photos.choose(PLATE, picture);
  await flush();
  expect(photos.isHeldBack('heizung', [])).toBe(false);
  await answer(0, LOST);
  const id = photos.photoOf(PLATE)?.id ?? '';
  expect(photos.isHeldBack('heizung', [])).toBe(true);
  expect(photos.isHeldBack('heizung', [id])).toBe(false);
  expect(photos.isHeldBack('bad', [])).toBe(false);

  photos.remove(DEVICE);
  expect(photos.isHeldBack('heizung', [id])).toBe(false);
  expect(photos.progressOf(DEVICE)).toBe('removing');
  await answer(1, LOST);
  expect(photos.isHeldBack('heizung', [id])).toBe(true);
  expect(photos.progressOf(DEVICE)).toBe('undeleted');
  photos.reconnect();
  expect(photos.isHeldBack('heizung', [id])).toBe(false);
  expect(photos.progressOf(DEVICE)).toBe('removing');
  // The photo step goes on saying that it is not removed yet.
  expect(photos.undeletedOf(DEVICE)).toBe(true);
});

/** Chooses a photo of the plate, stores it as the call at `index`, and gives back its id. */
async function storePlate({ photos, answer }: ReturnType<typeof open>, index: number): Promise<string> {
  photos.choose(PLATE, picture);
  await flush();
  await answer(index, { success: true });
  return photos.photoOf(PLATE)?.id ?? '';
}

test('sending waits for no check, and a check that is missing says nothing', async () => {
  const page = open();
  const id = await storePlate(page, 0);
  expect(page.photos.photoOf(PLATE)).toMatchObject({ state: 'stored', check: 'running' });
  expect(await page.photos.settle('heizung')).toBeNull();
  await page.checked(id, null);
  expect(page.photos.photoOf(PLATE)).toMatchObject({ state: 'stored', check: null });
  expect(page.photos.openRequestOf(PLATE)).toBeNull();
});

test('a better photo is asked for once: the next one is taken as it is', async () => {
  const page = open();
  await page.checked(await storePlate(page, 0), 'unscharf');
  expect(page.photos.openRequestOf(PLATE)).toBe('unscharf');
  const second = await storePlate(page, 1);
  expect(page.photos.photoOf(PLATE)?.check).toBeUndefined();
  await page.checked(second, 'unscharf');
  expect(page.photos.photoOf(PLATE)?.check).toBeUndefined();
  expect(page.photos.openRequestOf(PLATE)).toBeNull();
});

test('the late answer to a replaced or removed photo changes nothing', async () => {
  const page = open();
  const first = await storePlate(page, 0);
  const second = await storePlate(page, 1);
  await page.checked(first, 'unscharf');
  expect(page.photos.photoOf(PLATE)).toMatchObject({ id: second, check: 'running' });
  expect(page.photos.openRequestOf(PLATE)).toBeNull();
  page.photos.remove(PLATE);
  await page.checked(second, 'zu_dunkel');
  expect(page.photos.photoOf(PLATE)).toBeUndefined();
  expect(page.photos.openRequestOf(PLATE)).toBeNull();
});

test('a request counts as seen only after it stood for a second', async () => {
  const now = spyOn(performance, 'now').mockReturnValue(5000);
  const page = open();
  await page.checked(await storePlate(page, 0), 'abgeschnitten');
  now.mockReturnValue(5999);
  page.photos.goOn(PLATE, 0);
  expect(page.photos.openRequestOf(PLATE)).toBe('abgeschnitten');
  // The answer came while another step was open: this one shows it only since it opened.
  now.mockReturnValue(8999);
  page.photos.goOn(PLATE, 8000);
  expect(page.photos.openRequestOf(PLATE)).toBe('abgeschnitten');
  now.mockReturnValue(9000);
  page.photos.goOn(PLATE, 8000);
  expect(page.photos.openRequestOf(PLATE)).toBeNull();
  now.mockRestore();
});

test('what the office asked for later is checked by nobody, and a photo the server lost is sent again as the same one', async () => {
  const further = { topic: 'nachgereicht', slot: 'eins' } as const;
  const kept: CustomerPhotoName = { topic: 'nachgereicht', slot: 'zwei', id: 'kept' };
  const { photos, calls, answer } = open([kept]);
  photos.choose(further, picture);
  await flush();
  await answer(0, { success: true });
  const id = photos.photoOf(further)?.id;
  expect(photos.photoOf(further)?.state).toBe('stored');
  expect(photos.photoOf(further)?.check).toBeUndefined();

  photos.lose('nachgereicht');
  expect(photos.photoOf(further)).toMatchObject({ id, state: 'failed', remedy: 'retry' });
  // A reload took the picture of this one along.
  expect(photos.photoOf(kept)).toMatchObject({ id: 'kept', state: 'failed', remedy: 'another' });
  photos.reconnect();
  await flush();
  expect(calls()).toEqual(Array.from({ length: 2 }, () => ['store', String(id)]));
});
