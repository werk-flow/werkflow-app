import { expect, test, type Locator, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

const activityChanges = ['Zeit aufteilen', 'Tätigkeit ändern', 'Auftrag ändern'];
const edgeChoices = ['Zeit ändern', 'Zeit entfernen', ...activityChanges];
const officeChoices = [...edgeChoices, 'Mitarbeiter ändern'];

function row(page: Page, id: string) {
  return page.getByRole('main', { includeHidden: true }).locator(`[data-time-entry="${id}"]:visible`);
}

for (const role of ['admin', 'buero', 'employee'] as const) {
  test(`${role} splits the drive between breaks without moving either break`, async ({ page }) => {
    await page.setViewportSize({ width: role === 'admin' ? 1280 : 375, height: 800 });
    await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    const drive = row(page, 'correction:day:drive');
    const kind = page.getByRole('combobox', { name: 'Art der Zeitkorrektur' });
    const reason = page.getByRole('textbox', { name: /Grund/ });
    if (role !== 'employee') {
      await expect(drive.getByText('Pause · Ende', { exact: true })).toBeVisible();
      await drive.getByRole('button', { name: 'Korrigieren', exact: true }).click();
      await expect(reason).toBeVisible();
      await expect(kind).toHaveCount(0);
      await page.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(page.getByRole('button', { name: 'Tätigkeit danach korrigieren' })).toHaveCount(2);
    }
    const name = role === 'employee' ? 'Korrigieren' : 'Tätigkeit danach korrigieren';
    await drive.getByRole('button', { name, exact: true }).click();
    await kind.click();
    await expect(page.getByRole('option')).toHaveText(['Zeit ändern', ...activityChanges]);
    await page.getByRole('option', { name: 'Tätigkeit ändern' }).click();
    await page.getByRole('combobox', { name: 'Neue Tätigkeit' }).click();
    await expect(page.getByRole('option', { name: 'Arbeit' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Pause' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await kind.click();
    await page.getByRole('option', { name: 'Zeit aufteilen' }).click();
    await reason.fill('Fahrt aufteilen');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect
      .poll(() => page.evaluate(() => window.calendarWriteContract.calls[0]?.input))
      .toMatchObject({
        kind: 'split',
        subjectEmployeeRecordId: 'r1',
        source: { kind: 'correction_application', id: 'day', factId: 'drive' },
        proposedFacts: ['07:00', '07:22', '07:22', '07:45'].map((time) => ({
          timestamp: '2026-09-07T' + time + ':00.000Z',
          activityKind: 'travel',
        })),
      });
  });
}

for (const role of ['admin', 'buero'] as const) {
  test(`${role} reassigns only at shift edges and splits from the activity start`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    const kind = page.getByRole('combobox', { name: 'Art der Zeitkorrektur' });
    const openChoices = async (id: string, name: string) => {
      const entry = row(page, 'correction:day:' + id);
      await entry.getByRole('button', { name, exact: true }).click();
      await kind.click();
    };
    const choices = page.getByRole('option');
    await openChoices('start', 'Korrigieren');
    await expect(choices).toHaveText(officeChoices);
    await page.getByRole('option', { name: 'Mitarbeiter ändern' }).click();
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    await openChoices('resume', 'Tätigkeit danach korrigieren');
    await expect(choices).toHaveText(edgeChoices);
    await expect(page.getByRole('option', { name: 'Zeit ändern', selected: true })).toBeVisible();
    await page.getByRole('option', { name: 'Zeit ändern' }).click();
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    await openChoices('end', 'Korrigieren');
    await expect(choices).toHaveText(officeChoices);
    await page.getByRole('option', { name: 'Zeit ändern' }).click();
    const time = (name: string) => page.getByRole('group', { name, exact: true });
    await expect(time('Neue Zeit')).toHaveText('12:00');
    await kind.click();
    await page.getByRole('option', { name: 'Zeit aufteilen' }).click();
    await expect(time('Beginn')).toHaveText('10:00');
    await expect(time('Trennzeit')).toHaveText('11:00');
    await expect(time('Ende')).toHaveText('12:00');
    await kind.click();
    await page.getByRole('option', { name: 'Zeit ändern' }).click();
    await expect(time('Neue Zeit')).toHaveText('12:00');
  });
}

test('Büro sees whose time the Admin changed and the deletion of a former member’s entry', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-buero', { stylesheet: true });
  const changes = page.getByRole('region', { name: 'Direkte Änderungen an erfassten Zeiten' });
  await expect(changes.getByRole('columnheader')).toHaveText([
    'Mitarbeiter',
    'Vorher',
    'Nachher',
    'Geändert von',
    'Geändert am',
  ]);
  await expect(changes.getByRole('row', { name: /Alex Test/ }).getByRole('cell')).toHaveText([
    'Alex Test',
    'Einstempeln · 07.09.2026, 07:30',
    'Einstempeln · 07.09.2026, 07:00',
    'Robin Beispiel',
    '09.09.2026, 10:45',
  ]);
  await expect(
    changes.getByRole('row', { name: /Kim Muster/ }).getByRole('cell', { name: 'Gelöscht' }),
  ).toBeVisible();
  await expect(changes.getByRole('row', { name: /Löschung ausstehend/ }).getByRole('cell')).toHaveText([
    'Robin Beispiel',
    'Einstempeln · 07.09.2026, 07:30 · Löschung ausstehend',
    'Einstempeln · 07.09.2026, 07:30 · Genehmigt',
    'Robin Beispiel',
    '09.09.2026, 10:25',
  ]);
  const summer = 'Einstempeln · 25.10.2026, 02:30:00 MESZ';
  const winter = 'Einstempeln · 25.10.2026, 02:30:00 MEZ';
  const repeatedHour = changes.getByRole('row', { name: /25\.10\.2026/ });
  await expect(repeatedHour.getByRole('cell')).toHaveText([
    'Robin Beispiel',
    summer,
    winter,
    'Robin Beispiel',
    '26.10.2026, 09:30',
  ]);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(changes.getByText('Geändert von Robin Beispiel am 09.09.2026, 10:45')).toBeVisible();
  await expect(changes.getByText('Nachher: Gelöscht')).toBeVisible();
  await expect(changes.getByText(/^Vorher: .*Löschung ausstehend$/)).toBeVisible();
  await expect(changes.getByText(/^Nachher: .*Genehmigt$/)).toBeVisible();
  await expect(changes.getByText('Vorher: ' + summer)).toBeVisible();
  await expect(changes.getByText('Nachher: ' + winter)).toBeVisible();
});

test('Genehmigt keeps the pending correction visible and counts only approved entries', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-pending', { stylesheet: true });
  const main = page.getByRole('main');
  const drive = row(page, 'correction:day:drive');
  const status = main.getByRole('button', { name: /^Status: / });
  for (const [filter, count] of [
    ['', 7],
    ['Genehmigt', 6],
    ['Alle', 7],
  ] as const) {
    if (filter) {
      await status.click();
      await page.getByRole('combobox', { name: 'Status' }).click();
      await page.getByRole('option', { name: filter, exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(status).toHaveAccessibleName(`Status: ${filter}`);
    }
    await expect(main.getByText(count + ' Einträge gefunden')).toBeVisible();
    await expect(drive.getByText('Korrektur in Prüfung', { exact: true })).toBeVisible();
    await expect(drive.getByRole('button', { name: 'Korrektur in Prüfung' })).toHaveCount(0);
    await expect(drive.getByRole('button', { name: /korrigieren/i })).toHaveCount(0);
  }
});

test('a final break keeps reassignment at clock-out without a split', async ({ page }) => {
  await openContractFixture(page, 'entry-history-final-break', { stylesheet: true });
  await expect(row(page, 'correction:day:resume').getByRole('button')).toHaveCount(1);
  await row(page, 'correction:day:end').getByRole('button', { name: 'Korrigieren' }).click();
  await page.getByRole('combobox', { name: 'Art der Zeitkorrektur' }).click();
  await expect(page.getByRole('option')).toHaveText(['Zeit ändern', 'Mitarbeiter ändern']);
});

async function correctDuringRefresh(page: Page, id: string, name: string) {
  await openContractFixture(page, 'entry-history-refresh', { stylesheet: true });
  const entry = row(page, id);
  await expect(entry).toBeVisible();
  await page.getByRole('button', { name: 'Einträge aktualisieren' }).click();
  await entry.getByRole('button', { name, exact: true }).click();
}

for (const change of ['pending', 'removed'] as const) {
  test('a refresh blocks a correction whose source is ' + change, async ({ page }) => {
    await correctDuringRefresh(page, 'correction:day:drive', 'Tätigkeit danach korrigieren');
    await page.getByRole('combobox', { name: 'Art der Zeitkorrektur' }).click();
    await page.getByRole('option', { name: 'Zeit aufteilen' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Speichern' })).toBeEnabled();
    await page.evaluate((change) => window.finishHistoryRefresh(change), change);
    await expect(dialog.getByRole('alert')).toContainText(
      change === 'pending' ? 'Korrektur geprüft' : 'Eintrag hat sich geändert',
    );
    await expect(dialog.getByRole('button', { name: 'Speichern' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    expect(await page.evaluate(() => window.calendarWriteContract.calls)).toEqual([]);
  });
}

for (const timing of ['before', 'during']) {
  test(`an earlier clock-in ${timing} save keeps the correction on the same row`, async ({ page }) => {
    await correctDuringRefresh(page, 'worker:0:0:clock_in', 'Korrigieren');
    const current = row(page, 'worker:0:1:clock_in');
    const reason = page.getByRole('textbox', { name: /Grund/ });
    await reason.fill('Beginn korrigieren');
    const save = async () => {
      await page.getByRole('button', { name: 'Speichern' }).click();
      await expect.poll(() => page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
    };
    if (timing === 'during') await save();
    await page.evaluate(() => window.finishHistoryRefresh('earlier'));
    await expect(current).toBeVisible();
    if (timing === 'before') {
      await expect(reason).toHaveValue('Beginn korrigieren');
      await save();
    }
    await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
    await expect(current.getByRole('status', { name: 'Wird gespeichert' })).toBeVisible();
    await expect(current.getByRole('button', { name: 'Korrigieren' })).toHaveCount(0);
  });
}

test('both desktop history dates accept digits on the first click and share the keyboard path', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true, extraCss: appFonts() });
  const start = page.getByRole('group', { name: 'Von', exact: true });
  const end = page.getByRole('group', { name: 'Bis', exact: true });
  for (const date of [end, start]) {
    await expect(date).toHaveCSS('height', '36px');
    await expect(date).toHaveCSS('border-top-width', '1px');
    const day = date.locator('[data-segment="day"]');
    await day.click();
    await expect(date).toBeFocused();
    await page.keyboard.type('15');
    await expect(day).toHaveText('15');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(day).toHaveText('16');
  }
  // Day to month to year, then into the second field.
  for (let step = 0; step < 3; step++) await page.keyboard.press('Tab');
  await expect(end).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(start).toBeFocused();
});

/**
 * Measure both dates in the same frame. A date keeps the width of its digits, so a narrower
 * field pushes it over the gap towards the next one.
 */
async function overhang(dates: Locator): Promise<number> {
  return dates.evaluateAll((controls) => {
    if (controls.length !== 2) throw new Error('Expected both date fields.');
    return Math.max(
      ...controls.map((element) => {
        const field = element.closest('[data-slot="field"]');
        if (!field) throw new Error('The control stands in no field.');
        return element.getBoundingClientRect().right - field.getBoundingClientRect().right;
      }),
    );
  });
}

for (const role of ['admin', 'employee'] as const) {
  for (const [from, to] of [
    [640, 752],
    [768, 1008],
    [1024, 1280],
  ] as const) {
    test(`the filters of ${role} give both dates their room between ${from} and ${to} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: from, height: 800 });
      await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
      await openContractFixture(page, `entry-history-${role}`, { stylesheet: true, extraCss: appFonts() });
      const start = page.getByRole('group', { name: 'Von', exact: true });
      const end = page.getByRole('group', { name: 'Bis', exact: true });
      // Below 768 px the same controls stand in the sheet.
      if (from < 768) await page.getByRole('button', { name: 'Filter', exact: true }).click();
      await expect(start).toBeVisible();
      await expect(end).toBeVisible();
      const dates = start.or(end);
      const cramped: number[] = [];
      for (let width = from; width <= to; width += 16) {
        if (width !== from) await page.setViewportSize({ width, height: 800 });
        if ((await overhang(dates)) > 0) cramped.push(width);
      }
      expect(cramped).toEqual([]);
    });
  }
}
