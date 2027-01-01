import { expect, mock, test } from 'bun:test';
import { anna, app, JOB, newPhone } from './fixtures';
import type { Picked } from './phone-picker';
import type { OpenReport } from '../reports/reports';

const folder = {
  clear: async () => void events.push('clear'),
  empty: async () => true,
  recover: async () => null,
};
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
const { pickForReport, takePicture, choosePictures } = await import('./phone-picker');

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
      folder,
    ),
  ).toBeNull();
  expect(events).toEqual([]);
  expect(
    await pickForReport(
      null,
      async () => true,
      () => true,
      discard,
      folder,
    ),
  ).toEqual([{ uri: 'cache/old.jpg', name: 'old.jpg' }]);
  events.length = 0;
  const fresh = async () => {
    events.push('launch');
    return [];
  };
  expect(await pickForReport(fresh, mark, () => true, discard, folder)).toEqual([]);
  expect(events).toEqual(['clear', 'read', 'cache/old.jpg', 'mark', 'launch']);
});

test('a leftover whose file is deleted already keeps no new camera shut', async () => {
  const open = (pick: (() => Promise<[]>) | null) =>
    pickForReport(
      pick,
      async () => true,
      () => true,
      async () => undefined,
      folder,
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
      folder,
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

type Running = ReturnType<typeof app>;
const work = { jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null };
const freshReport = (running: Running) => {
  const report = running.reports.start(work);
  if (!report) throw new Error('No report');
  return report;
};
function pick(running: Running, report: OpenReport, launch: (() => Promise<Picked>) | null) {
  return pickForReport(
    launch,
    (claim = true) =>
      launch
        ? running.reports.write({ ...report, form: { ...report.form, picking: claim || undefined } })
        : running.reports.canRecover(report, claim),
    running.session.bindQuestion(),
    running.phone.files.removeSource,
    running.reports.picker,
  );
}
const oldFile = 'file:///cache/ImagePicker/old.jpeg';
const newFile = 'file:///cache/ImagePicker/new.jpeg';
async function handover() {
  pending = null;
  const phone = newPhone();
  const running = app(phone);
  await running.signIn('anna');
  const first = freshReport(running);
  await running.reports.write({ ...first, form: { ...first.form, picking: true } });
  phone.disk.cache.set(oldFile, 500);
  running.session.signOutHere();
  await running.signIn('ben');
  return { phone, running, first, next: freshReport(running) };
}

test('the only complete photo after Android ended the app joins the draft that opened the camera', async () => {
  const { phone, running, next } = await handover();
  const opened = await pick(running, next, async () => {
    phone.disk.cache.set(newFile, 800);
    return [];
  });
  expect(opened).toEqual([]);
  const back = app(phone);
  await back.signIn('ben');
  const report = await back.reports.open(next.reportId);
  if (!report?.form.picking) throw new Error('Claim lost on reopening');
  const recovered = await pick(back, report, null);
  expect(recovered).toEqual([{ uri: newFile, name: undefined }]);
  if (!recovered || typeof recovered === 'string') throw new Error('No photo');
  await back.reports.addPhotos({ ...report, form: { ...report.form, picking: undefined } }, recovered, true);
  expect((await back.reportStore.read(report.owner))[0]?.photos).toMatchObject([{ sizeBytes: 800 }]);
  expect(phone.disk.cache.size).toBe(0);
});

test('a failed release of the old claim leaves its file and Expo result alone and opens nothing', async () => {
  const { phone, running, next } = await handover();
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('UPDATE reports SET form')) throw new Error('locked');
  };
  pending = { assets: [{ uri: oldFile }] };
  const launch = mock(async (): Promise<[]> => []);
  const before = events.length;
  expect(await pick(running, next, launch)).toBeNull();
  expect(events).toHaveLength(before);
  expect(launch).not.toHaveBeenCalled();
  expect(phone.disk.cache.has(oldFile)).toBe(true);
});

test.each(['release', 'delete', 'claim', 'launch'])(
  'an interruption after %s never gives the old file to the next person',
  async (step) => {
    const { phone, running, first, next } = await handover();
    const seen: string[] = [];
    const claims: boolean[] = [];
    const files = phone.files;
    const list = files.pickerFiles;
    files.pickerFiles = async (...args) => {
      const entries = await list(...args);
      const stage = entries.length ? 'release' : 'delete';
      seen.push(stage);
      claims.push(
        await running.reportStore.canRecover(anna, first.reportId),
        await running.reports.canRecover(next),
      );
      if (step === stage) running.session.signOutHere();
      return entries;
    };
    const launch = mock(async (): Promise<[]> => {
      seen.push('launch');
      return [];
    });
    await pickForReport(
      launch,
      async (claim = true) => {
        const saved = await running.reports.write({ ...next, form: { ...next.form, picking: claim } });
        seen.push('claim');
        if (step === 'claim') running.session.signOutHere();
        return saved;
      },
      running.session.bindQuestion(),
      files.removeSource,
      running.reports.picker,
    );
    files.pickerFiles = list;
    expect(seen).toContain(step);
    expect(claims).not.toContain(true);
    expect(launch).toHaveBeenCalledTimes(step === 'launch' ? 1 : 0);
    const back = app(phone);
    await back.signIn('ben');
    await back.photos.tidy();
    expect(phone.disk.cache.size).toBe(0);
    expect(await pick(back, next, null)).toEqual(step === 'claim' || step === 'launch' ? [] : null);
    expect(await back.reportStore.canRecover(anna, first.reportId)).toBe(false);
  },
);

test.each(['camera', 'library'])(
  'the %s opens without a claim while a different import holds a file',
  async (kind) => {
    const { phone, running, next } = await handover();
    const held = freshReport(running);
    phone.disk.meddle = (step) => {
      if (step === 'keep') throw new Error('full');
    };
    expect((await running.reports.addPhotos(held, [{ uri: oldFile }])).left).toHaveLength(1);
    const launch = mock(kind === 'camera' ? takePicture : () => choosePictures(1));
    expect(await pick(running, next, launch)).toEqual([]);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(phone.disk.cache.has(oldFile)).toBe(true);
    expect(await running.reports.canRecover(next)).toBe(false);
    const back = app(phone);
    await back.signIn('ben');
    expect(await pick(back, next, null)).toBeNull();
    expect(await pick(back, held, null)).toBeNull();
  },
);

test.each(['legacy', 'rollback'])('a %s claim can recover through Expo alone', async (kind) => {
  const { running, next } = await handover();
  if (kind === 'rollback') await running.reports.write({ ...next, form: { ...next.form, picking: true } });
  await running.device.use(async (db) => {
    await db.exec("UPDATE reports SET form=json_remove(form,'$.picking')");
    await db.run(
      `INSERT INTO reports(report_id,user_id,organization_id,job_id,form,state,since,changed_at)
      VALUES(?,?,?,?,?,'draft','old','old')
      ON CONFLICT(report_id) DO UPDATE SET form=excluded.form,changed_at=excluded.changed_at`,
      [
        next.reportId,
        next.owner.userId,
        next.owner.organizationId,
        next.jobId,
        JSON.stringify({ ...next.form, picking: true }),
      ],
    );
  });
  expect(await running.reports.canRecover(next, true)).toBe(false);
  expect(await pick(running, next, null)).toEqual([]);
  pending = { assets: [{ uri: newFile }] };
  expect(await pick(running, next, null)).toEqual([{ uri: newFile, name: undefined }]);
});

test('autosave clears the empty-folder mark', async () => {
  const { running, next } = await handover();
  await pick(running, next, async () => []);
  const mark = () =>
    running.device.use((db) =>
      db.first('SELECT picker_emptied_at = changed_at AS matches FROM reports WHERE report_id=?', [
        next.reportId,
      ]),
    );
  expect(await mark()).toEqual({ matches: 1 });
  await running.reports.write(next);
  expect(await mark()).toEqual({ matches: null });
});

test('the owner, organization and report must match even when a complete camera file exists', async () => {
  const { running, phone, first, next } = await handover();
  await pick(running, next, async () => []);
  phone.disk.cache.set(newFile, 700);
  for (const other of [
    first,
    { ...next, owner: anna },
    { ...next, owner: { ...next.owner, organizationId: crypto.randomUUID() } },
    freshReport(running),
  ]) {
    expect(await pick(running, other, null)).toBeNull();
  }
  expect(await pick(running, next, null)).toEqual([{ uri: newFile, name: undefined }]);
});

test('a superseded revision cannot save the recovered photo and the next start drops the source', async () => {
  const { phone, running, next } = await handover();
  await pick(running, next, async () => []);
  phone.disk.cache.set(newFile, 700);
  const stale = { ...next, form: { ...next.form, revisionId: crypto.randomUUID() } };
  const recovered = await pick(running, stale, null);
  if (!recovered || typeof recovered === 'string' || !recovered.length) throw new Error('No selection');
  expect((await running.reports.addPhotos(stale, recovered, true)).problem).toBe('not_saved');
  expect((await running.reportStore.read(next.owner))[0]?.photos).toEqual([]);
  await app(phone).photos.tidy();
  expect(phone.disk.cache.has(newFile)).toBe(false);
});

test('a store that fails only at the folder check keeps the claim and its photo', async () => {
  const { phone, running, next } = await handover();
  await pick(running, next, async () => []);
  phone.disk.cache.set(newFile, 700);
  phone.database.phone.meddle = (sql) => {
    if (sql.includes('picker_emptied_at = changed_at')) throw new Error('database is locked');
  };
  expect(await pick(running, next, null)).toBeNull();
  phone.database.phone.meddle = () => undefined;
  await running.photos.tidy();
  expect(await pick(running, next, null)).toEqual([{ uri: newFile, name: undefined }]);
});

test('an old Expo result whose file cannot be deleted opens the camera without a claim', async () => {
  const { phone, running, next } = await handover();
  pending = { assets: [{ uri: oldFile }] };
  phone.files.removeSource = async () => {
    throw new Error('busy');
  };
  const launch = mock(async (): Promise<[]> => []);
  expect(await pick(running, next, launch)).toEqual([]);
  expect(launch).toHaveBeenCalledTimes(1);
  expect(phone.disk.cache.has(oldFile)).toBe(true);
  expect(await running.reports.canRecover(next)).toBe(false);
});

test('a save in progress never holds the iPhone camera back', async () => {
  pending = null;
  const phone = newPhone('ios');
  const running = app(phone);
  await running.signIn('ben');
  phone.disk.cache.set(oldFile, 500);
  const started = Promise.withResolvers<void>();
  const slow = Promise.withResolvers<null>();
  phone.files.keep = () => {
    started.resolve();
    return slow.promise;
  };
  const saving = running.reports.addPhotos(freshReport(running), [{ uri: oldFile }]);
  await started.promise;
  // The save ends only once the camera is open.
  const opened = await pick(running, freshReport(running), async () => {
    slow.resolve(null);
    return [];
  });
  expect(opened).toEqual([]);
  await saving;
});
