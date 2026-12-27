import { expect, test, type Locator, type Page } from '@playwright/test';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// An employee adds forgotten time of today on a device in New York. The form checks it against the
// person's Berlin day first: while that day cannot be read, nothing is saved and nothing typed is lost.
test.use({ timezoneId: 'America/New_York' });

const DAY_NOT_LOADED = SHARED_FAILURE_MESSAGES.load_failed;

/** Opens the form with 07:30 to 11:00 typed; the day's next reads fail with these codes. */
async function openTypedForm(page: Page, failures: string[]): Promise<Locator> {
  // 12:00 in Berlin, 06:00 in New York.
  await page.clock.setFixedTime(new Date('2026-07-15T10:00:00Z'));
  await openContractFixture(page, 'manual-entry', { stylesheet: true });
  await page.evaluate((codes) => {
    window.uiContractManualEntryDay.failures = codes;
  }, failures);
  await page.getByRole('button', { name: 'Zeit nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
  await dialog.getByRole('group', { name: 'Einstempeln' }).focus();
  await page.keyboard.type('0730');
  await dialog.getByRole('group', { name: 'Ausstempeln' }).focus();
  await page.keyboard.type('1100');
  await expectTypedTimes(dialog);
  return dialog;
}

async function expectTypedTimes(dialog: Locator): Promise<void> {
  await expect(dialog.getByRole('group', { name: 'Einstempeln' })).toHaveText('07:30');
  await expect(dialog.getByRole('group', { name: 'Ausstempeln' })).toHaveText('11:00');
}

function save(dialog: Locator): Promise<void> {
  return dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
}

for (const { name, failure, sentence } of [
  { name: 'fails', failure: 'fetch_failed', sentence: DAY_NOT_LOADED },
  { name: 'fails unexpectedly', failure: 'unexpected_error', sentence: DAY_NOT_LOADED },
  { name: 'never arrives', failure: 'lost', sentence: DAY_NOT_LOADED },
  {
    name: 'is refused',
    failure: 'not_a_member',
    sentence: SHARED_FAILURE_MESSAGES.not_a_member,
  },
]) {
  test(`a day read that ${name} saves nothing, says so and keeps the typed times`, async ({ page }) => {
    const dialog = await openTypedForm(page, [failure]);
    await save(dialog);
    await expect(dialog.getByText(sentence, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
    await expectTypedTimes(dialog);
  });
}

test('a future start refused in start-only mode shows the reason in the form and keeps the start', async ({
  page,
}) => {
  const dialog = await openTypedForm(page, []);
  await dialog.getByRole('combobox', { name: 'Art des Eintrags' }).click();
  await page.getByRole('option', { name: 'Nur Einstempeln' }).click();
  await expect(dialog.getByRole('group', { name: 'Ausstempeln' })).toHaveCount(0);
  await save(dialog);
  await expectHeldWrite(page, 'manual-entry');
  await answerHeldWrite(page, 'future_start_without_end');
  await expect(
    dialog.getByText(
      'Der Beginn liegt in der Zukunft, und das Ende fehlt. Trag auch das Ende ein, oder trag den Beginn erst ein, wenn die Arbeit angefangen hat.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Einstempeln' })).toHaveText('07:30');
});

test('a second press reads the Berlin day again and saves the Berlin times', async ({ page }) => {
  const dialog = await openTypedForm(page, ['fetch_failed']);
  await save(dialog);
  await expect(dialog.getByText(DAY_NOT_LOADED, { exact: true })).toBeVisible();
  await save(dialog);
  await expectHeldWrite(page, 'manual-entry');
  await expect(dialog.getByText(DAY_NOT_LOADED, { exact: true })).toHaveCount(0);

  const berlinDay = { from: '2026-07-14T22:00:00.000Z', to: '2026-07-15T21:59:59.999Z' };
  const sent = await page.evaluate(() => ({
    reads: window.uiContractManualEntryDay.reads,
    saves: window.uiContractWrites.calls,
  }));
  expect(sent.reads).toMatchObject([berlinDay, berlinDay]);
  expect(sent.saves).toMatchObject([
    {
      input: {
        entries: [
          { entryType: 'clock_in', timestamp: '2026-07-15T05:30:00.000Z' },
          { entryType: 'clock_out', timestamp: '2026-07-15T09:00:00.000Z' },
        ],
      },
    },
  ]);

  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Antrag wurde zur Genehmigung eingereicht.');
});

test('the save button keeps its distance from the last field on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'manual-entry', { stylesheet: true });
  await page.getByRole('button', { name: 'Zeit nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
  const edge = (target: Locator, side: 'top' | 'bottom') =>
    target.evaluate((element, name) => element.getBoundingClientRect()[name], side);
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const lastField = dialog.getByRole('group', { name: 'Ausstempeln' });
  expect((await edge(save, 'top')) - (await edge(lastField, 'bottom'))).toBeGreaterThanOrEqual(8);
});

test('Enter in a time field saves the form once, also while the key is held', async ({ page }) => {
  const dialog = await openTypedForm(page, []);
  await expect(dialog.getByRole('group', { name: 'Ausstempeln' })).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expectHeldWrite(page, 'manual-entry');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);
});

for (const timezoneId of ['America/New_York', 'Pacific/Kiritimati']) {
  test.describe(`on a device in ${timezoneId}`, () => {
    test.use({ timezoneId });

    for (const { time, now, today, yesterday } of [
      { time: '23:50', now: '2026-07-15T21:50:00Z', today: '15.07.2026', yesterday: ['1', '4'] },
      { time: '00:10', now: '2026-07-15T22:10:00Z', today: '16.07.2026', yesterday: ['1', '5'] },
    ]) {
      test(`the form opens on Berlin's today at ${time}, and only a day before it asks for a reason`, async ({
        page,
      }) => {
        await page.clock.setFixedTime(new Date(now));
        await openContractFixture(page, 'manual-entry', { stylesheet: true });
        await page.getByRole('button', { name: 'Zeit nachtragen', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Zeit nachtragen', exact: true });
        const day = dialog.getByRole('group', { name: 'Datum' });
        const reason = dialog.getByRole('textbox', { name: 'Grund' });
        await expect(day).toHaveText(today);
        await expect(reason).toHaveCount(0);

        await day.focus();
        for (const key of yesterday) await page.keyboard.press(key);
        await expect(reason).toBeVisible();
      });
    }
  });
}
