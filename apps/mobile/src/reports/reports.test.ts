import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { DOCUMENT_REGISTER_KIND, WORK_ARTIFACT_DRAFT_KIND } from '@werkflow/contracts/operations';
import { anna, app, ben, JOB, newPhone, quiet } from '../photos/fixtures';
import type { OpenReport } from './reports';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

type Running = ReturnType<typeof app>;
const typed = (report: OpenReport, texts: Record<string, string>): OpenReport => ({
  ...report,
  form: { ...report.form, texts: { ...report.form.texts, ...texts } },
});
const WORK = { jobId: JOB, jobLabel: 'AUF-2026-1 · Heizung warten', startedAt: null };
const GOOD = { title: 'Pumpe getauscht', performedWork: 'Umwälzpumpe ersetzt.' };

/** Anna without signal, writing a report with `photos` photos. */
async function writing(photos = 1) {
  const running = app();
  await running.signIn('anna');
  running.phone.server.away = true;
  const started = running.reports.start(WORK);
  if (!started) throw new Error('Nobody is signed in.');
  const report = typed(started, GOOD);
  const pictures = Array.from({ length: photos }, () => running.cached());
  expect(await running.reports.addPhotos(report, pictures)).toEqual({ problem: null, left: [] });
  running.phone.server.asked.length = 0;
  return { ...running, report, id: report.reportId };
}
/** The same after its person saved it, still without signal. */
async function saved(photos = 1) {
  const running = await writing(photos);
  expect(await running.reports.finish(running.report)).toBe(true);
  await quiet();
  return running;
}
async function signalBack({ phone, comeBack }: Pick<Running, 'phone' | 'comeBack'>): Promise<void> {
  phone.server.away = false;
  await comeBack();
}
/** The app after it ended and started again. */
async function restarted(phone: ReturnType<typeof newPhone>): Promise<Running> {
  const running = app(phone);
  await running.session.restore();
  await running.client.checkAccess();
  await quiet();
  return running;
}
const stands = async ({ reportStore }: Running, owner = anna) =>
  (await reportStore.read(owner)).map(({ state, reason }) => [state, reason]);
const sentKinds = ({ phone }: Running) => phone.server.envelopes.map(({ kind }) => kind);
/** The server wrote the report once, with `photos`, and the phone holds nothing of it. */
async function arrivedOnce(running: Running, id: string, photos: number): Promise<void> {
  expect([...running.phone.server.drafts.values()].map(({ artifactId }) => artifactId)).toEqual([id]);
  const [draft] = running.phone.server.drafts.values();
  expect(draft?.photos.map(({ documentId }) => documentId)).toEqual(running.phone.server.documents);
  expect(draft?.photos).toHaveLength(photos);
  expect(await stands(running)).toEqual([]);
  expect(await running.store.read(anna)).toEqual([]);
  expect(await running.box.read(anna)).toEqual([]);
  expect(running.phone.disk.kept.size + running.phone.disk.cache.size).toBe(0);
}
const answer = (id: string, more: Record<string, string>): Response =>
  Response.json({ results: [{ operationId: id, outcome: 'rejected', ...more }] });
/** The server answers the report's operation with `more`, once. */
function refuseReport({ phone, box }: Running, more: Record<string, string>): void {
  let done = false;
  phone.server.reply = (what) => {
    if (what !== 'operations' || done || phone.server.documents.length === 0) return undefined;
    done = true;
    return answer(boxed.at(-1) ?? '', more);
  };
  const boxed: string[] = [];
  const { read } = box;
  box.read = async (owner) => {
    const held = await read(owner);
    boxed.push(...held.map(({ operationId }) => operationId));
    return held;
  };
}

