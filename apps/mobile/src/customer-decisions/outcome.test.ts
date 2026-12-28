import { expect, test } from 'bun:test';
import { anna, quiet } from '../photos/fixtures';
import { DONE } from '../visit-outcome/fixtures';
import { previewing } from './fixtures';

for (const sealed of [false, true])
  test(`a ${sealed ? 'sealed' : 'saved'} outcome waits after draft acceptance, without blocking another job or restarting itself`, async () => {
    const {
      phone,
      report,
      capture,
      reported,
      visitOutcomes,
      comeBack,
      device,
      decisions,
      id,
      reports,
      unsent,
    } = await previewing();
    if (sealed) {
      phone.server.away = false;
      phone.server.reply = () => 'cut';
    }
    const outcomeId = await report();
    expect(visitOutcomes.state().outcomes?.[0]?.state).toBe(sealed ? 'sent' : 'saved');
    phone.server.away = true;
    phone.server.reply = () => undefined;
    expect(await capture.save()).toBe('on_device');
    const other = await report({ ...DONE, jobId: crypto.randomUUID() });
    phone.server.away = false;
    await comeBack();
    expect(reported()).toEqual([[other, 'done']]);
    expect(await decisions.status(id)).toMatchObject({ progress: 'draft_accepted' });
    const waiting = visitOutcomes.state().outcomes?.[0];
    expect(waiting?.ahead).toEqual([{ what: 'decisions', stopped: false }]);
    expect(await unsent.count(anna)).toEqual([
      { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 0 },
      { kind: 'outcomes', ids: [outcomeId], here: 1, elsewhere: 0, sendable: 0 },
    ]);
    let passes = 0;
    let sending = false;
    visitOutcomes.subscribe(() => {
      const now = visitOutcomes.state().sending;
      if (now && !sending) passes++;
      sending = now;
    });
    await reports.refresh();
    await quiet();
    expect(passes).toBe(0);
    // Stand in for the decision receipt. A list refresh alone never starts a send.
    await device.use((db) =>
      db.run('DELETE FROM customer_decisions WHERE operation_id=?', [capture.operationId]),
    );
    await visitOutcomes.refresh();
    await quiet();
    expect(reported()).toEqual([[other, 'done']]);
    await reports.refresh();
    await quiet();
    expect(reported()).toEqual([
      [other, 'done'],
      [outcomeId, 'done'],
    ]);
    expect(passes).toBe(1);
  });

test('an old decision stays for its recorder and holds the visit even without its report', async () => {
  const { report, phone, comeBack, decisions, device, id, capture, unsent, reported, outcomeStore } =
    await previewing();
  await capture.save();
  phone.server.away = false;
  await comeBack();
  await device.use((db) => db.run('UPDATE customer_decisions SET captured_at=?', ['2001-01-01T00:00:00Z']));
  const outcomeId = await report();
  expect(await decisions.status(id)).toMatchObject({ expired: true });
  expect((await outcomeStore.read(anna))[0]?.ahead).toEqual([{ what: 'decisions', stopped: true }]);
  expect(await unsent.count(anna)).toEqual([
    { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 0 },
    { kind: 'outcomes', ids: [outcomeId], here: 1, elsewhere: 0, sendable: 0 },
  ]);
  expect(reported()).toEqual([]);
});
