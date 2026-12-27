import { expect, test, type Locator } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The office deletes an employee's block: the confirmation stays open with its
// action busy until the answer, then both layers close, the banner confirms the
// deletion and the calendar reads again once.
test('a deletion closes the dialog with its banner once the server has confirmed it', async ({ page }) => {
  await openContractFixture(page, 'entry-details');
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Arbeitsblock löschen?', exact: true });
  const confirm = confirmation.getByRole('button', { name: 'Löschen', exact: true });
  await confirm.click();
  await expectHeldWrite(page, 'delete-entry-block');
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirmation.getByRole('button', { name: 'Abbrechen', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, null);
  await expect(confirmation).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Arbeitsblock wurde gelöscht.');
  await expect(page.getByLabel('Kalender neu gelesen', { exact: true })).toHaveText('1');
});

test('a refused deletion names the reason in the confirmation and says that nothing changed', async ({
  page,
}) => {
  await openContractFixture(page, 'entry-details');
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Arbeitsblock löschen?', exact: true });
  await confirmation.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete-entry-block');
  await answerHeldWrite(page, 'invalid_input');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Diese Änderung ist so nicht möglich. Öffne den Eintrag und prüfe Datum, Uhrzeit und Dauer. Es wurde nichts geändert.',
  );
  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toBeVisible();
});

/** How many lines the text of each date and time segment in the dialog takes, by its text. */
async function segmentLines(dialog: Locator): Promise<Array<[string | null, number]>> {
  return dialog.locator('[data-segment]').evaluateAll((segments) =>
    segments.map((segment) => {
      const text = document.createRange();
      text.selectNodeContents(segment);
      return [segment.textContent, new Set([...text.getClientRects()].map(({ top }) => top)).size];
    }),
  );
}

for (const [device, width] of [
  ['a phone', 375],
  ['a desktop', 1280],
] as const) {
  test(`the edit form on ${device} keeps the digits of every date and time on one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'entry-details', { stylesheet: true, extraCss: appFonts() });
    // 08:00 to 16:00 in Berlin with a break from 12:00 to 12:30.
    await page.evaluate(() => {
      window.uiContractWorkBlock = {
        clock_in: '2026-10-01T06:00:00.000Z',
        break_start: '2026-10-01T10:00:00.000Z',
        break_end: '2026-10-01T10:30:00.000Z',
        clock_out: '2026-10-01T14:00:00.000Z',
      };
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
    await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    const times = ['Arbeitsbeginn', 'Pausenbeginn', 'Pausenende', 'Arbeitsende'];
    // The block's day, then the hour and minute of its start, both ends of its break and its end.
    const digits = ['01', '10', '2026', '08', '00', '12', '00', '12', '30', '16', '00'];
    const oneLineEach = digits.map((text) => [text, 1]);
    await expect.poll(() => segmentLines(dialog)).toEqual(oneLineEach);

    for (const name of times) {
      const field = dialog.getByRole('group', { name, exact: true });
      const { inner, content } = await field.evaluate((element) => ({
        inner: element.clientWidth,
        content: element.scrollWidth,
      }));
      expect(content, `the digits of „${name}“ stay inside their field`).toBeLessThanOrEqual(inner);
    }

    // Also in a field that is far too narrow, the digits stay together.
    for (const field of await dialog.getByRole('group').all())
      await field.evaluate((element) => element.style.setProperty('width', '3rem'));
    expect(await segmentLines(dialog)).toEqual(oneLineEach);
  });
}

// A break without an end of its own: over with the work once the person clocked out, still running before.
for (const { state, end, clockOut, shown } of [
  {
    state: 'clocked out of',
    end: 'Bis Arbeitsende',
    clockOut: '2026-10-01T10:45:00.000Z',
    shown: ['45 Min.', '4 Std.'],
  },
  { state: 'still running', end: 'Noch in Pause', clockOut: undefined, shown: ['30 Min.', '4 Std.'] },
])
  test(`a break ${state} says „${end}“ and counts in its card as in the working time`, async ({ page }) => {
    await page.clock.setFixedTime(
      new Date(clockOut ? '2026-10-02T10:00:00.000Z' : '2026-10-01T10:30:00.000Z'),
    );
    await openContractFixture(page, 'entry-details');
    // From 08:00 in Berlin, with a break from 12:00.
    await page.evaluate((clock_out) => {
      window.uiContractWorkBlock = {
        clock_in: '2026-10-01T06:00:00.000Z',
        break_start: '2026-10-01T10:00:00.000Z',
        ...(clock_out ? { clock_out } : {}),
      };
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    }, clockOut);
    await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
    const expectShown = async () => {
      await expect(dialog.getByText(end, { exact: true })).toBeVisible();
      for (const duration of shown) await expect(dialog.getByText(duration, { exact: true })).toBeVisible();
    };
    await expectShown();
    await expect(dialog.getByText('Neu', { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    await expectShown();
  });