describe('what is typed', () => {
  test('letters that join a picker’s claim count as saved', async () => {
    const { reports, report, reportStore } = await writing(0);
    const next = typed(report, { title: 'AB' });
    const answers = await Promise.all([
      reports.write(report),
      reports.write(next),
      reports.write({ ...next, form: { ...next.form, picking: true } }),
    ]);
    expect(answers).toEqual([true, true, true]);
    expect(await reportStore.read(anna)).toMatchObject([{ form: { texts: { title: 'AB' } } }]);
  });

  test('letters lost with a picker’s claim stand in the form that opens next', async () => {
    const { reports, report, phone } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO reports')) throw new Error('full');
    };
    const next = typed(report, { title: 'AB' });
    const answers = await Promise.all([
      reports.write(typed(report, { title: 'A' })),
      reports.write(next),
      reports.write({ ...next, form: { ...next.form, picking: true } }),
    ]);
    expect(answers).toEqual([false, false, false]);
    await reports.left();
    const opened = reports.opening(WORK);
    expect(opened).toMatchObject({ unsaved: true, form: { texts: { title: 'AB' } } });
    expect(opened?.form.picking).toBeUndefined();
  });

  test('a photo stays when a letter is corrected while its report is stored', async () => {
    const { reports, report, cached, phone } = await writing(0);
    await reports.write({ ...report, form: { ...report.form, picking: true } });
    const back = typed(report, { title: 'Pumpe getuascht' });
    const [, added] = await Promise.all([
      reports.write(back),
      reports.addPhotos(back, [cached()], true),
      reports.write(typed(back, { title: 'Pumpe getauscht' })),
    ]);
    expect(added).toEqual({ problem: null, left: [] });
    const again = await restarted(phone);
    await again.photos.tidy();
    expect(await again.reportStore.read(anna)).toMatchObject([
      { form: { texts: { title: 'Pumpe getauscht' } }, photos: [{ state: 'saved' }] },
    ]);
  });

  test('a superseded picker cannot claim recovery without its marker', async () => {
    const { reports, report, phone } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (!sql.startsWith('INSERT INTO reports')) return;
      phone.database.phone.meddle = () => undefined;
      throw new Error('device busy');
    };
    const results = await Promise.all([
      reports.write(report),
      reports.write({ ...report, form: { ...report.form, picking: true } }),
      reports.write(typed(report, { title: 'AB' })),
    ]);
    expect(results).toEqual([false, false, true]);
    expect(await reports.canRecover(report)).toBe(false);
  });

  test('a picker that could not be claimed leaves a stored report saved', async () => {
    const { reports, report, phone } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO reports')) throw new Error('device busy');
    };
    const picking = (of: OpenReport) => ({ ...of, form: { ...of.form, picking: true as const } });
    expect(await reports.write(picking(report))).toBe(false);
    await reports.left();
    expect(reports.opening(WORK)).toEqual(report);
    expect(await reports.write(picking(typed(report, { title: 'Neu' })))).toBe(false);
    await reports.left();
    expect(reports.opening(WORK)).toMatchObject({ unsaved: true, form: { texts: { title: 'Neu' } } });
  });

  test('deleting a damaged phone store forgets failed edits and rejects the old editor', async () => {
    const { reports, report, phone, device } = await writing(0);
    const file = phone.database.phone.file;
    if (!file) throw new Error('Missing store');
    file.damage = 'zeros';
    expect(await reports.write(typed(report, { title: 'Lost' }))).toBe(false);
    await device.replace();
    await reports.left();
    expect(reports.opening(WORK)?.reportId).not.toBe(report.reportId);
    expect(await reports.write(report)).toBe(false);
  });

  test('a rejected edit cannot reopen an accepted report', async () => {
    const { reports, report, id, operations } = await queued();
    expect(await reports.write(typed(report, { title: 'Late' }))).toBe(false);
    await operations.send();
    await reports.left();
    expect(reports.state().arrived).toHaveLength(1);
    expect(reports.opening(WORK)?.reportId).not.toBe(id);
  });

  test('a failed write does not mark the next stored edit as failed', async () => {
    const { reports, report, phone, reportStore } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (!sql.startsWith('INSERT INTO reports')) return;
      phone.database.phone.meddle = () => undefined;
      throw new Error('device busy');
    };
    const first = reports.write(typed(report, { title: 'A' }));
    const next = reports.write(typed(report, { title: 'AB' }));
    expect(await Promise.all([first, next])).toEqual([false, true]);
    expect((await reportStore.read(anna))[0]?.form?.texts.title).toBe('AB');
  });

  test('a failed first edit survives Back even without a stored row', async () => {
    const { reports, phone, signIn } = app();
    await signIn('anna');
    const report = reports.start(WORK);
    if (!report) throw new Error('No session');
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO reports')) throw new Error('disk full');
    };
    expect(await reports.write(typed(report, GOOD))).toBe(false);
    await reports.left();
    const restored = reports.opening(WORK);
    expect(restored).toMatchObject({ unsaved: true, form: { texts: GOOD } });
    if (!restored) throw new Error('Missing unsaved text');
    phone.database.phone.meddle = () => undefined;
    expect(await reports.write(restored)).toBe(true);
    await reports.left();
    expect(reports.opening(WORK)).toEqual(typed(report, GOOD));
  });

  test('a failed last edit survives Back for its author until saved or deleted', async () => {
    const { reports, report, phone, id, signIn } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO reports')) throw new Error('disk full');
    };
    const edited = typed(report, { title: 'Neu' });
    expect(await reports.write(edited)).toBe(false);
    await reports.left();
    phone.database.phone.meddle = () => undefined;
    expect(reports.opening(WORK)?.form.texts.title).toBe('Neu');
    expect((await reports.open(id))?.form.texts.title).toBe('Neu');
    phone.server.away = false;
    await signIn('ben');
    expect(reports.opening(WORK)?.form.texts.title).toBeUndefined();
    await signIn('anna');
    expect(reports.opening(WORK)?.form.texts.title).toBe('Neu');
    expect(await reports.remove(id)).toBe(true);
    expect(reports.opening(WORK)?.reportId).not.toBe(id);
  });

  test('is on the phone at once, the newest last, and outlives the app', async () => {
    const running = await writing(0);
    const writes = ['P', 'Pu', 'Pumpe'].map((title) =>
      running.reports.write(typed(running.report, { title, nextVisitAt: '7.1.' })),
    );
    expect(await Promise.all(writes)).toEqual([true, true, true]);
    const again = await restarted(running.phone);
    expect(await again.reportStore.read(anna)).toMatchObject([
      { state: 'draft', form: { texts: { title: 'Pumpe', nextVisitAt: '7.1.' } } },
    ]);
  });

  test('is listed from its first letter on, and the lists are read again only when the form is left', async () => {
    const { phone, signIn, reports } = app();
    await signIn('anna');
    await quiet();
    let reads = 0;
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('SELECT report_id, job_id, form')) reads += 1;
    };
    const report = reports.start(WORK);
    if (!report) throw new Error('Nobody is signed in.');
    const listed = () => reports.state().reports?.map(({ form }) => form?.texts.title);
    await reports.write(typed(report, { title: 'P' }));
    expect(listed()).toEqual(['P']);
    expect(reads).toBe(1);
    await reports.write(typed(report, { title: 'Pu' }));
    await reports.write(typed(report, { title: 'Pum' }));
    expect(reads).toBe(1);
    // The last letters are still on their way when the form goes.
    void reports.write(typed(report, { title: 'Pump' }));
    void reports.write(typed(report, { title: 'Pumpe' }));
    await reports.left();
    expect(listed()).toEqual(['Pumpe']);
    expect(reads).toBe(2);
  });

  test('says so when the phone cannot store it, and is stored with the next letter', async () => {
    const { phone, reports, reportStore, report } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO reports')) throw new Error('database or disk is full');
    };
    expect(await reports.write(typed(report, { title: 'Neu' }))).toBe(false);
    expect(await reports.finish(typed(report, { title: 'Neu' }))).toBe(false);
    phone.database.phone.meddle = () => undefined;
    expect(await reports.write(typed(report, { title: 'Neuer' }))).toBe(true);
    expect((await reportStore.read(anna))[0]?.form?.texts.title).toBe('Neuer');
  });

  test('is still written after the phone could not delete the report', async () => {
    const { phone, reports, reportStore, report } = await writing(0);
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('DELETE FROM reports')) throw new Error('database or disk is full');
    };
    expect(await reports.remove(report.reportId)).toBe(false);
    phone.database.phone.meddle = () => undefined;
    expect(await reports.write(typed(report, { title: 'Doch' }))).toBe(true);
    expect((await reportStore.read(anna))[0]?.form?.texts.title).toBe('Doch');
  });

  test('never comes back after its person deleted the report', async () => {
    const running = await writing();
    const late = typed(running.report, { title: 'Zu spät' });
    void running.reports.write(late);
    const removed = running.reports.remove(running.id);
    // The fields take letters until the page is gone.
    const during = running.reports.write(late);
    expect(await removed).toBe(true);
    expect([await during, await running.reports.write(late), await running.reports.finish(late)]).toEqual([
      false,
      false,
      false,
    ]);
    await signalBack(running);
    expect(await stands(running)).toEqual([]);
    expect(running.phone.disk.kept.size).toBe(0);
    expect(running.phone.server.documents).toEqual([]);
  });
});

