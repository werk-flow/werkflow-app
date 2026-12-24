import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, openContractFixture } from './open-fixture';

// Creating a customer shows its likely duplicates before it saves: a draft
// without a match saves on the first press; a draft with one lists it with
// its reasons and „Öffnen“ and saves only on a second, deliberate press. A
// changed identifying field is a new draft and is checked again
// (werk-flow/werkflow-planning#323).
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'customer-create');
  await page.getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expect(page.getByRole('heading', { name: 'Neuen Kunden anlegen' })).toBeVisible();
});

/** Waits until the dialog has issued these saves, in order, and the gate holds the last open. */
async function expectSaves(page: Page, saves: readonly (readonly [string, unknown])[]): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        calls: window.uiContractWrites.calls.map((call) => [call.kind, call.input]),
        open: window.uiContractWrites.answer !== null,
      })),
    )
    .toEqual({ calls: saves, open: true });
}

const draft = { name: 'Erika Musterfrau', clientType: 'privat', phone: '030 4440123' };

test('a draft without a match saves on the first press', async ({ page }) => {
  await page.getByLabel('Name').fill(draft.name);
  await page.getByLabel('Telefon').fill(draft.phone);
  await page.getByRole('dialog').getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expectSaves(page, [['createClient', draft]]);
  await expect(page.getByRole('button', { name: 'Wird erstellt…' })).toBeVisible();

  await answerHeldWrite(page, null);
  await expect(page.getByRole('heading', { name: 'Neuen Kunden anlegen' })).toBeHidden();
  await expect(page.getByRole('alert').filter({ hasText: 'Kunde erfolgreich erstellt!' })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);
});

test('changing a customer number checks for duplicates again and a refused number stays editable', async ({
  page,
}) => {
  const dialog = page.getByRole('dialog');
  const number = dialog.getByLabel('Kundennummer');
  await dialog.getByLabel('Name').fill(draft.name);
  await number.fill(' 001-A ');
  await dialog.getByRole('radio', { name: 'Gewerblich' }).check();
  await number.press('Enter');
  const first = { name: draft.name, clientType: 'gewerblich', customerNumber: '001-A' };
  await expectSaves(page, [['createClient', first]]);
  await expect(number).toBeDisabled();
  await answerHeldWrite(page, 'possible_duplicates');
  await expect(dialog.getByText('Vielleicht schon Kunde')).toBeVisible();
  await number.fill('002-B');
  await expect(dialog.getByText('Vielleicht schon Kunde')).toBeHidden();
  await dialog.getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expectSaves(page, [
    ['createClient', first],
    ['createClient', { ...first, customerNumber: '002-B' }],
  ]);
  await answerHeldWrite(page, 'customer_number_taken');
  await expect(dialog.getByText('Diese Kundennummer ist bereits vergeben.')).toBeVisible();
  await expect(number).toHaveValue('002-B');
  await expect(number).toBeEditable();
  await expect(number).toBeFocused();
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await expect(number).toHaveAccessibleDescription('Diese Kundennummer ist bereits vergeben.');
  const mailbox = dialog.getByLabel('Rechnungs-E-Mail');
  await mailbox.fill('kein Postfach');
  await mailbox.press('Enter');
  await expect(mailbox).toHaveAttribute('aria-invalid', 'true');
  await expect(number).toHaveAccessibleDescription('Diese Kundennummer ist bereits vergeben.');
  await number.fill('003-C');
  await expect(dialog.getByText('Diese Kundennummer ist bereits vergeben.')).toHaveCount(0);
  await expect(number).not.toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Kunde hinzufügen' })).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`customer fields follow the phone call and fit the dialog at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
    await page.addStyleTag({ path: css });
    const dialog = page.getByRole('dialog');
    const phone = dialog.getByLabel('Telefon');
    const email = dialog.getByLabel('E-Mail', { exact: true });
    await phone.press('Tab');
    await expect(email).toBeFocused();
    const layout = await dialog.evaluate(async (root) => {
      await Promise.all(root.getAnimations().map((animation) => animation.finished));
      const form = root.querySelector('form');
      if (!form) throw new Error('Missing customer form');
      const bounds = form.getBoundingClientRect();
      const fields = Array.from(form.querySelectorAll('input:not([type="radio"]), textarea'), (field) => {
        const rect = field.getBoundingClientRect();
        return { left: rect.left - bounds.left, right: rect.right - bounds.left, top: rect.top - bounds.top };
      });
      return {
        columns: new Set(fields.map((field) => field.left)).size,
        fits: fields.every((field) => field.left >= 0 && field.right <= bounds.width),
        ordered: fields.every((field, i) => field.top >= (fields[i - 1]?.top ?? 0)),
      };
    });
    expect(layout).toEqual({ columns: width === 375 ? 1 : 2, fits: true, ordered: true });
    const cancel = dialog.getByRole('button', { name: 'Abbrechen' });
    if (width === 375) await expect(cancel).toBeHidden();
    else await expect(cancel).toBeVisible();
  });
}

