import { expect, test, type Locator, type Page } from '@playwright/test';
import { switchScheme } from '../../lib/testing/scheme';
import {
  ACCEPTED,
  CLOCKED_OUT_STATE,
  keepLateChain,
  mountClock,
  recordReplacedSegment,
  RUNNING_SINCE_SEVEN,
  unsentBadge,
  unsentOnDevice,
  unsentSection,
  type Verdict,
} from './clock-unsent-support';
import { CLOCK_ORGANIZATION_ID, CLOCK_USER_ID } from './clock-state-fixture';

// The phone's clock was wrong when it sent: every waiting event is only a note for the person (decision
// record 0010, "a time event of a device whose clock is wrong is not recorded"). No request takes a note
// off the phone, and nothing is derived from its time.
test.use({ timezoneId: 'Europe/Berlin' });
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-11-11T12:00:00Z')));

const DEVICE_CLOCK_WRONG: Verdict = { outcome: 'conflict', code: 'device_clock_wrong' };

/** Two sessions of one day, the first with a break, as the wrong clock captured them. */
const TWO_SESSIONS: Parameters<typeof keepLateChain>[2] = [
  ['start', '2026-11-09T07:00:00.000Z'],
  ['switch', '2026-11-09T08:00:00.000Z'],
  ['start', '2026-11-09T08:30:00.000Z'],
  ['end', '2026-11-09T09:00:00.000Z'],
  ['start', '2026-11-09T10:00:00.000Z'],
  ['end', '2026-11-09T11:00:00.000Z'],
];

function correctionButton(section: Locator): Locator {
  return section.getByRole('button', { name: 'Korrektur beantragen', exact: true });
}

test('a filed request takes no note off the phone, so nothing behind it is sent; the person deletes them all at once', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
  await keepLateChain(page, CLOCKED_OUT_STATE, TWO_SESSIONS);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await expect(section).toContainText('Korrektur nötig');
  // The clock is right from here on: the server would record whatever the phone still sends.
  server.verdict = ACCEPTED;

  await correctionButton(section).click();
  const form = page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
  const prefill = await form.getByLabel('Vorbelegung').textContent();
  await form.getByRole('button', { name: 'Korrektur einreichen', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(await unsentOnDevice(page)).toHaveLength(TWO_SESSIONS.length);
  expect(prefill).toBe('9.11.2026 | kein Beginn | kein Ende');
  await expect(section).toContainText('deshalb werden die Zeiten unten nicht mehr gesendet');
  await expect(section).not.toContainText('sind die Zeiten unten nicht erfasst');
  await expect(section).not.toContainText('das Büro prüft sie');

  await section.getByRole('button', { name: 'Löschen', exact: true }).click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText(
    'Die 6 Stempelzeiten werden von diesem Gerät gelöscht und nicht erfasst.',
  );
  await expect(question.getByRole('listitem')).toHaveCount(TWO_SESSIONS.length);
  await question.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect.poll(() => unsentOnDevice(page)).toEqual([]);
  await expect(section).toHaveCount(0);
  expect(server.sent.map(({ capturedAt }) => capturedAt)).toEqual(['2026-11-09T07:00:00.000Z']);
});

test('a form that was open before the clock was named wrong closes for good, and opens again with the day only', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-20T12:00:00Z'));
  // The chain waits longer than 7 days, so the phone still tries it and already offers the correction.
  const server = await mountClock(page, CLOCKED_OUT_STATE, () => undefined, {
    outcome: 'retry',
    code: 'unavailable',
  });
  await keepLateChain(page, CLOCKED_OUT_STATE, TWO_SESSIONS);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await correctionButton(section).click();
  const form = page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
  await expect(form.getByLabel('Vorbelegung')).toHaveText('9.11.2026 | 08:00 | 10:00');

  server.verdict = DEVICE_CLOCK_WRONG;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(unsentBadge(section)).toHaveText('Korrektur nötig');
  await expect(form).toHaveCount(0);
  await expect(section.locator('[data-clock-note-steps]')).toContainText('Lösche danach die Zeiten hier.');
  expect(await unsentOnDevice(page)).toHaveLength(TWO_SESSIONS.length);

  // From here on the clock is right: the server would record whatever the phone still sends.
  const sent = server.sent.length;
  server.verdict = ACCEPTED;
  await correctionButton(section).click();
  await expect(form.getByLabel('Vorbelegung')).toHaveText('9.11.2026 | kein Beginn | kein Ende');
  await form.getByRole('button', { name: 'Formular schließen', exact: true }).click();

  await section.getByRole('button', { name: 'Löschen', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect.poll(() => unsentOnDevice(page)).toEqual([]);
  // The old times are forgotten: with the notes gone, no form opens by itself.
  await expect(form).toHaveCount(0);
  expect(server.sent).toHaveLength(sent);
});

test('the open form of the guided replacement closes too once the chain is only notes', async ({ page }) => {
  await mountClock(page, CLOCKED_OUT_STATE, () => undefined, {
    outcome: 'conflict',
    code: 'correction_required',
  });
  await keepLateChain(page, RUNNING_SINCE_SEVEN, [['end', '2026-11-09T15:00:00.000Z']]);
  await recordReplacedSegment(page, [
    ['clock_in', '2026-11-09T07:00:00.000Z'],
    ['clock_out', '2026-11-10T10:00:00.000Z'],
  ]);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await correctionButton(section).click();
  const form = page.getByRole('dialog', { name: 'Zeit korrigieren', exact: true });
  await expect(form).toBeVisible();

  // Another tab's overlapping send heard that the clock is wrong.
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('werkflow-time-outbox');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction('events', 'readwrite');
    const events = transaction.objectStore('events');
    const all = events.getAll();
    all.onsuccess = () => {
      for (const event of all.result)
        events.put({ ...event, verdict: { outcome: 'conflict', code: 'device_clock_wrong' } });
    };
    await new Promise((resolve) => {
      transaction.oncomplete = resolve;
    });
    database.close();
    window.dispatchEvent(new StorageEvent('storage', { key: 'werkflow:time-outbox-changed' }));
  });
  await expect(form).toHaveCount(0);
  await expect(section.locator('[data-clock-replacement]')).toHaveCount(0);
  await expect(section.locator('[data-clock-note-steps]')).toBeVisible();
  expect(await unsentOnDevice(page)).toHaveLength(1);
});