describe('the screen of a job opens with', () => {
  test('an empty report, then the one its person was writing, with nothing while that one waits, and empty again', async () => {
    const running = app();
    await running.signIn('anna');
    running.phone.server.away = true;
    const { reports } = running;
    const first = reports.opening({ ...WORK, startedAt: NOW.toISOString() });
    expect(first?.form.texts.visitStartedAt).toBe('24.12.2026');
    if (!first) return;
    expect(reports.opening(WORK)?.reportId).not.toBe(first.reportId);
    await reports.write(typed(first, GOOD));
    // Without a refresh, so the Einsatz never offers a second one.
    expect(reports.opening(WORK)).toEqual(typed(first, GOOD));
    expect(reports.opening({ ...WORK, jobId: crypto.randomUUID() })?.form.texts.title).toBeUndefined();
    await reports.finish(typed(first, GOOD));
    expect(reports.opening(WORK)).toBeNull();
    await signalBack(running);
    expect(reports.state().arrived).toHaveLength(1);
    expect(running.arrivals).toEqual([JOB]);
    expect(reports.opening(WORK)?.form.texts.title).toBeUndefined();
  });

  test('no new report of a job the phone has no name for, but with the one its person was writing', async () => {
    const { signIn, reports } = app();
    await signIn('anna');
    const unnamed = { ...WORK, jobLabel: null };
    expect(reports.opening(unnamed)).toBeNull();
    const started = reports.start(WORK);
    if (!started) throw new Error('Nobody is signed in.');
    await reports.write(started);
    expect(reports.opening(unnamed)).toEqual(started);
  });
});

describe('a report without signal', () => {
  test('leaves nothing on the server while its person still writes it', async () => {
    const running = await writing(2);
    await signalBack(running);
    await running.photos.send();
    expect(running.phone.server.asked).toEqual([]);
    expect(await stands(running)).toEqual([['draft', null]]);
  });

  test('arrives once with its photos after a restart, the photos first', async () => {
    const { phone, id } = await saved(2);
    const again = await restarted(phone);
    expect(await stands(again)).toEqual([['ready', null]]);
    expect(phone.server.drafts.size).toBe(0);
    await signalBack(again);
    await arrivedOnce(again, id, 2);
    // The job's name is for the phone's own lists.
    expect(JSON.stringify(phone.server.envelopes)).not.toMatch(/AUF-2026-1|Heizung warten/);
    expect(sentKinds(again)).toEqual([
      DOCUMENT_REGISTER_KIND,
      DOCUMENT_REGISTER_KIND,
      WORK_ARTIFACT_DRAFT_KIND,
    ]);
    expect(phone.server.envelopes.at(-1)).toMatchObject({
      actorUserId: anna.userId,
      capturedAt: NOW.toISOString(),
    });
    expect(again.reports.state()).toMatchObject({
      reports: [],
      sending: false,
      arrived: [{ reportId: id, jobId: JOB, title: 'Pumpe getauscht' }],
    });
    await again.comeBack();
    await arrivedOnce(again, id, 2);
  });

  test('can still be changed: without signal it never gets into the box', async () => {
    const running = await saved(0);
    await running.comeBack();
    expect(await stands(running)).toEqual([['ready', null]]);
    const opened = await running.reports.open(running.id);
    expect(opened?.form.texts.title).toBe('Pumpe getauscht');
    if (!opened) return;
    await signalBack(running);
    expect(running.phone.server.drafts.size).toBe(0);
    await running.reports.finish(typed(opened, { title: 'Pumpe erneuert' }));
    await quiet();
    expect([...running.phone.server.drafts.values()].map(({ title }) => title)).toEqual(['Pumpe erneuert']);
  });

  test('whose answer got lost goes again under the same operation, and nobody changes it meanwhile', async () => {
    const running = await saved();
    const { phone, reports, id, report } = running;
    phone.server.reply = (what) =>
      what === 'operations' && phone.server.documents.length > 0 ? 'lost' : undefined;
    await signalBack(running);
    expect(await stands(running)).toEqual([['sent', null]]);
    expect(await reports.open(id)).toBeNull();
    await reports.write(typed(report, { title: 'Anders' }));
    await reports.remove(id);
    const [photo] = (await running.reportStore.read(anna))[0]?.photos ?? [];
    expect(await reports.removePhoto(photo?.documentId ?? '')).toBe(false);
    expect(await reports.retryPhoto(photo?.documentId ?? '')).toBe(false);
    expect(await running.reportStore.read(anna)).toMatchObject([
      { state: 'sent', form: { texts: { title: 'Pumpe getauscht' } }, photos: [{ state: 'registered' }] },
    ]);
    phone.server.reply = () => undefined;
    await running.comeBack();
    await arrivedOnce(running, id, 1);
  });

  test('that nobody sent for seven days stops, and goes when its person says so', async () => {
    const running = await saved();
    setSystemTime(new Date(NOW.getTime() + 7 * DAY_MS + 1000));
    running.phone.server.away = false;
    await running.signIn('anna');
    expect(await stands(running)).toEqual([['stopped', 'past_limit']]);
    expect(running.phone.server.asked).toEqual([]);
    await running.reports.resend(running.id);
    await quiet();
    await arrivedOnce(running, running.id, 1);
  });
});

describe('a photo of a report', () => {
  test('that stopped holds its report, and goes again or is taken out', async () => {
    for (const way of ['retry', 'remove'] as const) {
      const running = await saved(2);
      const { phone, reports, reportStore } = running;
      let refused = false;
      phone.server.reply = (what) => {
        if (what !== 'POST uploads' || refused) return undefined;
        refused = true;
        return Response.json({ outcome: 'rejected', code: 'invalid' }, { status: 400 });
      };
      await signalBack(running);
      const [report] = await reportStore.read(anna);
      expect(report, way).toMatchObject({
        state: 'ready',
        photos: [{ state: 'stopped', reason: 'invalid' }, { state: 'registered' }],
      });
      expect(phone.server.drafts.size, way).toBe(0);
      const [photo] = report?.photos ?? [];
      await (way === 'retry' ? reports.retryPhoto : reports.removePhoto)(photo?.documentId ?? '');
      await quiet();
      expect([...phone.server.drafts.values()][0]?.photos, way).toHaveLength(way === 'retry' ? 2 : 1);
      expect(await stands(running), way).toEqual([]);
      expect(phone.disk.kept.size, way).toBe(0);
    }
  });

  test('that its person takes out during the transfer is never registered', async () => {
    const running = await saved();
    const { phone, reports, store } = running;
    let end: (status: number) => void = () => undefined;
    phone.disk.transfer = () => new Promise((resolve) => (end = resolve));
    await signalBack(running);
    const [photo] = await store.read(anna);
    await reports.open(running.id);
    await reports.removePhoto(photo?.documentId ?? '');
    end(200);
    await quiet();
    expect(await running.box.read(anna)).toEqual([]);
    expect(phone.server.documents).toEqual([]);
    expect(phone.disk.kept.size).toBe(0);
  });

  test('the phone has no room for can be saved again, and more than twenty are refused', async () => {
    const { phone, reports, reportStore, report, cached } = await writing(0);
    phone.disk.meddle = (step) => {
      if (step === 'keep') throw new Error('disk is full');
    };
    const { problem, left } = await reports.addPhotos(report, [cached(), cached()]);
    expect([problem, left.length]).toEqual(['not_saved', 2]);
    phone.disk.meddle = () => undefined;
    expect(await reports.savePhotos(left)).toEqual({ problem: null, left: [] });
    const more = await reports.addPhotos(
      report,
      Array.from({ length: 19 }, () => cached()),
    );
    expect(more).toEqual({ problem: 'too_many', left: [] });
    expect((await reportStore.read(anna))[0]?.photos).toHaveLength(20);
  });
});

