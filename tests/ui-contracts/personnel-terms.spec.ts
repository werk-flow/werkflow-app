import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { CONDITION_ERROR_MESSAGES } from '@/components/mitarbeiter/employment-condition-format';
import { SCHEDULE_ERROR_MESSAGES } from '@/components/mitarbeiter/work-schedule-format';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A correction of a Wochenplan or a Kondition covers the values its form showed (employee-management.md):
// the same steps run on both forms.
type Values = Record<string, unknown>;
type Change = Parameters<NonNullable<Window['uiContractPersonnelTerms']>>[0];
const FORMS = [
  {
    form: 'Wochenplan',
    kind: 'updateWorkSchedule',
    edit: 'Wochenplan ab 01.01.2026 bearbeiten',
    dialog: 'Wochenplan bearbeiten',
    field: 'Freitag',
    outdated: SCHEDULE_ERROR_MESSAGES.stale_version,
    opened: { validFrom: '2026-01-01', dayMinutes: [480, 480, 480, 480, 480, 0, 0], note: null },
    // The person's own correction, then a colleague's.
    own: { text: '7', values: { dayMinutes: [480, 480, 480, 480, 420, 0, 0] } },
    other: { text: '6', values: { dayMinutes: [480, 480, 480, 480, 360, 0, 0] } },
    read: (values: Values): Change => ({ schedule: values }),
  },
  {
    form: 'Kondition',
    kind: 'updateEmploymentCondition',
    edit: 'Kondition vom 01.01.2026 bearbeiten',
    dialog: 'Kondition bearbeiten',
    field: 'Urlaubstage/Jahr',
    outdated: CONDITION_ERROR_MESSAGES.stale_version ?? '',
    opened: {
      validFrom: '2026-01-01',
      employmentType: 'vollzeit',
      weeklyHours: 40,
      vacationDaysPerYear: 30,
      note: null,
    },
    own: { text: '29', values: { vacationDaysPerYear: 29 } },
    other: { text: '28', values: { vacationDaysPerYear: 28 } },
    read: (values: Values): Change => ({ condition: values }),
  },
] as const;

const land = (page: Page, change: Change) =>
  page.evaluate((next) => window.uiContractPersonnelTerms?.(next), change);
const lastWrite = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);
const refreshes = (page: Page) =>
  page.evaluate(() => window.uiContractServices.navigation.filter((entry) => entry === 'refresh').length);

test('@ACCEPT a note keeps its opened value through a refresh and its draft through a refusal', async ({
  page,
}, info) => {
  await openContractFixture(page, 'personnel-terms', { stylesheet: true, extraCss: appFonts() });
  const section = page.getByRole('region', { name: 'Personalien' });
  await section.getByRole('button', { name: 'Notizen bearbeiten' }).click();
  const editor = section.getByRole('group', { name: 'Notizen' });
  const draft = editor.getByRole('textbox');
  await draft.fill('Service 14:30');
  await land(page, { record: { notes: 'Service 09:00', employeeNumber: 'MA-002' } });
  await expect(section.getByText('MA-002')).toBeVisible();
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updatePersonnelMasterData');
  expect(await lastWrite(page)).toEqual(['contract-record', { notes: 'Service 14:30' }, { notes: null }]);
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('alert')).toHaveText([CHANGED_MEANWHILE]);
  await expect(draft).toHaveValue('Service 14:30');
  expect(await refreshes(page)).toBe(1);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await page.screenshot({
        path: info.outputPath(`notes-${width}-${scheme}.png`),
        animations: 'disabled',
      });
    }
  }
  await editor.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(section.getByText('Service 09:00')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const { form, kind, edit, dialog: title, field, outdated, opened, own, other, read } of FORMS) {
  const open = async (page: Page) => {
    await page.getByRole('button', { name: edit, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    return {
      dialog,
      value: dialog.getByRole('textbox', { name: field, exact: true }),
      note: dialog.getByRole('textbox', { name: 'Notiz' }),
      save: dialog.getByRole('button', { name: 'Speichern', exact: true }),
    };
  };

  test(`a ${form} changed since its form opened is refused, and the next opening shows the current values`, async ({
    page,
  }) => {
    await openContractFixture(page, 'personnel-terms');
    const first = await open(page);
    await first.note.fill('Nur die Notiz');
    // A colleague's change reaches the list; the form keeps the values it showed, and names them.
    await land(page, read(other.values));
    await first.save.click();
    await expectHeldWrite(page, kind);
    expect(await lastWrite(page)).toMatchObject({
      shown: opened,
      input: { ...opened, note: 'Nur die Notiz' },
    });
    await answerHeldWrite(page, 'stale_version');
    await expect(first.dialog.getByText(outdated)).toBeVisible();
    await expect(first.note).toHaveValue('Nur die Notiz');
    expect(await refreshes(page)).toBe(1);

    await discardDialogEdits(page);
    await expect(first.dialog).toHaveCount(0);
    const second = await open(page);
    await expect(second.value).toHaveValue(other.text);
    await second.save.click();
    await expectHeldWrite(page, kind, kind);
    expect(await lastWrite(page)).toMatchObject({ shown: { ...opened, ...other.values } });
  });

  test(`a second ${form} correction starts from the first one before the page is read again`, async ({
    page,
  }) => {
    await openContractFixture(page, 'personnel-terms');
    const first = await open(page);
    await first.value.fill(own.text);
    await first.save.click();
    await expectHeldWrite(page, kind);
    await answerHeldWrite(page, null);
    await expect(first.dialog).toHaveCount(0);

    const second = await open(page);
    await expect(second.value).toHaveValue(own.text);
    await second.note.fill('Danach');
    await second.save.click();
    await expectHeldWrite(page, kind, kind);
    expect(await lastWrite(page)).toMatchObject({
      shown: { ...opened, ...own.values },
      input: { ...opened, ...own.values, note: 'Danach' },
    });
    await answerHeldWrite(page, null);
    await expect(second.dialog).toHaveCount(0);

    // The read that lands ends the kept values: a colleague's later change is not hidden behind them.
    await land(page, read(other.values));
    const third = await open(page);
    await expect(third.value).toHaveValue(other.text);
    await expect(third.note).toHaveValue('');
  });
}

test('the record invitation names the employee in full', async ({ page }) => {
  await openContractFixture(page, 'personnel-terms', { stylesheet: true });
  await land(page, { record: { userId: null, firstName: 'Rainer', lastName: 'Großmann' } });
  await page.getByRole('button', { name: 'Zugang einladen', exact: true }).click();
  const title = 'Zugang für Rainer Großmann einladen';
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
});