/** A record of a newer app version, kept after the notes, and a readable tap behind it that the list cannot show. */
async function keepRecordAndTapBehindIt(page: Page): Promise<void> {
  await page.evaluate(
    ({ userId, organizationId }) => {
      const record = { userId, organizationId, action: 'switch', operationId: 'from-a-newer-version' };
      localStorage.setItem(
        'werkflow:unsent:clock:001794384000000:1:from-a-newer-version',
        JSON.stringify({ ...record, version: 99 }),
      );
    },
    { userId: CLOCK_USER_ID, organizationId: CLOCK_ORGANIZATION_ID },
  );
  await keepLateChain(page, CLOCKED_OUT_STATE, [['start', '2026-11-11T09:00:00.000Z']], TWO_SESSIONS.length);
}

test('an unreadable record is settled before the notes; the tap it hid becomes a note and is never sent', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
  await keepLateChain(page, CLOCKED_OUT_STATE, TWO_SESSIONS);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await expect(unsentBadge(section)).toHaveText('Korrektur nötig');
  server.verdict = ACCEPTED;
  await keepRecordAndTapBehindIt(page);
  await expect(unsentBadge(section)).toHaveText('Nicht lesbar');
  await expect(section).toContainText('Danach siehst du, was du mit den übrigen Zeiten tun kannst.');
  await expect(section.getByRole('button', { name: 'Beiseitelegen', exact: true })).toBeEnabled();
  await expect(section.locator('[data-clock-note-steps]')).toHaveCount(0);

  const question = page.getByRole('alertdialog');
  const confirm = question.getByRole('button', { name: 'Endgültig löschen', exact: true });
  await section.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(question).toContainText('Die Stempelzeit wird von diesem Gerät gelöscht und nicht erfasst.');
  await confirm.click();
  await expect(question).toHaveCount(0);
  // The six notes stay, and the hidden tap joined them.
  await expect(section.getByRole('listitem').filter({ hasText: '11.11.2026' })).toHaveCount(1);
  await expect(unsentBadge(section)).toHaveText('Korrektur nötig');

  await section.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(question).toContainText('Die 7 Stempelzeiten werden von diesem Gerät gelöscht');
  await confirm.click();
  await expect.poll(() => unsentOnDevice(page)).toEqual([]);
  await expect(section).toHaveCount(0);
  expect(server.sent).toHaveLength(1);
});

