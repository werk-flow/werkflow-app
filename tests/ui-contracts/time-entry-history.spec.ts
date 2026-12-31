import { expect, test, type Locator, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import type { PlannedCorrectionVisit } from '@/lib/time-corrections/types';
import type {} from './correction-timeline-boundaries';

const activityChanges = ['Zeit aufteilen', 'Tätigkeit ändern', 'Auftrag ändern'];
const edgeChoices = ['Zeit ändern', 'Zeit entfernen', ...activityChanges];
const officeChoices = [...edgeChoices, 'Mitarbeiter ändern'];

function row(page: Page, id: string) {
  return page.getByRole('main', { includeHidden: true }).locator(`[data-time-entry="${id}"]:visible`);
}

test('the office phone keeps the longest status at the right of the first line', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-buero', {
    stylesheet: true,
    extraCss: appFonts() + 'main { padding-inline: 1rem; }',
  });
  const card = row(page, 'correction:day:start');
  await expect(card.getByText('Arbeit · Start', { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const name = card.getByText('Alex Test', { exact: true });
  const time = card.getByText('07.09.2026, 07:00', { exact: true });
  for (const width of [320, 375, 640]) {
    await page.setViewportSize({ width, height: 800 });
    const secondary = width < 640 ? '14px' : '13px';
    await expect(name).toHaveCSS('font-size', secondary);
    await expect(time).toHaveCSS('font-size', secondary);
  }
  // Stress the existing card with the longest labels without changing the fixture's approved entry.
  await card.getByText('Arbeit · Start', { exact: true }).evaluate((node) => {
    node.textContent = 'Interne Tätigkeit · Start';
  });
  await card.getByText('Genehmigt', { exact: true }).evaluate((node) => {
    node.textContent = 'Löschung ausstehend';
  });
  const kind = card.getByText('Interne Tätigkeit · Start', { exact: true });
  const status = card.getByText('Löschung ausstehend', { exact: true });
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 });
    const label = await kind.boundingBox();
    const pill = await status.boundingBox();
    if (!label || !pill) throw new Error('Missing entry kind or status');
    expect(pill.x + pill.width).toBe(await card.evaluate((node) => node.getBoundingClientRect().right));
    expect(pill.y).toBe(label.y);
    expect(pill.x - label.x - label.width).toBeGreaterThanOrEqual(8);
    expect(label.height).toBe(width === 320 ? 40 : 20);
    expect(pill.height).toBe(20);
  }
});

test('the two correction buttons keep their targets beside each other with 15 px pencils', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-employee', {
    stylesheet: true,
    extraCss: appFonts() + 'main { padding-inline: 1rem; }',
  });
  const buttons = row(page, 'correction:day:start').getByRole('button');
  await expect(buttons).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const button of await buttons.all()) {
      await expect(button).toHaveCSS('height', width === 320 ? '44px' : '30px');
      expect(await button.locator('svg').boundingBox()).toMatchObject({ width: 15, height: 15 });
    }
    const tops = await buttons.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
    expect(tops[0]).toBe(tops[1]);
  }
});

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
      // A phone closes the form with its X alone.
      await page.getByRole('button', { name: role === 'admin' ? 'Abbrechen' : 'Schließen' }).click();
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
    // The recorded start and end stand as facts: only „Zeit ändern“ moves them.
    await expect(page.getByRole('definition')).toHaveText(['07.09.26, 10:00', '07.09.26, 12:00']);
    await expect(time('Beginn')).toHaveCount(0);
    await expect(time('Ende')).toHaveCount(0);
    await expect(time('Trennzeit')).toHaveText('11:00');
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
  const clock = drive.getByText('Korrektur in Prüfung', { exact: true }).locator('svg');
  expect(await clock.boundingBox()).toMatchObject({ width: 15, height: 15 });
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

test('a refresh that already names the sent correction leaves its form until the answer', async ({
  page,
}) => {
  await correctDuringRefresh(page, 'correction:day:drive', 'Tätigkeit danach korrigieren');
  const dialog = page.getByRole('dialog');
  await page.getByRole('combobox', { name: 'Art der Zeitkorrektur' }).click();
  await page.getByRole('option', { name: 'Zeit aufteilen' }).click();
  await dialog.getByRole('textbox', { name: /Grund/ }).fill('Fahrt aufteilen');
  const save = dialog.getByRole('button', { name: 'Speichern' });
  await save.click();
  await expect.poll(() => page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  await page.evaluate(() => window.finishHistoryRefresh('pending'));
  await expect(row(page, 'worker:0:0:clock_in')).toContainText('Ausstehend');
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(dialog).toHaveCount(0);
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

test('desktop history filters keep inline dates editable in the narrow office pane', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-buero', {
    stylesheet: true,
    extraCss: appFonts() + 'main { padding-inline: 280px 42px; }',
  });
  const start = page.getByRole('group', { name: 'Von', exact: true });
  const end = page.getByRole('group', { name: 'Bis', exact: true });
  const status = page.getByRole('button', { name: /^Status: / });
  await expect(start).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const [control, label, value] of [
    [start, 'Von:', '10'],
    [end, 'Bis:', '23'],
    [status, 'Status:', 'Alle'],
  ] as const) {
    await expect(control).toHaveCSS('height', '36px');
    await expect(control).toHaveCSS('border-left-width', '1px');
    const icons = control.locator('svg');
    await expect(icons).toHaveCount(control === status ? 2 : 1);
    for (const icon of await icons.all()) await expect(icon).toHaveCSS('width', '15px');
    const inset = await control.evaluate((node) => {
      const icon = node.querySelector('svg');
      if (!icon) throw new Error('Missing filter icon');
      return icon.getBoundingClientRect().left - node.getBoundingClientRect().left - node.clientLeft;
    });
    expect(inset).toBe(10);
    const caption = control.getByText(label, { exact: true });
    const selection = control.getByText(value, { exact: true });
    await expect(caption).toHaveCSS('font-size', '13px');
    await expect(caption).toHaveCSS('font-weight', '400');
    await expect(selection).toHaveCSS('font-size', '13px');
    await expect(selection).toHaveCSS('font-weight', '600');
  }

  await start.getByText('08', { exact: true }).click();
  await expect(start).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(start).toContainText('10.07.2026');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('12');
  await expect(start).toContainText('12.07.2026');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(end).toBeFocused();
  await end.getByRole('button', { name: 'Kalender öffnen' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /24\. September 2026/ })
    .click();
  await expect(end).toContainText('24.09.2026');
  await status.click();
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Abgelehnt' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(start).toContainText('10.08.2026');
  await expect(end).toContainText('23.09.2026');
  await expect(status).toHaveAccessibleName('Status: Alle');
});

