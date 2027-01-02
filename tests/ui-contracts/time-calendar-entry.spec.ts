import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { timeInput } from '../golden/support/steps/shared';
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

const field = (dialog: Locator, name: string): Locator =>
  name === 'Datum des Arbeitsblocks'
    ? dialog.getByRole('group', { name, exact: true })
    : timeInput(dialog, name);

async function expectShown(dialog: Locator, day: string, times: readonly string[]): Promise<void> {
  await expect(field(dialog, 'Datum des Arbeitsblocks')).toHaveText(day);
  for (const [index, name] of ['Arbeitsbeginn', 'Pausenbeginn', 'Pausenende', 'Arbeitsende'].entries())
    await expect(field(dialog, name)).toHaveValue(times[index] ?? '');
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

    test('typing midnight closes the block day and changing it back stays on that day', async ({ page }) => {
      const dialog = await editBlock(page, { ...LATE_BLOCK, clock_out: '2026-07-15T22:00:00.000Z' });
      const end = field(dialog, 'Arbeitsende');
      await typeInto(page, end, ['2', '3', '3', '0']);
      await end.blur();
      await typeInto(page, end, ['0', 'ArrowRight', '0']);
      await end.blur();
      await expect(end).toHaveValue('00:00');
      await typeInto(page, end, ['2', '3', '3', '0']);
      expect(await save(page, dialog)).toEqual({ clock_out: '2026-07-15T21:30:00.000Z' });
    });

    test('a typed midnight break end and clock-out move to the end of the picked day', async ({ page }) => {
      const dialog = await editBlock(page, LATE_BLOCK);
      for (const name of ['Arbeitsende', 'Pausenende'])
        await typeInto(page, field(dialog, name), ['0', 'ArrowRight', '0']);
      await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), ['ArrowUp']);
      await expectShown(dialog, '16.07.2026', ['13:00', '16:00', '00:00', '00:00']);
      expect(await save(page, dialog)).toEqual({
        clock_in: '2026-07-16T11:00:00.000Z',
        break_start: '2026-07-16T14:00:00.000Z',
        break_end: '2026-07-16T22:00:00.000Z',
        clock_out: '2026-07-16T22:00:00.000Z',
      });
    });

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
        await expect(field(dialog, 'Pausenbeginn')).toHaveValue('02:20');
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
      await expect(end).toHaveValue('02:30');
      await end.blur();
      await expect(end).toHaveValue('03:30');
      await typeInto(page, end, ['2', '1']);
      await expect(end).toHaveValue('21:30');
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

test('a calendar edit keeps the original end and versions when a refresh splits the block', async ({
  page,
}) => {
  const version = '2026-10-01T16:00:00.000Z';
  const dialog = await editBlock(page, { ...SUMMER_BLOCK, version });
  const end = field(dialog, 'Arbeitsende');
  await typeInto(page, end, ['ArrowRight', '4', '5']);
  await readBlock(page, { ...SUMMER_BLOCK, jobAfterBreak: 'new-job', version: '2026-10-02T08:00:00Z' });
  await expect(end).toHaveValue('15:45');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-entry-block');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    entries: [1, 2, 3, 4].map((index) => ({ id: `40000000-0000-4000-8000-00000000000${index}`, version })),
    changes: [{ id: '40000000-0000-4000-8000-000000000004', timestamp: '2026-07-15T13:45:00.000Z' }],
  });
  await answerHeldWrite(page, null);
  await expect(dialog.getByRole('alert')).toContainText(
    'Dieser Eintrag wurde gerade von jemand anderem geändert.',
  );
  await expect(end).toHaveValue('15:45');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Arbeitsende', { exact: true })).toHaveCount(0);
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

  await discardDialogEdits(page);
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

// 07:15 to 16:00 in Berlin.
const DAY: RecordedWorkBlock = {
  clock_in: '2026-01-14T06:15:00.000Z',
  clock_out: '2026-01-14T15:00:00.000Z',
};
const NOON_BREAK = { break_start: '2026-01-14T11:00:00.000Z', break_end: '2026-01-14T11:30:00.000Z' };