test('a draft with a match lists it with its reasons and saves only on the second press', async ({
  page,
}) => {
  await page.getByLabel('Name').fill(draft.name);
  await page.getByLabel('Telefon').fill('030 999999');
  await page.getByRole('dialog').getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expectSaves(page, [['createClient', { ...draft, phone: '030 999999' }]]);
  await answerHeldWrite(page, 'possible_duplicates');

  const matches = page.getByRole('status').filter({ hasText: 'Vielleicht schon Kunde' });
  await expect(matches).toContainText('Erika Musterfrau');
  await expect(matches).toContainText('Gleich: Telefon, Name und PLZ');
  await expect(matches.getByRole('link', { name: 'Erika Musterfrau in neuem Tab öffnen' })).toHaveAttribute(
    'href',
    '/kunden/10000000-0000-4000-8000-000000000021',
  );
  await expect(page.getByRole('heading', { name: 'Neuen Kunden anlegen' })).toBeVisible();

  // A changed phone is another draft: its matches are unknown until it is checked.
  await page.getByLabel('Telefon').fill(draft.phone);
  await expect(matches).toBeHidden();
  await page.getByRole('dialog').getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expectSaves(page, [
    ['createClient', { ...draft, phone: '030 999999' }],
    ['createClient', draft],
  ]);
  await answerHeldWrite(page, 'possible_duplicates');
  await expect(matches).toBeVisible();

  // The deliberate second press creates the customer anyway.
  await page.getByRole('button', { name: 'Trotzdem neu anlegen' }).click();
  await expectSaves(page, [
    ['createClient', { ...draft, phone: '030 999999' }],
    ['createClient', draft],
    ['createClient:despite-matches', draft],
  ]);
  await expect(page.getByRole('heading', { name: 'Neuen Kunden anlegen' })).toBeHidden();
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert').filter({ hasText: 'Kunde erfolgreich erstellt!' })).toBeVisible();
});

// Invoice email validates before the server sees any personal data.
test('an invalid invoice email marks and focuses its field without saving', async ({ page }) => {
  await page.getByLabel('Name').fill(draft.name);
  await page.getByLabel('Rechnungs-E-Mail').fill('kein Postfach');
  await page.getByRole('dialog').getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expect(page.getByLabel('Rechnungs-E-Mail')).toBeFocused();
  await expect(page.getByLabel('Rechnungs-E-Mail')).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
});

test('customer creation keeps an invoice mailbox independently of the post preference', async ({ page }) => {
  await page.getByLabel('Name').fill(draft.name);
  await page.getByLabel('Rechnungs-E-Mail').fill('rechnung@lindenhof.example');
  await page.getByRole('radio', { name: 'Per Post' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expectSaves(page, [
    [
      'createClient',
      {
        name: 'Erika Musterfrau',
        clientType: 'privat',
        invoiceEmail: 'rechnung@lindenhof.example',
        invoiceDelivery: 'post',
      },
    ],
  ]);
  await answerHeldWrite(page, 'create_failed');
  await expect(page.getByLabel('Rechnungs-E-Mail')).toHaveValue('rechnung@lindenhof.example');
  await expect(page.getByRole('radio', { name: 'Per Post' })).toBeChecked();
});