async function answerVisits(page: Page, visits: PlannedCorrectionVisit[]): Promise<void> {
  const timeline = page.getByRole('region', { name: 'Ablauf des Tages' });
  await expect(timeline).toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => page.evaluate(() => window.uiContractPlannedVisits.answers.length)).toBe(1);
  await page.evaluate((planned) => {
    window.uiContractPlannedVisits.answers.pop()?.({ success: true, visits: planned });
  }, visits);
  await expect(timeline).toHaveAttribute('aria-busy', 'false');
}

/** The top of every field label of the open form, by its words. */
async function labelTops(page: Page, labels: readonly string[]): Promise<number[]> {
  const dialog = page.getByRole('dialog', { name: 'Zeitkorrektur', exact: true });
  const top = await dialog.evaluate((element) => element.getBoundingClientRect().top);
  return Promise.all(
    labels.map(async (label) => {
      const box = await dialog.getByText(new RegExp(`^${label}( \\*)?$`)).boundingBox();
      if (!box) throw new Error(`No label „${label}“.`);
      return box.y - top;
    }),
  );
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the correction form at ${width} px shows its labels while it loads and keeps them in place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
    await openContractFixture(page, 'entry-history-buero', { stylesheet: true, extraCss: appFonts() });
    await page.evaluate(() => {
      window.holdCorrectionOptions = true;
    });
    const dialog = page.getByRole('dialog', { name: 'Zeitkorrektur', exact: true });
    for (const { open, labels } of [
      {
        open: row(page, 'correction:day:start').getByRole('button', { name: 'Korrigieren', exact: true }),
        labels: ['Korrektur', 'Neue Zeit', 'Grund'],
      },
      {
        open: page.getByRole('button', { name: 'Zeit nachtragen', exact: true }),
        labels: [
          'Person',
          'Datum',
          'Ablauf des Tages',
          'Tätigkeit 1',
          'Art',
          'Von',
          'Bis',
          'Auftrag',
          'Grund',
        ],
      },
    ]) {
      await open.click();
      await expect(dialog.getByRole('textbox')).toHaveCount(0);
      const waiting = await labelTops(page, labels);
      await page.evaluate(() => window.releaseCorrectionOptions());
      await expect(dialog.getByRole('textbox', { name: /Grund/ })).toBeAttached();
      const expectInPlace = async () => {
        const ready = await labelTops(page, labels);
        for (const [index, label] of labels.entries())
          expect(Math.abs((ready[index] ?? 0) - (waiting[index] ?? 0)), label).toBeLessThanOrEqual(8);
      };
      await expectInPlace();
      if (labels.includes('Ablauf des Tages')) {
        await answerVisits(page, []);
        await expectInPlace();
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
}

test('a correction takes back an error with the next change of its field', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true });
  await row(page, 'correction:day:drive').getByRole('button', { name: 'Korrigieren', exact: true }).click();
  const reason = page.getByRole('textbox', { name: /Grund/ });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('alert')).toHaveText('Bitte gib einen Grund an.');
  await expect(reason).toBeFocused();
  await reason.fill('E');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('added time on a closed day takes its error back with the next change of an activity', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-09-09T18:00:00Z'));
  await page.addInitScript(() => {
    window.uiContractClosedPeriods = [{ startDate: '2026-09-01', endDate: '2026-09-30' }];
  });
  await openContractFixture(page, 'entry-history-buero', { stylesheet: true });
  await page.getByRole('button', { name: 'Zeit nachtragen', exact: true }).click();
  await answerVisits(page, [
    { jobId: 'contract-job', startAt: '2026-09-09T06:00:00.000Z', endAt: '2026-09-09T10:00:00.000Z' },
  ]);
  const dialog = page.getByRole('dialog', { name: 'Zeitkorrektur', exact: true });
  await dialog.getByRole('textbox', { name: /Grund/ }).fill('Vergessen');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  const closed = dialog.getByText(SHARED_FAILURE_MESSAGES.period_closed, { exact: true });
  await expect(closed).toBeVisible();
  await dialog.getByRole('group', { name: 'Bis', exact: true }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(closed).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
