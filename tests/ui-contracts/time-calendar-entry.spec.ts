import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import type { RecordedWorkBlock } from './time-approval-boundaries';

// The office corrects a recorded work block in the calendar's „Eintrag Details“. The dialog shows and
// sets Berlin time on every device: a changed time takes the recorded time's UTC offset where Berlin's
// clock passes twice, a moved block keeps its times, and a time nobody touched is not written.

/** The calendar reads the block again, as after another person's change. */
async function readBlock(page: Page, block: RecordedWorkBlock): Promise<void> {
  await page.evaluate((recorded) => {
    window.uiContractWorkBlock = recorded;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, block);
}

/** Opens the block's edit form on a day after it was recorded. */
async function editBlock(page: Page, block: RecordedWorkBlock): Promise<Locator> {
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));
  await openContractFixture(page, 'entry-details');
  await readBlock(page, block);
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  return dialog;
}

const field = (dialog: Locator, name: string): Locator => dialog.getByRole('group', { name, exact: true });

async function expectShown(dialog: Locator, day: string, times: readonly string[]): Promise<void> {
  await expect(field(dialog, 'Datum des Arbeitsblocks')).toHaveText(day);
  for (const [index, name] of ['Arbeitsbeginn', 'Pausenbeginn', 'Pausenende', 'Arbeitsende'].entries())
    await expect(field(dialog, name)).toHaveText(times[index] ?? '');
}

async function typeInto(page: Page, group: Locator, keys: readonly string[]): Promise<void> {
  await group.focus();
  for (const key of keys) await page.keyboard.press(key);
}

/** Presses „Speichern“, accepts the one save of the block and answers the instant each changed entry was given. */
async function save(page: Page, dialog: Locator, writes: 0 | 1 = 1): Promise<Record<string, string>> {
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  if (writes) {
    await expectHeldWrite(page, 'save-entry-block');
    // Only the server's answer closes the dialog.
    await expect(dialog).toBeVisible();
    await answerHeldWrite(page, null);
  }
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Arbeitszeit wurde gespeichert.');
  await expect(page.getByRole('button', { name: 'Eintrag öffnen', exact: true })).toBeFocused();
  return page.evaluate(() => Object.fromEntries(window.uiContractEntryTimes));
}

// 00:45 to 15:10 in Berlin with a break from 05:50 to 06:20. New York starts it the day before.
const SUMMER_BLOCK: RecordedWorkBlock = {
  clock_in: '2026-07-14T22:45:33.123Z',
  break_start: '2026-07-15T03:50:00.000Z',
  break_end: '2026-07-15T04:20:00.000Z',
  clock_out: '2026-07-15T13:10:00.000Z',
};
const WINTER_BLOCK: RecordedWorkBlock = {
  clock_in: '2026-01-13T23:45:33.123Z',
  break_start: '2026-01-14T04:50:00.000Z',
  break_end: '2026-01-14T05:20:00.000Z',
  clock_out: '2026-01-14T14:10:00.000Z',
};
// 13:00 to 21:00 in Berlin with a break from 16:00 to 16:30. Kiritimati starts it the day after.
const LATE_BLOCK: RecordedWorkBlock = {
  clock_in: '2026-07-15T11:00:00.000Z',
  break_start: '2026-07-15T14:00:00.000Z',
  break_end: '2026-07-15T14:30:00.000Z',
  clock_out: '2026-07-15T19:00:00.000Z',
};
const EARLY_TIMES = ['00:45', '05:50', '06:20', '15:10'];

/** The block of 25 October whose break starts at 02:20 and ends at 04:00, in one of the two hours. */
const repeatedHourBlock = (breakStart: string): RecordedWorkBlock => ({
  clock_in: '2026-10-24T22:30:00.000Z',
  break_start: breakStart,
  break_end: '2026-10-25T03:00:00.000Z',
  clock_out: '2026-10-25T06:00:00.000Z',
});
const REPEATED_HOURS = [
  { hour: 'first', recordedAt: '2026-10-25T00:20:33.123Z', at0230: '2026-10-25T00:30:00.000Z' },
  { hour: 'second', recordedAt: '2026-10-25T01:20:33.123Z', at0230: '2026-10-25T01:30:00.000Z' },
];