/** The dialog's line under its title and „Arbeitszeit gesamt“ name this one time. */
async function expectWorkTime(dialog: Locator, workTime: string): Promise<void> {
  await expect(dialog).toHaveAccessibleDescription(`Arbeitszeit: ${workTime}`);
  await expect(dialog.getByText('Arbeitszeit gesamt', { exact: true })).toBeVisible();
  await expect(dialog.getByText(workTime, { exact: true })).toBeVisible();
}

for (const { name, block, span, workTime } of [
  { name: 'without a break', block: DAY, span: '07:15–16:00', workTime: '8 Std. 45 Min.' },
  {
    name: 'with a recorded break',
    block: { ...DAY, ...NOON_BREAK },
    span: '07:15–16:00',
    workTime: '8 Std. 15 Min.',
  },
  {
    name: 'with an automatic break',
    block: { ...DAY, automaticBreak: true },
    span: '07:15–16:00',
    workTime: '8 Std. 15 Min.',
  },
  {
    // 285:20 of work, the break, then 0:40 of work.
    name: 'with less than a minute of work after its break',
    block: {
      clock_in: '2026-01-14T06:15:00.000Z',
      break_start: '2026-01-14T11:00:20.000Z',
      break_end: '2026-01-14T11:30:20.000Z',
      clock_out: '2026-01-14T11:31:00.000Z',
    },
    span: '07:15–12:31',
    workTime: '4 Std. 46 Min.',
  },
  {
    name: 'that ends with a break before another job',
    block: { ...DAY, ...NOON_BREAK, jobAfterBreak: 'contract-other-job' },
    span: '07:15–12:30',
    workTime: '4 Std. 45 Min.',
  },
  {
    name: 'clocked out during its break',
    block: { ...DAY, break_start: NOON_BREAK.break_start },
    span: '07:15–16:00',
    workTime: '4 Std. 45 Min.',
  },
]) {
  test(`a block ${name} has one working time in the month view and in its details`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));
    await openContractFixture(page, 'entry-details');
    await readBlock(page, block);
    await page.getByRole('button', { name: `Arbeitszeit ${span}, ${workTime}`, exact: true }).click();
    await expectWorkTime(page.getByRole('dialog', { name: 'Eintrag Details', exact: true }), workTime);
  });
}

for (const { name, before, after, rows, workTimes } of [
  {
    name: 'end',
    before: DAY,
    after: { ...DAY, clock_out: '2026-01-14T16:00:00.000Z' },
    rows: ['Mi., 14.01.2026, 16:00', 'Mi., 14.01.2026, 17:00'],
    workTimes: ['8 Std. 45 Min.', '9 Std. 45 Min.'],
  },
  {
    name: 'recorded break',
    before: { ...DAY, ...NOON_BREAK },
    after: { ...DAY, ...NOON_BREAK, break_end: '2026-01-14T12:00:00.000Z' },
    rows: ['Mi., 14.01.2026, 12:30', 'Mi., 14.01.2026, 13:00'],
    workTimes: ['8 Std. 15 Min.', '7 Std. 45 Min.'],
  },
  {
    // The shorter day stays below the rule's threshold, so its break goes.
    name: 'end with an automatic break',
    before: { ...DAY, automaticBreak: true },
    after: { ...DAY, automaticBreak: true, clock_out: '2026-01-14T11:00:00.000Z' },
    rows: ['Mi., 14.01.2026, 16:00', 'Mi., 14.01.2026, 12:00'],
    workTimes: ['8 Std. 15 Min.', '4 Std. 45 Min.'],
  },
] satisfies ReadonlyArray<{
  name: string;
  before: RecordedWorkBlock;
  after: RecordedWorkBlock;
  rows: [string, string];
  workTimes: [string, string];
}>) {
  test(`an open dialog that is only read follows another person's change of the ${name}`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));
    await openContractFixture(page, 'entry-details');
    await readBlock(page, before);
    await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
    await expect(dialog.getByText(rows[0], { exact: true })).toBeVisible();
    await expectWorkTime(dialog, workTimes[0]);
    await readBlock(page, after);
    await expect(dialog.getByText(rows[1], { exact: true })).toBeVisible();
    await expect(dialog.getByText(rows[0], { exact: true })).toHaveCount(0);
    await expectWorkTime(dialog, workTimes[1]);
  });
}

