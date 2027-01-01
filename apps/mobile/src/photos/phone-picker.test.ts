import { expect, mock, test } from 'bun:test';

const events: string[] = [];
let pending: unknown = { assets: [{ uri: 'cache/old.jpg', fileName: 'old.jpg' }] };
let isDeleted = false;
mock.module('expo-image-picker', () => ({
  getPendingResultAsync: async () => {
    events.push('read');
    if (isDeleted) throw new Error('ENOENT');
    return pending;
  },
  launchCameraAsync: async () => ({ assets: [] }),
  launchImageLibraryAsync: async () => ({ assets: [] }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  UIImagePickerPreferredAssetRepresentationMode: {},
}));
const { pickForReport } = await import('./phone-picker');

test('only the persisted picker owner reads a pending result, and a new pick cannot claim an old result', async () => {
  const discard = async (uri: string) => void events.push(uri);
  const mark = async () => {
    events.push('mark');
    return true;
  };
  expect(
    await pickForReport(
      null,
      async () => false,
      () => true,
      discard,
    ),
  ).toBeNull();
  expect(events).toEqual([]);
  expect(
    await pickForReport(
      null,
      async () => true,
      () => true,
      discard,
    ),
  ).toEqual([{ uri: 'cache/old.jpg', name: 'old.jpg' }]);
  events.length = 0;
  const fresh = async () => {
    events.push('launch');
    return [];
  };
  expect(await pickForReport(fresh, mark, () => true, discard)).toEqual([]);
  expect(events).toEqual(['read', 'cache/old.jpg', 'mark', 'launch']);
});

test('a leftover whose file is deleted already keeps no new camera shut', async () => {
  const open = (pick: (() => Promise<[]>) | null) =>
    pickForReport(
      pick,
      async () => true,
      () => true,
      async () => undefined,
    );
  isDeleted = true;
  try {
    expect(await open(async () => [])).toEqual([]);
    expect(await open(null)).toBe('failed');
  } finally {
    isDeleted = false;
    events.length = 0;
  }
});

test('a recovered picker error is distinct from cancellation and an empty result', async () => {
  const recover = () =>
    pickForReport(
      null,
      async () => true,
      () => true,
      async () => undefined,
    );
  const original = pending;
  try {
    pending = null;
    expect(await recover()).toEqual([]);
    pending = { assets: null, canceled: true };
    expect(await recover()).toEqual([]);
    pending = { code: 'failed', message: 'picker failed' };
    expect(await recover()).toBe('failed');
  } finally {
    pending = original;
    events.length = 0;
  }
});