for (const timezoneId of ['Europe/Berlin', 'America/New_York', 'Pacific/Kiritimati']) {
  test.describe(`on a device in ${timezoneId}`, () => {
    test.use({ timezoneId });

    for (const { season, block, day, changed } of [
      { season: 'summer', block: SUMMER_BLOCK, day: '15.07.2026', changed: '2026-07-15T13:45:00.000Z' },
      { season: 'winter', block: WINTER_BLOCK, day: '14.01.2026', changed: '2026-01-14T14:45:00.000Z' },
    ]) {
      test(`shows Berlin time in ${season} and writes only the changed time`, async ({ page }) => {
        const dialog = await editBlock(page, block);
        await expectShown(dialog, day, EARLY_TIMES);
        await typeInto(page, field(dialog, 'Arbeitsende'), ['ArrowRight', '4', '5']);
        expect(await save(page, dialog)).toEqual({ clock_out: changed });
      });
    }

    test('shows the Berlin day of a block that starts after noon', async ({ page }) => {
      const dialog = await editBlock(page, LATE_BLOCK);
      await expectShown(dialog, '15.07.2026', ['13:00', '16:00', '16:30', '21:00']);
    });

    for (const { name, block, dayKeys, day, written } of [
      {
        name: 'to the day after the clocks go forward',
        block: {
          clock_in: '2026-03-27T23:45:00.000Z',
          break_start: '2026-03-28T04:50:00.000Z',
          break_end: '2026-03-28T05:20:00.000Z',
          clock_out: '2026-03-28T14:10:00.000Z',
        },
        dayKeys: ['3', '0'],
        day: '30.03.2026',
        written: {
          clock_in: '2026-03-29T22:45:00.000Z',
          break_start: '2026-03-30T03:50:00.000Z',
          break_end: '2026-03-30T04:20:00.000Z',
          clock_out: '2026-03-30T13:10:00.000Z',
        },
      },
      {
        name: 'to the day after the clocks go back',
        block: {
          clock_in: '2026-10-23T22:45:00.000Z',
          break_start: '2026-10-24T03:50:00.000Z',
          break_end: '2026-10-24T04:20:00.000Z',
          clock_out: '2026-10-24T13:10:00.000Z',
        },
        dayKeys: ['2', '6'],
        day: '26.10.2026',
        written: {
          clock_in: '2026-10-25T23:45:00.000Z',
          break_start: '2026-10-26T04:50:00.000Z',
          break_end: '2026-10-26T05:20:00.000Z',
          clock_out: '2026-10-26T14:10:00.000Z',
        },
      },
    ]) {
      test(`a block moved ${name} keeps its Berlin times`, async ({ page }) => {
        const dialog = await editBlock(page, block);
        await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), dayKeys);
        await expectShown(dialog, day, EARLY_TIMES);
        expect(await save(page, dialog)).toEqual(written);
      });
    }

    for (const { hour, recordedAt, at0230 } of REPEATED_HOURS) {
      test(`02:20 in the ${hour} repeated hour changed to 02:30 keeps its hour`, async ({ page }) => {
        const dialog = await editBlock(page, repeatedHourBlock(recordedAt));
        await expect(field(dialog, 'Pausenbeginn')).toHaveText('02:20');
        // Over 01:20, which exists only as summer time.
        await typeInto(page, field(dialog, 'Pausenbeginn'), ['ArrowDown', 'ArrowUp', 'ArrowRight', '3', '0']);
        expect(await save(page, dialog)).toEqual({ break_start: at0230 });
      });

      test(`02:20 in the ${hour} repeated hour typed again or moved away and back is not written`, async ({
        page,
      }) => {
        const dialog = await editBlock(page, repeatedHourBlock(recordedAt));
        await typeInto(page, field(dialog, 'Pausenbeginn'), ['ArrowRight', 'ArrowUp', 'ArrowDown']);
        // Typing 25 passes through 2 October, a day of summer time.
        await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), ['2', '5']);
        await expectShown(dialog, '25.10.2026', ['00:30', '02:20', '04:00', '07:00']);
        expect(await save(page, dialog, 0)).toEqual({});
      });
    }

    test('a day stepped over the skipped hour gives the time back', async ({ page }) => {
      const dialog = await editBlock(page, {
        clock_in: '2026-03-27T23:45:00.000Z',
        break_start: '2026-03-28T01:20:00.000Z',
        break_end: '2026-03-28T05:20:00.000Z',
        clock_out: '2026-03-28T14:10:00.000Z',
      });
      await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), ['ArrowUp']);
      await expectShown(dialog, '29.03.2026', ['00:45', '03:20', '06:20', '15:10']);
      await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), ['ArrowUp']);
      await expectShown(dialog, '30.03.2026', ['00:45', '02:20', '06:20', '15:10']);
    });

    test('a time typed between two date steps is the one the next step moves', async ({ page }) => {
      const dialog = await editBlock(page, repeatedHourBlock('2026-10-25T01:20:33.123Z'));
      const day = field(dialog, 'Datum des Arbeitsblocks');
      await typeInto(page, day, ['ArrowDown']);
      await typeInto(page, field(dialog, 'Pausenbeginn'), ['ArrowRight', '3', '0']);
      await typeInto(page, day, ['ArrowUp']);
      await expectShown(dialog, '25.10.2026', ['00:30', '02:30', '04:00', '07:00']);
      // Recorded in winter time, typed on a day of summer time: still the second 02:30.
      expect(await save(page, dialog)).toEqual({ break_start: '2026-10-25T01:30:00.000Z' });
    });

    test('an hour typed over the skipped one is the hour typed, and the skipped hour shows as stored', async ({
      page,
    }) => {
      const dialog = await editBlock(page, {
        clock_in: '2026-03-28T23:45:00.000Z',
        break_start: '2026-03-29T03:50:00.000Z',
        break_end: '2026-03-29T04:20:00.000Z',
        clock_out: '2026-03-29T16:30:00.000Z',
      });
      const end = field(dialog, 'Arbeitsende');
      await typeInto(page, end, ['2']);
      await expect(end).toHaveText('02:30');
      await end.blur();
      await expect(end).toHaveText('03:30');
      await typeInto(page, end, ['2', '1']);
      await expect(end).toHaveText('21:30');
      expect(await save(page, dialog)).toEqual({ clock_out: '2026-03-29T19:30:00.000Z' });
    });

    test('a year typed halfway changes nothing until it is complete', async ({ page }) => {
      const dialog = await editBlock(page, SUMMER_BLOCK);
      const day = field(dialog, 'Datum des Arbeitsblocks');
      await typeInto(page, day, ['ArrowRight', 'ArrowRight', '2', '0', '2']);
      await day.blur();
      await expectShown(dialog, '15.07.2026', EARLY_TIMES);
      await typeInto(page, day, ['ArrowUp']);
      await expectShown(dialog, '16.07.2026', EARLY_TIMES);
      await day.blur();
      await typeInto(page, day, ['ArrowRight', 'ArrowRight', '2', '0', '2', '5']);
      await expectShown(dialog, '16.07.2025', EARLY_TIMES);
    });
  });
}