describe('a refused report', () => {
  test('stays whole and can be changed, sent again or deleted', async () => {
    const running = await saved();
    refuseReport(running, { code: 'invalid' });
    await signalBack(running);
    expect(await stands(running)).toEqual([['stopped', 'invalid']]);
    expect(await running.box.read(anna)).toEqual([]);
    expect(await running.reportStore.read(anna)).toMatchObject([
      { form: { texts: GOOD }, photos: [{ state: 'registered' }] },
    ]);
    await running.reports.resend(running.id);
    await quiet();
    await arrivedOnce(running, running.id, 1);
  });

  test.each(['sent again', 'changed first'])(
    'loses only the reference the server does not hold, so it arrives when %s',
    async (way) => {
      const running = await writing();
      const instructionItemId = 'd0000000-0000-4000-8000-000000000001';
      await running.reports.finish(typed(running.report, { instructionItemId }));
      refuseReport(running, { code: 'not_found', reference: 'instructionItemId' });
      await signalBack(running);
      expect(await stands(running)).toEqual([['stopped', 'reference_gone']]);
      const [stopped] = await running.reportStore.read(anna);
      expect(stopped?.form?.texts).toMatchObject(GOOD);
      expect(stopped?.form?.texts).not.toHaveProperty('instructionItemId');
      if (way === 'sent again') await running.reports.resend(running.id);
      else {
        const opened = await running.reports.open(running.id);
        if (opened) await running.reports.finish(opened);
      }
      await quiet();
      const [draft] = running.phone.server.drafts.values();
      expect(draft?.content).toMatchObject({ performedWork: GOOD.performedWork });
      expect(draft?.content).not.toHaveProperty('instructionItemId');
      await arrivedOnce(running, running.id, 1);
    },
  );

  test('for a lost job is never sent again and goes with its photos after seven days, whoever is there', async () => {
    for (const lost of ['photo', 'report'] as const) {
      const running = await saved();
      if (lost === 'report') refuseReport(running, { code: 'forbidden' });
      else
        running.phone.server.reply = (what) =>
          what === 'POST uploads'
            ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
            : undefined;
      await signalBack(running);
      expect(await stands(running), lost).toEqual([['stopped', 'forbidden']]);
      running.phone.server.reply = () => undefined;
      await running.reports.resend(running.id);
      await running.reports.write(running.report);
      expect(await stands(running), lost).toEqual([['stopped', 'forbidden']]);
      running.session.signOutHere();
      await running.signIn('ben');
      expect(await stands(running), lost).toHaveLength(1);
      setSystemTime(new Date(NOW.getTime() + 7 * DAY_MS));
      await running.comeBack();
      await running.comeBack();
      expect(await stands(running), lost).toEqual([]);
      expect(running.phone.disk.kept.size, lost).toBe(0);
      expect(running.phone.server.drafts.size, lost).toBe(0);
      setSystemTime(NOW);
    }
  });
});

test('on a shared phone a report shows to and goes with its person alone', async () => {
  const running = await saved();
  running.session.signOutHere();
  running.phone.server.away = false;
  await running.signIn('ben');
  expect(running.reports.state()).toMatchObject({ reports: [], arrived: [] });
  expect(running.phone.server.drafts.size).toBe(0);
  expect(await stands(running)).toEqual([['ready', null]]);
  expect(await stands(running, ben)).toEqual([]);
  // A letter that is still on its way when the person changes lands with the one who typed it.
  await running.reports.write(typed({ ...running.report, reportId: crypto.randomUUID() }, GOOD));
  expect(await stands(running, ben)).toEqual([]);
  running.session.signOutHere();
  await running.signIn('anna');
  await arrivedOnceBeside(running);
});
/** The saved report arrived, and the one still being written stays. */
async function arrivedOnceBeside(running: Running & { id: string }): Promise<void> {
  expect([...running.phone.server.drafts.values()].map(({ artifactId }) => artifactId)).toEqual([running.id]);
  expect(await stands(running)).toEqual([['draft', null]]);
}

test('a blocked version cannot start, change, release or delete a report', async () => {
  const { session, reports, report, id, reportStore } = await writing();
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  session.checked(binding, 'outdated');
  expect(reports.start(WORK)).toBeNull();
  expect(await reports.write(typed(report, { title: 'Neu' }))).toBe(false);
  expect(await reports.finish(report)).toBe(false);
  expect(await reports.remove(id)).toBe(false);
  expect(await reportStore.read(anna)).toMatchObject([{ state: 'draft', form: { texts: GOOD } }]);
});

test('a failed settlement never announces a transfer twice on replay', async () => {
  const running = await saved(0);
  const { phone, reports, arrivals } = running;
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('DELETE FROM operations WHERE operation_id =')) throw new Error('disk full');
  };
  await signalBack(running);
  expect(await stands(running)).toEqual([['sent', null]]);
  expect(arrivals).toEqual([]);
  expect(reports.state().arrived).toEqual([]);
  phone.database.phone.meddle = () => undefined;
  await running.comeBack();
  expect(arrivals).toEqual([JOB]);
  expect(reports.state().arrived).toHaveLength(1);
});

test('a picture retried after a failed first write never leaves without a report', async () => {
  const { phone, reports, cached, signIn, reportStore, photos } = app();
  await signIn('anna');
  const report = reports.start(WORK);
  if (!report) throw new Error('No session');
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('INSERT INTO reports')) throw new Error('disk full');
  };
  const { left } = await reports.addPhotos(report, [cached()]);
  expect(left).toHaveLength(1);
  await reports.left();
  expect(reports.opening(WORK)).toEqual(report);
  phone.database.phone.meddle = () => undefined;
  await reports.savePhotos(left);
  await photos.send();
  expect(phone.server.documents).toEqual([]);
  expect(await reportStore.read(anna)).toEqual([]);
});

test('one unreadable form does not hide every report on the phone', async () => {
  const { reports, device, id, reportStore } = await writing(0);
  const another = reports.start(WORK);
  if (!another) throw new Error('No session');
  await reports.write(another);
  await device.use((db) => db.run('UPDATE reports SET form = ? WHERE report_id = ?', ['{', id]));
  expect(await reportStore.read(anna)).toMatchObject([{ form: null }, { form: another.form }]);
});

