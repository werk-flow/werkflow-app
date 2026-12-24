import { expect, test, type Page } from '@playwright/test';
import { CLOCK_ORGANIZATION_ID, CLOCK_USER_ID } from './clock-state-fixture';
import {
  CLOCKED_OUT_STATE,
  keepLateChain,
  mountClock,
  RUNNING_SINCE_SEVEN,
  unsentOnDevice,
  unsentSection,
  type Verdict,
} from './clock-unsent-support';
import { answerHeldWrite, expectHeldWrite } from './open-fixture';

// The phone's clock was wrong when it sent, so the server recorded nothing: the person corrects times
// of today, which the stop at 24 hours never offered.
test.use({ timezoneId: 'Europe/Berlin' });

const DEVICE_CLOCK_WRONG: Verdict = { outcome: 'conflict', code: 'device_clock_wrong' };

/** A clocked-out phone at 13:00 that kept a start at 08:00 and an end at 12:00 of today, with the real form open. */
async function openRealForm(page: Page) {
  await page.clock.setFixedTime(new Date('2026-11-09T12:00:00Z'));
  await mountClock(
    page,
    CLOCKED_OUT_STATE,
    () => {
      window.clockRealCorrectionForm = true;
    },
    DEVICE_CLOCK_WRONG,
  );
  await keepLateChain(page, CLOCKED_OUT_STATE, [
    ['start', '2026-11-09T07:00:00.000Z'],
    ['end', '2026-11-09T11:00:00.000Z'],
  ]);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  await expect(section).toContainText('Korrektur nötig');
  await expect(section).toContainText('Die Uhr deines Geräts ging beim Senden falsch');
  await section.getByRole('button', { name: 'Korrektur beantragen', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
  await expect(form.getByRole('group', { name: 'Einstempeln' })).toHaveText('08:00');
  await expect(form.getByRole('group', { name: 'Ausstempeln' })).toHaveText('12:00');
  return { section, form };
}

test('a request with the start alone keeps the captured end on the phone and says so', async ({ page }) => {
  const { section, form } = await openRealForm(page);
  await form.getByLabel('Art des Eintrags').click();
  await page.getByRole('option', { name: 'Nur Einstempeln', exact: true }).click();
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'manual-entry');
  await answerHeldWrite(page, null);

  await expect(section).toContainText('Dein Nachtrag enthält nicht alle Zeiten');
  expect((await unsentOnDevice(page)).map(({ action }) => action)).toEqual(['start', 'end']);
});

test('a request with the start and the end takes both events off the phone', async ({ page }) => {
  const { section, form } = await openRealForm(page);
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'manual-entry');
  await answerHeldWrite(page, null);

  await expect(section).toHaveCount(0);
  await expect.poll(() => unsentOnDevice(page)).toEqual([]);
});

test('after a fast clock the correction starts from the recorded end, and the person enters the right time', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-09T15:12:00Z'));
  await mountClock(page, CLOCKED_OUT_STATE, () => undefined, DEVICE_CLOCK_WRONG);
  // The phone read 17:00 when the session ended at 16:10.
  await keepLateChain(page, RUNNING_SINCE_SEVEN, [['end', '2026-11-09T16:00:00.000Z']]);
  await page.evaluate(
    ({ userId, organizationId }) => {
      const piece = (entryType: 'clock_in' | 'clock_out', timestamp: string) => ({
        id: `piece-${entryType}`,
        userId,
        organizationId,
        entryType,
        timestamp,
        isManual: false,
        jobId: null,
        status: 'approved' as const,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        sourceKind: 'canonical_segment' as const,
        canonicalSegmentId: 'recovered-segment',
      });
      window.clockReplacement = {
        entries: [
          piece('clock_in', '2026-11-09T07:00:00.000Z'),
          piece('clock_out', '2026-11-09T15:10:00.000Z'),
        ],
        readFails: false,
        reads: 0,
      };
    },
    { userId: CLOCK_USER_ID, organizationId: CLOCK_ORGANIZATION_ID },
  );
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  const section = unsentSection(page);
  const intro = section.locator('[data-clock-replacement]');
  await expect(intro).toContainText('durch die richtige Zeit. Trage sie im Formular ein');
  await expect(intro).not.toContainText('durch deine erfasste Zeit');

  await section.getByRole('button', { name: 'Korrektur beantragen', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Zeit korrigieren', exact: true }).getByLabel('Vorbelegung'),
  ).toHaveText('recovered-segment | clock_out | 2026-11-09T15:10:00.000Z');
});
