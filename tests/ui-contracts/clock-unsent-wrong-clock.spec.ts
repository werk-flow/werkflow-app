import { expect, test, type Locator } from '@playwright/test';
import { switchScheme } from '../../lib/testing/scheme';
import {
  ACCEPTED,
  CLOCKED_OUT_STATE,
  keepLateChain,
  mountClock,
  RUNNING_SINCE_SEVEN,
  unsentOnDevice,
  unsentSection,
  type Verdict,
} from './clock-unsent-support';

// The phone's clock was wrong when it sent: every waiting event is only a note for the person (decision
// record 0010, "a time event of a device whose clock is wrong is not recorded"). No request takes a note
// off the phone, and nothing is derived from its time.
test.use({ timezoneId: 'Europe/Berlin' });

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
  await expect(section).toContainText('Die Uhr deines Geräts ging beim Senden falsch');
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