test('a later autosave cannot ride along with an earlier explicit save', async () => {
  const running = await writing(0);
  const { reports, report } = running;
  const [finished] = await Promise.all([
    reports.finish(report),
    reports.write(typed(report, { title: 'Nachtrag' })),
  ]);
  await signalBack(running);
  expect(finished).toBe(false);
  expect(running.phone.server.drafts.size).toBe(0);
  expect(await running.reportStore.read(anna)).toMatchObject([
    { state: 'draft', form: { texts: { title: 'Nachtrag' } } },
  ]);
});

async function queued() {
  const running = await saved(0);
  running.phone.server.reply = () => 'cut';
  await signalBack(running);
  expect(await stands(running)).toEqual([['sent', null]]);
  running.phone.server.reply = () => undefined;
  return running;
}

test('a resend between the expiry read and stop keeps its renewed eligibility', async () => {
  const running = await saved(0);
  const { reports, reportStore, id } = running;
  setSystemTime(new Date(+NOW + 8 * DAY_MS));
  const read = reportStore.read;
  let renewed = false;
  reportStore.read = async (owner) => {
    const rows = await read(owner);
    reportStore.read = read;
    renewed = await reports.resend(id);
    return rows;
  };
  await reports.send();
  expect(renewed).toBe(true);
  expect(await stands(running)).toEqual([['ready', null]]);
});

test('a failed report read before dispatch offers a retry', async () => {
  const { reports, reportStore } = await saved(0);
  const read = reportStore.read;
  reportStore.read = async () => {
    reportStore.read = read;
    throw new Error('locked');
  };
  await reports.send();
  expect(reports.state().failed).toBe(true);
  await reports.send();
  expect(reports.state().failed).toBe(false);
});

test('a sealed report waits after seven days and replays its original operation only on request', async () => {
  const running = await queued();
  const [operation] = await running.box.read(anna);
  setSystemTime(new Date(+NOW + 8 * DAY_MS));
  // Sign in again so an expired token cannot be the reason nothing was sent.
  await running.signIn('anna');
  expect(running.phone.server.drafts.size).toBe(0);
  expect(await stands(running)).toEqual([['sent', 'past_limit']]);
  expect(await running.reports.resend(running.id)).toBe(true);
  await quiet();
  if (!operation) throw new Error('No queued report');
  expect([...running.phone.server.drafts.keys()]).toEqual([operation.operationId]);
});

test.each(['sealed', 'photos'])('an unreadable report holds its %s until deletion', async (step) => {
  const running = step === 'sealed' ? await queued() : await saved();
  await running.device.use((db) => db.run('UPDATE reports SET form = ?', ['{']));
  await signalBack(running);
  expect(running.phone.server.envelopes).toEqual([]);
  expect(running.phone.server.documents).toEqual([]);
  expect(await running.reports.remove(running.id)).toBe(true);
  expect(await running.box.read(anna)).toEqual([]);
  expect(await stands(running)).toEqual([]);
});

test('reopening a report holds even the next picture and a queued registration', async () => {
  const running = await saved(2);
  const { phone, reports } = running;
  const transfer = Promise.withResolvers<number>();
  phone.disk.transfer = () => transfer.promise;
  await signalBack(running);
  await reports.open(running.id);
  phone.disk.transfer = null;
  transfer.resolve(200);
  await quiet();
  expect(phone.server.documents).toEqual([]);
  expect(phone.server.asked.filter(({ what }) => what === 'POST uploads')).toHaveLength(1);
  expect(await running.box.read(anna)).toHaveLength(1);
});

test('two additions racing for the last place keep only twenty and clean every overflow source', async () => {
  const { reports, report, cached, phone, reportStore } = await writing(19);
  const add = () => reports.addPhotos(report, [cached()]);
  expect((await Promise.all([add(), add()])).map(({ problem }) => problem)).toEqual([null, 'too_many']);
  expect((await reportStore.read(anna))[0]?.photos).toHaveLength(20);
  expect((await add()).problem).toBe('too_many');
  expect(phone.disk.cache.size).toBe(0);
});

test('a failed refresh after deletion never lets a late letter recreate the report', async () => {
  const { reports, report, phone, id, reportStore } = await writing(1);
  let gone = false;
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('DELETE FROM reports')) gone = true;
    if (gone && sql.startsWith('SELECT report_id')) throw new Error('busy');
  };
  expect(await reports.remove(id)).toBe(true);
  phone.database.phone.meddle = () => undefined;
  expect(await reports.write(report)).toBe(false);
  expect(await reportStore.read(anna)).toEqual([]);
});

test('a sealed report refuses a late write and deletion visibly', async () => {
  const { reports, report, id } = await queued();
  expect(await reports.write(report)).toBe(false);
  expect(await reports.remove(id)).toBe(false);
});

test.each(['ready', 'sent'])('membership loss stops a %s report even after rejoining', async (step) => {
  const running = step === 'sent' ? await queued() : await saved(1);
  const { phone, client, signIn, session } = running;
  phone.server.members.delete(anna.userId);
  phone.server.away = false;
  await client.checkAccess();
  expect(session.state()).toMatchObject({ status: 'signedOut', reason: 'no_membership' });
  phone.server.members.add(anna.userId);
  await signIn('anna');
  expect(await stands(running)).toEqual([['stopped', 'forbidden']]);
  expect(phone.server.documents).toEqual([]);
  expect(phone.server.drafts.size).toBe(0);
  setSystemTime(new Date(+NOW + 7 * DAY_MS));
  await running.comeBack();
  expect(await stands(running)).toEqual([]);
  expect(await running.box.read(anna)).toEqual([]);
});

test('only the last picker on the phone can recover a pending Android result', async () => {
  const { reports, phone, signIn, session, reportStore, report, device } = await writing(0);
  phone.server.away = false;
  await reports.write({ ...report, form: { ...report.form, picking: true } });
  session.signOutHere();
  await signIn('ben');
  const second = reports.start(WORK);
  if (!second) throw new Error('No session');
  await reports.write({ ...second, form: { ...second.form, picking: true } });
  expect((await reportStore.read(anna))[0]?.form?.picking).toBeUndefined();
  expect((await reportStore.read(ben))[0]?.form?.picking).toBe(true);
  expect(await reports.canRecover(report)).toBe(false);
  expect(await reports.canRecover(second)).toBe(true);
  // An older app could leave two claims behind. Neither can prove whose picture it was.
  await device.use((db) => db.exec("UPDATE reports SET form=json_set(form, '$.picking', json('true'))"));
  expect(await reports.canRecover(second)).toBe(false);
});