test("a typed end and its working time stay when another person's change arrives", async ({ page }) => {
  const dialog = await editBlock(page, { ...DAY, ...NOON_BREAK });
  await typeInto(page, field(dialog, 'Arbeitsende'), ['1', '7']);
  await readBlock(page, { clock_in: DAY.clock_in, clock_out: '2026-01-14T13:00:00.000Z' });
  await expectShown(dialog, '14.01.2026', ['07:15', '12:00', '12:30', '17:00']);
  await expectWorkTime(dialog, '9 Std. 15 Min.');
  // Without the edit the dialog shows the block as it is recorded now.
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expectWorkTime(dialog, '6 Std. 45 Min.');
});

test('the working time follows the times while somebody edits them', async ({ page }) => {
  const dialog = await editBlock(page, { ...DAY, ...NOON_BREAK });
  await typeInto(page, field(dialog, 'Arbeitsende'), ['1', '7']);
  await expectWorkTime(dialog, '9 Std. 15 Min.');
  await typeInto(page, field(dialog, 'Pausenende'), ['ArrowRight', '4', '5']);
  await expectWorkTime(dialog, '9 Std.');
  // A break after the typed end lies outside the block and takes nothing off.
  await typeInto(page, field(dialog, 'Arbeitsende'), ['1', '1']);
  await expectWorkTime(dialog, '3 Std. 45 Min.');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expectWorkTime(dialog, '8 Std. 15 Min.');
});

test('an end typed below the threshold takes the automatic break out of the working time', async ({
  page,
}) => {
  const dialog = await editBlock(page, { ...DAY, automaticBreak: true });
  await expectWorkTime(dialog, '8 Std. 15 Min.');
  await typeInto(page, field(dialog, 'Arbeitsende'), ['1', '2']);
  await expectWorkTime(dialog, '4 Std. 45 Min.');
});

test('a block that ends with its break keeps its working time when the break ends later or the day changes', async ({
  page,
}) => {
  const dialog = await editBlock(page, { ...DAY, ...NOON_BREAK, jobAfterBreak: 'contract-other-job' });
  await expect(dialog.getByRole('button', { name: 'Entfernen' })).toHaveCount(0);
  await typeInto(page, field(dialog, 'Pausenende'), ['ArrowRight', '4', '5']);
  await expectWorkTime(dialog, '4 Std. 45 Min.');
  await typeInto(page, field(dialog, 'Datum des Arbeitsblocks'), ['ArrowUp']);
  await expect(field(dialog, 'Datum des Arbeitsblocks')).toHaveText('15.01.2026');
  await expectWorkTime(dialog, '4 Std. 45 Min.');
});

test('automatic breaks do not give a closed job the live notice', async ({ page }) => {
  const dialog = await editBlock(page, {
    ...DAY,
    ...NOON_BREAK,
    jobAfterBreak: 'contract-other-job',
    automaticBreak: true,
  });
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog.getByRole('button', { name: 'Bearbeiten' })).toBeVisible();
  await expect(dialog.getByText('Noch aktiv')).toHaveCount(0);
});

for (const { name, breakStart, workTime } of [
  { name: 'running block', breakStart: undefined, workTime: '3 Std. 45 Min.' },
  { name: 'running break', breakStart: '2026-12-15T09:30:00.000Z', workTime: '3 Std. 15 Min.' },
]) {
  test(`a ${name} counts until now in the month view and in its details`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));
    await openContractFixture(page, 'entry-details');
    await readBlock(page, {
      clock_in: '2026-12-15T06:15:00.000Z',
      ...(breakStart ? { break_start: breakStart } : {}),
    });
    await page.getByRole('button', { name: `Arbeitszeit 07:15–jetzt, ${workTime}`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
    await expect(dialog).toHaveAccessibleDescription('Aktive Sitzung');
    await expect(dialog.getByText(workTime, { exact: true })).toBeVisible();
  });
}