test('notes stay while a tap behind them waits for its online call, and the question says so', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-11T12:00:00Z'));
  await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
  await keepLateChain(page, CLOCKED_OUT_STATE, TWO_SESSIONS);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await expect(unsentBadge(section)).toHaveText('Korrektur nötig');
  await section.getByRole('button', { name: 'Löschen', exact: true }).click();
  // Another tab writes its tap down before its online call, which has not answered yet.
  await page.evaluate(
    ({ userId, organizationId }) => {
      const operationId = '50000000-0000-4000-8000-0000000000f9';
      localStorage.setItem(
        `werkflow:unsent:clock:${String(Date.now()).padStart(15, '0')}:1:${operationId}`,
        JSON.stringify({
          version: 1,
          userId,
          organizationId,
          operationId,
          action: 'end',
          selection: null,
          expectedSessionId: null,
          expectedVersion: null,
          capturedAt: new Date().toISOString(),
          triedOnline: true,
          inFlight: true,
          wipeGeneration: '',
          base: null,
          readAt: null,
        }),
      );
    },
    { userId: CLOCK_USER_ID, organizationId: CLOCK_ORGANIZATION_ID },
  );
  const question = page.getByRole('alertdialog');
  await question.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expect(question).toContainText(
    'Eine Stempelzeit wird gerade noch gesendet. Warte einen Moment und versuche es dann erneut.',
  );
  expect(await unsentOnDevice(page)).toHaveLength(TWO_SESSIONS.length + 1);
});

test('the end of a session that still runs is no guided replacement: the order names the right times', async ({
  page,
}) => {
  await mountClock(page, RUNNING_SINCE_SEVEN, () => undefined, DEVICE_CLOCK_WRONG);
  await keepLateChain(page, RUNNING_SINCE_SEVEN, [['end', '2026-11-09T16:00:00.000Z']]);
  await page.getByRole('button', { name: 'Laufende Zeiterfassung öffnen', exact: true }).click();
  const section = unsentSection(page);
  await expect(section.locator('[data-clock-open-session]')).toContainText(
    'Beantrage dann eine Zeitkorrektur mit den richtigen Zeiten.',
  );
  await expect(section.locator('[data-clock-replacement]')).toHaveCount(0);
  await expect(correctionButton(section)).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Löschen', exact: true })).toBeEnabled();
});

test('the end of a session another device already ended is settled in the Zeiterfassung: an addition would overlap it', async ({
  page,
}) => {
  await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
  await keepLateChain(page, RUNNING_SINCE_SEVEN, [['end', '2026-11-09T16:00:00.000Z']]);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await expect(section).toContainText('Vergleiche die Zeiten unten mit deiner Zeiterfassung.');
  await expect(section.locator('[data-clock-replacement]')).toHaveCount(0);
  await expect(correctionButton(section)).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Löschen', exact: true })).toBeEnabled();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`captures of the notes and their deletion question at 375 px, ${colorScheme}`, async ({ page }) => {
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
    await page.setViewportSize({ width: 375, height: 900 });
    await switchScheme(page, colorScheme);
    await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
    await page.addStyleTag({ path: css });
    await keepLateChain(page, CLOCKED_OUT_STATE, TWO_SESSIONS);
    await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
    const section = unsentSection(page);
    await expect(section).toContainText('So gehst du vor');
    await section.getByRole('button', { name: 'Löschen', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`notes-375-${colorScheme}.png`) });
    await section.getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`notes-question-375-${colorScheme}.png`) });
  });
}

for (const width of [375, 1280]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`captures of notes behind an unreadable record at ${width} px, ${colorScheme}`, async ({ page }) => {
      const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
      if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
      await page.setViewportSize({ width, height: 900 });
      await switchScheme(page, colorScheme);
      await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
      await page.addStyleTag({ path: css });
      await keepLateChain(page, CLOCKED_OUT_STATE, TWO_SESSIONS);
      await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
      const section = unsentSection(page);
      await expect(unsentBadge(section)).toHaveText('Korrektur nötig');
      await keepRecordAndTapBehindIt(page);
      await expect(section).toContainText('kann hier nicht gelesen werden');
      await section.getByRole('button', { name: 'Löschen', exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`notes-record-${width}-${colorScheme}.png`) });
    });
  }
}