test('today’s recorded visit supplies the first start and the last end, including a clock-out on break', async () => {
  const { reports, signIn } = app();
  await signIn('anna');
  const at = (entryType: string, time: string) => ({
    id: time,
    entryType,
    timestamp: '2026-12-24T' + time + 'Z',
    jobId: JOB,
  });
  const items = [
    at('clock_in', '06:00:00'),
    at('break_start', '07:00:00'),
    at('break_end', '07:30:00'),
    at('break_start', '11:00:00'),
  ];
  const open = (overflow = false) => reports.opening({ ...WORK, ownTime: { items, overflow } })?.form.texts;
  expect(open()?.['visitStartedAt.time']).toBe('07:00');
  expect(open()?.['visitEndedAt.time']).toBeUndefined();
  items.push(at('clock_out', '11:15:00'));
  expect(open()?.['visitEndedAt.time']).toBe('12:15');
  expect(open(true)?.['visitStartedAt.time']).toBeUndefined();
  items.splice(1, 4, at('clock_out', '06:00:20'));
  expect(open()?.['visitEndedAt.time']).toBeUndefined();
});

test('neither a second removal nor acceptance lets an editor write the draft again', async () => {
  for (const deleted of [true, false]) {
    const running = await saved(0);
    const { reports, report, id } = running;
    if (deleted) await Promise.all([reports.remove(id), reports.remove(id)]);
    else await signalBack(running);
    expect(await reports.write(report)).toBe(false);
    expect(await stands(running)).toEqual([]);
  }
});

test.each(['unknown', 'busy', 'restart'])('confirmed membership loss survives %s', async (mode) => {
  const running = await saved(1);
  const { phone, session, client, signIn } = running;
  if (mode === 'unknown') session.signOutHere();
  phone.server.members.delete(anna.userId);
  phone.server.away = false;
  if (mode !== 'unknown')
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('UPDATE reports SET state')) throw new Error('full');
    };
  if (mode === 'unknown') await signIn('anna');
  else await client.checkAccess();
  await quiet();
  expect(session.state()).toMatchObject({ status: 'signedOut', reason: 'no_membership' });
  phone.server.members.add(anna.userId);
  const next = mode === 'restart' ? await restarted(phone) : running;
  await next.signIn('anna');
  phone.database.phone.meddle = () => undefined;
  await next.comeBack();
  expect(phone.server.documents).toEqual([]);
  expect(phone.server.drafts.size).toBe(0);
  expect(await stands(next)).toEqual([['stopped', 'forbidden']]);
});

test('one forbidden ticket stops all further uploads of its report', async () => {
  const running = await saved(2);
  let asked = 0;
  running.phone.server.reply = (what) =>
    what === 'POST uploads' && ++asked === 1
      ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
      : undefined;
  await signalBack(running);
  expect(asked).toBe(1);
  expect(running.phone.server.documents).toEqual([]);
});

test.each(['ready', 'sealed'])(
  'a future %s form never loses new fields through an older sender',
  async (step) => {
    const running = step === 'ready' ? await saved(1) : await queued();
    await running.device.use((db) =>
      db.exec("UPDATE reports SET form=json_set(form,'$.version',2,'$.extraWork','Neue Leistung')"),
    );
    await signalBack(running);
    expect(running.phone.server.drafts.size).toBe(0);
    expect(running.phone.server.documents).toEqual([]);
    expect((await running.reportStore.read(anna))[0]?.form).toBeNull();
  },
);

test('empty capture time means the explicit save even if the draft goes later', async () => {
  const running = await writing(0);
  await running.reports.finish(typed(running.report, { capturedAt: '', 'capturedAt.time': '' }));
  setSystemTime(new Date(+NOW + 60000));
  await signalBack(running);
  expect([...running.phone.server.drafts.values()][0]?.capturedAt).toBe(NOW.toISOString());
});

test('a failed read after leaving must not reopen an earlier copy over newer saved text', async () => {
  const { reports, report, phone } = await writing(0);
  const updated = typed(report, { title: 'Pumpe', performedWork: 'Dichtung ersetzt' });
  await reports.write(updated);
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('SELECT report_id')) throw new Error('busy');
  };
  await reports.left();
  expect(reports.state().failed).toBe(true);
  expect(reports.opening(WORK)).toBeNull();
  expect(await reports.open(report.reportId)).toBeNull();
  phone.database.phone.meddle = () => undefined;
  await reports.left();
  expect(reports.opening(WORK)).toEqual(updated);
});

test('a failed read while opening preserves a stopped draft and its refusal', async () => {
  const running = await saved(0);
  await running.reportStore.stop(anna, running.id, 'invalid');
  running.phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('SELECT report_id')) throw new Error('busy');
  };
  expect(await running.reports.open(running.id)).toBeNull();
  running.phone.database.phone.meddle = () => undefined;
  expect(await stands(running)).toEqual([['stopped', 'invalid']]);
});

test('reopening during conversion cannot release a report without the picked photo', async () => {
  const running = await writing(0);
  const { phone, report, reports, cached, id } = running;
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const keep = phone.files.keep;
  phone.files.keep = async (...args) => {
    started.resolve();
    await resume.promise;
    return keep(...args);
  };
  const adding = reports.addPhotos(report, [cached()], true);
  await started.promise;
  await reports.left();
  const reopened = reports.opening(WORK);
  if (!reopened) throw new Error('Missing open report');
  const released = await reports.finish(reopened);
  resume.resolve();
  expect(released).toBe(false);
  expect(await adding).toEqual({ problem: null, left: [] });
  expect(await reports.finish(reopened)).toBe(true);
  await signalBack(running);
  await arrivedOnce(running, id, 1);
});

test('retryable picker files stay with their draft through reopening and leave with deletion', async () => {
  const { phone, reports, report, id, cached } = await writing(0);
  phone.disk.meddle = (step) => {
    if (step === 'keep') throw new Error('full');
  };
  const failed = await reports.addPhotos(report, [cached()], true);
  await reports.left();
  expect(await reports.finish(report)).toBe(false);
  expect(reports.importOf(report)?.left).toEqual(failed.left);
  expect(await reports.remove(id)).toBe(true);
  expect(phone.disk.cache.size).toBe(0);
  expect(reports.importOf(report)).toBeUndefined();
});

test('a stopped photo cannot retry separately while its report is being edited', async () => {
  const { reports, reportStore, store } = await writing();
  const [photo] = await store.read(anna);
  if (!photo) throw new Error('Missing photo');
  await store.stop(anna, photo.documentId, 'invalid');
  expect(await reports.retryPhoto(photo.documentId)).toBe(false);
  expect(await reportStore.read(anna)).toMatchObject([{ photos: [{ state: 'stopped' }] }]);
});

test('only the author can give up a failed import and save the text on its own', async () => {
  const running = await writing(0);
  const { phone, reports, report, cached, signIn } = running;
  const picture = cached();
  phone.disk.cache.delete(picture.uri);
  expect((await reports.addPhotos(report, [picture])).problem).toBe('not_saved');
  phone.server.away = false;
  await signIn('ben');
  expect(await reports.discardPhotos(report)).toBe(false);
  await signIn('anna');
  expect(await reports.discardPhotos(report)).toBe(true);
  expect(await reports.finish(report)).toBe(true);
  await quiet();
  await arrivedOnce(running, report.reportId, 0);
});

