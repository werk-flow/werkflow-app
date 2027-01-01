import { expect, test } from 'bun:test';
import { anna, app, JOB, newPhone, quiet } from './fixtures';

// On Android the phone can end the app while the camera is open. The camera's file then lies in the
// picker's cache folder, and only the report that opened the camera may still ask for it.
type Phone = ReturnType<typeof newPhone>;
type Running = ReturnType<typeof app>;

/** A file in the picker's own cache folder, with a customer's home on it. */
const pickerFile = (phone: Phone): string => {
  const uri = `file:///cache/ImagePicker/${crypto.randomUUID()}.jpeg`;
  phone.disk.cache.set(uri, 2_000_000);
  return uri;
};

/** Another start of the app on the same phone: only what was stored is left. */
const restart = async (phone: Phone): Promise<Running> => {
  const running = app(phone);
  await quiet();
  return running;
};

/** Anna opens the camera for a report, and the phone ends the app before the picture is in it. */
async function endedInCamera(platform?: Parameters<typeof newPhone>[0]) {
  const phone = newPhone(platform);
  const running = app(phone);
  await running.signIn('anna');
  const report = running.reports.start({ jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null });
  if (!report) throw new Error('Nobody is signed in.');
  expect(await running.reports.write({ ...report, form: { ...report.form, picking: true } })).toBe(true);
  return { phone, running, report, left: pickerFile(phone) };
}

const ends: Record<string, (running: Running) => Promise<unknown>> = {
  'the app just ended': async () => undefined,
  'its person lost access': async ({ phone, client }) => {
    phone.server.members.clear();
    await client.checkAccess();
  },
  'its person signed out': async ({ session }) => session.signOutHere(),
  'another person took the phone over': async ({ session, signIn }) => {
    session.signOutHere();
    await signIn('ben');
  },
};

test.each(Object.keys(ends))('a picker file no report waits for is gone after a start: %s', async (end) => {
  const phone = newPhone();
  const running = app(phone);
  await running.signIn('anna');
  await ends[end]?.(running);
  await quiet();
  pickerFile(phone);
  await restart(phone);
  expect(phone.disk.cache.size).toBe(0);
});

test('a picture stays over the start until its person took it back, and then its file goes', async () => {
  const { phone, left } = await endedInCamera();
  const running = await restart(phone);
  await running.signIn('anna');
  expect(phone.disk.cache.has(left)).toBe(true);
  const report = running.reports.opening({ jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null });
  if (!report?.form.picking) throw new Error('The report forgot its camera.');
  expect(await running.reports.canRecover(report)).toBe(true);
  // The picker hands out a copy. The camera's own file stays behind it.
  const copy = pickerFile(phone);
  const now = { ...report, form: { ...report.form, picking: undefined } };
  expect(await running.reports.addPhotos(now, [{ uri: copy }], true)).toEqual({ problem: null, left: [] });
  await running.comeBack();
  expect(phone.disk.cache.size).toBe(0);
  expect(phone.disk.kept.size).toBe(1);
});

test('a picture stays while its person is signed out and another one uses the phone', async () => {
  const { phone, running, left } = await endedInCamera();
  running.session.signOutHere();
  const next = await restart(phone);
  await next.signIn('ben');
  expect(phone.disk.cache.has(left)).toBe(true);
});

test('an iPhone never hands a picture out again, so the next start deletes it', async () => {
  const { phone } = await endedInCamera('ios');
  await restart(phone);
  expect(phone.disk.cache.size).toBe(0);
});

test.each(['ios', 'android'] as const)(
  'a picture the picker just handed out stays while its import begins: %s',
  async (platform) => {
    const { phone, running, report, left } = await endedInCamera(platform);
    const { pickerFiles } = phone.files;
    const handOver = async () => {
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
      const now = { ...report, form: { ...report.form, picking: undefined } };
      return running.reports.addPhotos(now, [{ uri: left }], true);
    };
    let saved: ReturnType<typeof handOver> | undefined;
    // The clean-up lists the folder after the picker closed and before the report took the picture.
    phone.files.pickerFiles = async () => {
      const listed = await pickerFiles();
      saved ??= handOver();
      return listed;
    };
    await running.photos.tidy();
    expect(await saved).toEqual({ problem: null, left: [] });
    expect(phone.disk.kept.size).toBe(1);
  },
);

test('a picture goes with the access to its report', async () => {
  const { phone, running } = await endedInCamera();
  phone.server.members.clear();
  await running.client.checkAccess();
  await quiet();
  await restart(phone);
  expect(phone.disk.cache.size).toBe(0);
});

test('a picture goes with its deleted report', async () => {
  const { phone } = await endedInCamera();
  const running = await restart(phone);
  await running.signIn('anna');
  const [report] = await running.reportStore.read(anna);
  if (!report) throw new Error('No report.');
  expect(await running.reports.remove(report.reportId)).toBe(true);
  expect(phone.disk.cache.size).toBe(0);
});

test('a file a live import still holds stays, and goes once the import is given up', async () => {
  const phone = newPhone();
  const running = app(phone);
  await running.signIn('anna');
  const report = running.reports.start({ jobId: JOB, jobLabel: 'Auftrag 1', startedAt: null });
  if (!report) throw new Error('Nobody is signed in.');
  phone.disk.meddle = (step) => {
    if (step === 'keep') throw new Error('disk full');
  };
  const held = pickerFile(phone);
  // The iPhone can name the same file with and without `/private`.
  const uri = held.replace('file:///', 'file:///private/');
  phone.disk.cache.set(uri, 2_000_000);
  expect((await running.reports.addPhotos(report, [{ uri }])).left).toHaveLength(1);
  await running.comeBack();
  expect(phone.disk.cache.has(held)).toBe(true);
  expect(await running.reports.discardPhotos(report)).toBe(true);
  expect(phone.disk.cache.size).toBe(0);
});

test('a database that does not answer deletes nothing, and the next start does', async () => {
  const phone = newPhone();
  const left = pickerFile(phone);
  phone.database.phone.meddle = () => {
    throw new Error('database is locked');
  };
  await restart(phone);
  expect(phone.disk.cache.has(left)).toBe(true);
  phone.database.phone.meddle = () => undefined;
  await restart(phone);
  expect(phone.disk.cache.size).toBe(0);
});