test('a year typed halfway leaves 29 February alone', async ({ page }) => {
  const dialog = await editBlock(page, {
    clock_in: '2024-02-28T23:45:00.000Z',
    break_start: '2024-02-29T04:50:00.000Z',
    break_end: '2024-02-29T05:20:00.000Z',
    clock_out: '2024-02-29T14:10:00.000Z',
  });
  const day = field(dialog, 'Datum des Arbeitsblocks');
  await typeInto(page, day, ['ArrowRight', 'ArrowRight', '2', '0', '2']);
  await day.blur();
  await expectShown(dialog, '29.02.2024', EARLY_TIMES);
});

test('a block another person moves while its edit form is open keeps the day and times it opened with', async ({
  page,
}) => {
  const dialog = await editBlock(page, SUMMER_BLOCK);
  await readBlock(page, {
    clock_in: '2026-07-16T22:15:00.000Z',
    break_start: '2026-07-17T03:50:00.000Z',
    break_end: '2026-07-17T04:20:00.000Z',
    clock_out: '2026-07-17T13:10:00.000Z',
  });
  await expectShown(dialog, '15.07.2026', EARLY_TIMES);
  await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), ['ArrowUp']);
  await expectShown(dialog, '16.07.2026', EARLY_TIMES);
  // A new edit starts from the block as it is recorded now.
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expectShown(dialog, '17.07.2026', ['00:15', '05:50', '06:20', '15:10']);
});

test('a save refused because another person changed the block keeps the typed times, and the reopened block saves', async ({
  page,
}) => {
  const dialog = await editBlock(page, SUMMER_BLOCK);
  await typeInto(page, field(dialog, 'Arbeitsende'), ['ArrowRight', '4', '5']);
  const changed = {
    ...SUMMER_BLOCK,
    clock_in: '2026-07-14T22:15:00.000Z',
    version: '2026-10-02T08:00:00.123456Z',
  };
  await readBlock(page, changed);

  const saveButton = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const attempts: Array<Parameters<typeof expectHeldWrite>> = [
    [page, 'save-entry-block'],
    [page, 'save-entry-block', 'save-entry-block'],
  ];
  for (const attempt of attempts) {
    await saveButton.click();
    await expectHeldWrite(...attempt);
    await answerHeldWrite(page, null);
    await expect(dialog.getByRole('alert')).toContainText(
      'Dieser Eintrag wurde gerade von jemand anderem geändert.',
    );
    await expectShown(dialog, '15.07.2026', ['00:45', '05:50', '06:20', '15:45']);
  }
  expect(await page.evaluate(() => window.uiContractEntryTimes)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expectShown(dialog, '15.07.2026', ['00:15', '05:50', '06:20', '15:10']);
  await typeInto(page, field(dialog, 'Arbeitsende'), ['ArrowRight', '4', '5']);
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-entry-block', 'save-entry-block', 'save-entry-block');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractEntryTimes)).toEqual([
    ['clock_out', '2026-07-15T13:45:00.000Z'],
  ]);
});

test('a failed save keeps the dialog open with the typed times', async ({ page }) => {
  const dialog = await editBlock(page, SUMMER_BLOCK);
  await typeInto(page, field(dialog, 'Arbeitsende'), ['ArrowRight', '4', '5']);
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-entry-block');
  await answerHeldWrite(page, 'update_failed');
  await expect(dialog.getByRole('alert')).toContainText('Die Änderung konnte nicht gespeichert werden.');
  await expectShown(dialog, '15.07.2026', ['00:45', '05:50', '06:20', '15:45']);
});