test('a failed removal cannot undo a concurrent acceptance', async () => {
  const running = await queued();
  const { reports, reportStore, report, id } = running;
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const remove = reportStore.remove;
  reportStore.remove = async (...args) => {
    started.resolve();
    await resume.promise;
    await remove(...args);
  };
  const removed = reports.remove(id);
  await started.promise;
  await running.operations.send();
  resume.resolve();
  expect(await removed).toBe(false);
  expect(running.arrivals).toEqual([JOB]);
  expect(await reports.write(report)).toBe(false);
  expect(await stands(running)).toEqual([]);
});

test('a locked refusal marker cannot prevent SQLite from keeping a new refusal', async () => {
  const { phone } = await saved(1);
  const read = phone.database.parts.readRefusals;
  phone.database.parts.readRefusals = async () => {
    throw new Error('locked');
  };
  phone.server.members.delete(anna.userId);
  phone.server.away = false;
  const next = app(phone);
  await next.signIn('anna');
  expect(next.session.state()).toMatchObject({ status: 'signedOut', reason: 'no_membership' });
  phone.database.parts.readRefusals = read;
  phone.server.members.add(anna.userId);
  const back = app(phone);
  await back.signIn('anna');
  expect(await stands(back)).toEqual([['stopped', 'forbidden']]);
  expect(phone.server.documents).toEqual([]);
});

test.each(['ticket', 'registration', 'registration with failed settlement'])(
  'a forbidden %s holds sibling photos',
  async (step) => {
    const running = await saved(2);
    const { phone, store } = running;
    const [first] = await store.read(anna);
    if (!first) throw new Error('No photo');
    let refused = false;
    phone.server.reply = (what) => {
      if (refused || what !== (step === 'ticket' ? 'POST uploads' : 'operations')) return undefined;
      refused = true;
      return step === 'ticket'
        ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
        : answer(first.documentId, { code: 'forbidden' });
    };
    let failed = false;
    phone.database.phone.meddle = (sql) => {
      if (step !== 'registration' && !failed && refused && sql.startsWith('UPDATE photos SET state')) {
        failed = true;
        throw new Error('busy');
      }
    };
    await signalBack(running);
    await running.comeBack();
    expect(refused).toBe(true);
    expect(failed).toBe(step !== 'registration');
    expect(phone.server.asked.filter(({ what }) => what === 'PUT')).toHaveLength(step === 'ticket' ? 0 : 1);
    expect(await stands(running)).toEqual([['stopped', 'forbidden']]);
    expect(phone.server.documents).toEqual([]);
  },
);

test('resend cannot release an edited draft, even with retryable imports', async () => {
  const { phone, reports, report, id, cached } = await writing(0);
  phone.disk.meddle = (step) => {
    if (step === 'keep') throw new Error('full');
  };
  await reports.addPhotos(report, [cached()]);
  expect(await reports.resend(id)).toBe(false);
  await reports.discardPhotos(report);
  expect(await reports.resend(id)).toBe(false);
});

test('a future field inside texts holds the whole draft', async () => {
  const running = await saved(1);
  await running.device.use((db) =>
    db.exec("UPDATE reports SET form=json_set(form,'$.texts.extraWork','Neue Leistung')"),
  );
  await signalBack(running);
  expect(running.phone.server.documents).toEqual([]);
  expect((await running.reportStore.read(anna))[0]?.form).toBeNull();
});

test('a cut registration holds the next photo until the first is answered', async () => {
  const running = await saved(2);
  const { phone, store } = running;
  const [first] = await store.read(anna);
  if (!first) throw new Error('No photo');
  let registrations = 0;
  phone.server.reply = (what) => {
    if (what !== 'operations') return undefined;
    if (++registrations === 1) return 'cut';
    return answer(first.documentId, { code: 'forbidden' });
  };
  await signalBack(running);
  await running.comeBack();
  expect(registrations).toBe(2);
  expect(await stands(running)).toEqual([['stopped', 'forbidden']]);
  expect(phone.server.asked.filter(({ what }) => what === 'PUT')).toHaveLength(1);
});

test('an expired refused draft cannot return through an import retry', async () => {
  const running = await writing(0);
  const { phone, reports, report, id, cached, client, signIn } = running;
  phone.disk.meddle = (step) => {
    if (step === 'keep') throw new Error('busy');
  };
  const { left } = await reports.addPhotos(report, [cached()], true);
  expect(left).toHaveLength(1);
  phone.disk.meddle = () => undefined;
  phone.server.away = false;
  phone.server.members.delete(anna.userId);
  await client.checkAccess();
  await quiet();
  expect(await stands(running)).toEqual([['stopped', 'forbidden']]);
  setSystemTime(new Date(+NOW + 8 * DAY_MS));
  phone.server.members.add(anna.userId);
  await signIn('anna');
  expect(await stands(running)).toEqual([]);
  const opened = reports.opening(WORK);
  if (opened?.reportId === id) {
    await reports.write(opened);
    await reports.savePhotos(left);
    await reports.finish(opened);
    await quiet();
  }
  expect(phone.server.documents).toEqual([]);
  expect(phone.server.drafts.size).toBe(0);
  expect(opened?.reportId).not.toBe(id);
  expect(reports.importOf(report)).toBeUndefined();
  expect(phone.disk.cache.size).toBe(0);
  expect(await reports.write(report)).toBe(false);
  await reports.savePhotos(left);
  expect(reports.importOf(report)).toBeUndefined();
  expect(await reports.finish(report)).toBe(false);
});

test('a rejected conversion stays visible after reopening and waits for removal or replacement', async () => {
  for (const replace of [false, true]) {
    const running = await writing(0);
    const { phone, report, reports, cached, id } = running;
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<null>();
    const keep = phone.files.keep;
    phone.files.keep = () => {
      started.resolve();
      return resume.promise;
    };
    const adding = reports.addPhotos(report, [cached()], true);
    await started.promise;
    await reports.left();
    const reopened = reports.opening(WORK);
    if (!reopened) throw new Error('Missing open report');
    resume.resolve(null);
    expect((await adding).problem).toBe('unsafe_photo');
    expect(reports.importOf(reopened)).toMatchObject({ pending: 0, rejected: 'unsafe_photo', left: [] });
    expect(await reports.finish(reopened)).toBe(false);
    expect(await reports.resend(id)).toBe(false);
    expect(phone.disk.cache.size).toBe(0);
    if (replace) {
      phone.files.keep = keep;
      await reports.addPhotos(reopened, [], true);
      expect(await reports.finish(reopened)).toBe(false);
      await reports.addPhotos(reopened, [cached()], true);
    } else expect(await reports.discardPhotos(reopened)).toBe(true);
    expect(await reports.finish(reopened)).toBe(true);
    await signalBack(running);
    await arrivedOnce(running, id, Number(replace));
  }
});

test('retrying a second picture does not replace an earlier rejected one', async () => {
  const { phone, report, reports, cached } = await writing(0);
  const keep = phone.files.keep;
  let first = true;
  phone.files.keep = async () => {
    if (!first) throw new Error('full');
    first = false;
    return null;
  };
  const failed = await reports.addPhotos(report, [cached(), cached()], true);
  expect(failed.left).toHaveLength(1);
  phone.files.keep = keep;
  expect((await reports.savePhotos(failed.left)).problem).toBeNull();
  expect(reports.importOf(report)?.rejected).toBe('unsafe_photo');
  expect(await reports.finish(report)).toBe(false);
});

test('a successful registration retry lets the second photo through in the same send', async () => {
  const running = await saved(2);
  const { phone, reports, id } = running;
  let cut = false;
  phone.server.reply = (what) => {
    if (what !== 'operations' || cut) return undefined;
    cut = true;
    return 'cut';
  };
  phone.server.away = false;
  await reports.send();
  await quiet();
  expect(cut).toBe(true);
  await arrivedOnce(running, id, 2);
});

test('each cut registration releases its next photo on retry in the same pass', async () => {
  const running = await saved(3);
  const { phone, reports, id } = running;
  let requests = 0;
  phone.server.reply = (what) => {
    if (what !== 'operations') return undefined;
    requests += 1;
    return requests === 1 || requests === 3 ? 'cut' : undefined;
  };
  phone.server.away = false;
  await reports.send();
  await quiet();
  await arrivedOnce(running, id, 3);
});

test('an unreadable photo leaves another job free to arrive and retries on recovery', async () => {
  const { phone, reports, cached, store } = await saved();
  const started = reports.start({ ...WORK, jobId: crypto.randomUUID() });
  if (!started) throw new Error('Nobody is signed in.');
  const second = typed(started, GOOD);
  await reports.addPhotos(second, [cached()]);
  expect(await reports.finish(second)).toBe(true);
  await quiet();
  const [first, next] = await store.read(anna);
  if (!first || !next) throw new Error('Missing test photos');
  const size = phone.files.size;
  phone.files.size = async (id) => {
    if (id === first.documentId) throw new Error('temporarily unreadable');
    return size(id);
  };
  phone.server.away = false;
  await reports.send();
  await quiet();
  expect(phone.server.documents).toEqual([next.documentId]);
  expect([...phone.server.drafts.values()]).toMatchObject([{ artifactId: second.reportId }]);
  expect(await store.read(anna)).toMatchObject([{ documentId: first.documentId, state: 'saved' }]);
  expect(phone.disk.kept.has(first.documentId)).toBe(true);
  phone.files.size = size;
  await reports.send();
  await quiet();
  expect(phone.server.drafts.size).toBe(2);
});

test('one send delivers both photos of each report after the first two registrations are cut', async () => {
  const { phone, reports, cached, store, id } = await saved(2);
  const started = reports.start(WORK);
  if (!started) throw new Error('Nobody is signed in.');
  const second = typed(started, GOOD);
  expect(await reports.addPhotos(second, [cached(), cached()])).toEqual({ problem: null, left: [] });
  expect(await reports.finish(second)).toBe(true);
  await quiet();
  const ids = (await store.read(anna)).map(({ documentId }) => documentId);
  expect(ids).toHaveLength(4);
  let requests = 0;
  phone.server.reply = (what) => (what === 'operations' && ++requests <= 2 ? 'cut' : undefined);
  phone.server.away = false;
  await reports.send();
  await quiet();
  expect(phone.server.documents.toSorted()).toEqual(ids.toSorted());
  expect([...phone.server.drafts.values()]).toMatchObject([
    { artifactId: id, photos: ids.slice(0, 2).map((documentId) => ({ documentId })) },
    { artifactId: second.reportId, photos: ids.slice(2).map((documentId) => ({ documentId })) },
  ]);
});

test('failed picker sources survive live retries but leave with an expired report after restart', async () => {
  const running = await writing(0);
  const { phone, reports, report, cached, client, photos } = running;
  phone.disk.meddle = (step) => {
    if (step === 'keep') throw new Error('busy');
  };
  const { left } = await reports.addPhotos(report, [cached(), cached()], true);
  expect(left).toHaveLength(2);
  phone.disk.meddle = () => undefined;
  await photos.tidy();
  expect(phone.disk.cache.size).toBe(2);
  phone.server.away = false;
  phone.server.members.delete(anna.userId);
  await client.checkAccess();
  await quiet();
  expect(await stands(running)).toEqual([['stopped', 'forbidden']]);
  const again = app(phone);
  setSystemTime(new Date(+NOW + 8 * DAY_MS));
  phone.server.members.add(anna.userId);
  await again.signIn('anna');
  await again.photos.tidy();
  expect(await stands(again)).toEqual([]);
  expect(phone.disk.cache.size).toBe(0);
  expect(await again.store.pendingSources()).toEqual([]);
  expect(phone.server.documents).toEqual([]);
});

test('retrying a replacement clears the rejection of the photo it replaces', async () => {
  const running = await writing(0);
  const { phone, report, reports, cached, id } = running;
  const keep = phone.files.keep;
  phone.files.keep = async () => null;
  expect((await reports.addPhotos(report, [cached()], true)).problem).toBe('unsafe_photo');
  phone.files.keep = async () => {
    throw new Error('full');
  };
  const failed = await reports.addPhotos(report, [cached()], true);
  expect(failed.left).toHaveLength(1);
  expect(await reports.finish(report)).toBe(false);
  phone.files.keep = keep;
  expect((await reports.savePhotos(failed.left)).problem).toBeNull();
  expect(await reports.finish(report)).toBe(true);
  await signalBack(running);
  await arrivedOnce(running, id, 1);
});

test('one unresolved registration is retried once per photo pass, not once per sibling', async () => {
  const { phone, photos } = await saved(5);
  phone.server.away = false;
  phone.server.reply = (what) => (what === 'operations' ? 'cut' : undefined);
  await photos.send();
  expect(phone.server.asked.map(({ what }) => what)).toEqual([
    'POST uploads',
    'PUT',
    'operations',
    'operations',
  ]);
});

test('a failed decision read preserves the receipt of an unrelated unsigned draft', async () => {
  const running = await saved(0);
  await signalBack(running);
  running.phone.database.phone.meddle = (sql) => {
    if (sql.includes('FROM customer_decisions WHERE user_id = ?')) throw new Error('busy');
  };
  await running.reports.refresh();
  expect(running.reports.state()).toMatchObject({ failed: true, arrived: [{ reportId: running.id }] });
});
