import { discardDialogEdits } from './dialog-actions';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

test('an unrelated edit preserves a delivery change made elsewhere after opening', async ({ page }) => {
  await openContractFixture(page, 'customer-create');
  await page.getByRole('button', { name: 'Kundenbearbeitung öffnen' }).click();
  await page.evaluate(() => window.uiContractClientDeliveryChangedElsewhere?.());
  await page.getByLabel('Telefon').fill('030 5550123');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'updateClient');
  const call = await page.evaluate(() => window.uiContractWrites.calls.at(-1));
  expect(call?.input).toEqual({
    clientId: '10000000-0000-4000-8000-000000000003',
    input: {
      phone: '030 5550123',
      expected: { phone: '030 5550100' },
    },
  });
  await answerHeldWrite(page, 'update_failed');
});

test('a taken customer number can be corrected or cleared without losing the edit', async ({ page }) => {
  await openContractFixture(page, 'customer-create');
  await page.getByRole('button', { name: 'Kundenbearbeitung öffnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Kunde bearbeiten' });
  const number = dialog.getByLabel('Kundennummer');
  await expect(number).toHaveValue('A-01');
  for (const customerNumber of ['A-02', '']) {
    await number.fill(customerNumber);
    if (!customerNumber) {
      await expect(dialog.getByText('Diese Kundennummer ist bereits vergeben.')).toHaveCount(0);
      await expect(number).not.toHaveAttribute('aria-invalid', 'true');
    }
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, 'updateClient', ...(customerNumber ? [] : ['updateClient']));
    const call = await page.evaluate(() => window.uiContractWrites.calls.at(-1));
    expect(call?.input).toEqual({
      clientId: '10000000-0000-4000-8000-000000000003',
      input: { customerNumber, expected: { customerNumber: 'A-01' } },
    });
    await answerHeldWrite(page, customerNumber ? 'customer_number_taken' : 'update_failed');
    if (customerNumber) {
      await expect(dialog.getByText('Diese Kundennummer ist bereits vergeben.')).toBeVisible();
      await expect(number).toBeFocused();
      await expect(number).toHaveAttribute('aria-invalid', 'true');
      await expect(number).toHaveAccessibleDescription('Diese Kundennummer ist bereits vergeben.');
      const mailbox = dialog.getByLabel('Rechnungs-E-Mail');
      const original = await mailbox.inputValue();
      await mailbox.fill('kein Postfach');
      await mailbox.press('Enter');
      await expect(mailbox).toHaveAttribute('aria-invalid', 'true');
      await expect(number).toHaveAccessibleDescription('Diese Kundennummer ist bereits vergeben.');
      await mailbox.fill(original);
    }
    await expect(number).toHaveValue(customerNumber);
  }
});

test('an intentional invoice mailbox clear and delivery change are submitted', async ({ page }) => {
  await openContractFixture(page, 'customer-create');
  await page.getByRole('button', { name: 'Kundenbearbeitung öffnen' }).click();
  await page.getByLabel('Rechnungs-E-Mail').fill('');
  await page.getByRole('radio', { name: 'Per E-Mail' }).check();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'updateClient');
  const call = await page.evaluate(() => window.uiContractWrites.calls.at(-1));
  expect(call?.input).toEqual({
    clientId: '10000000-0000-4000-8000-000000000003',
    input: {
      invoiceEmail: '',
      invoiceDelivery: 'email',
      expected: { invoiceEmail: 'original@lindenhof.example', invoiceDelivery: 'post' },
    },
  });
  await answerHeldWrite(page, 'update_failed');
});

test('an emptied contact field or note is submitted as empty', async ({ page }) => {
  await openContractFixture(page, 'customer-create');
  await page.getByRole('button', { name: 'Kundenbearbeitung öffnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Kunde bearbeiten' });
  for (const label of ['E-Mail', 'Telefon', 'Adresse', 'Notizen']) {
    await dialog.getByLabel(label, { exact: true }).fill('');
  }
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'updateClient');
  const call = await page.evaluate(() => window.uiContractWrites.calls.at(-1));
  expect(call?.input, 'the save names every field the user emptied').toEqual({
    clientId: '10000000-0000-4000-8000-000000000003',
    input: {
      email: '',
      phone: '',
      address: '',
      notes: '',
      expected: {
        email: 'erika@lindenhof.example',
        phone: '030 5550100',
        address: 'Lindenweg 1, 10115 Berlin',
        notes: 'Schlüssel beim Hausmeister',
      },
    },
  });
  await answerHeldWrite(page, 'update_failed');
});

test('a refused customer edit keeps the draft and compares the same opened values until reopened', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-create', { stylesheet: true });
  const open = page.getByRole('button', { name: 'Kundenbearbeitung öffnen' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Kunde bearbeiten' });
  const email = dialog.getByLabel('Rechnungs-E-Mail');
  await email.fill('office@lindenhof.example');
  await dialog.getByPlaceholder('Kundenname').fill('Alpha');
  await dialog.getByRole('radio', { name: 'Gewerblich' }).check();
  for (const repeat of [false, true]) {
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, 'updateClient', ...(repeat ? ['updateClient'] : []));
    const call = await page.evaluate(() => window.uiContractWrites.calls.at(-1));
    expect(call?.input).toEqual({
      clientId: '10000000-0000-4000-8000-000000000003',
      input: {
        name: 'Alpha',
        clientType: 'gewerblich',
        invoiceEmail: 'office@lindenhof.example',
        expected: {
          name: 'Erika Musterfrau',
          clientType: 'privat',
          invoiceEmail: 'original@lindenhof.example',
        },
      },
    });
    await answerHeldWrite(page, 'client_changed');
    await page.evaluate(() => window.uiContractClientDeliveryChangedElsewhere?.());
    await expect(dialog.getByText(CHANGED_MEANWHILE, { exact: true })).toBeVisible();
    await expect(email).toHaveValue('office@lindenhof.example');
    await expect(dialog.getByPlaceholder('Kundenname')).toHaveValue('Alpha');
    await expect(dialog.getByRole('radio', { name: 'Gewerblich' })).toBeChecked();
  }
  await discardDialogEdits(page);
  await open.click();
  await expect(email).toHaveValue('changed@lindenhof.example');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'updateClient', 'updateClient', 'updateClient');
  expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toEqual({
    clientId: '10000000-0000-4000-8000-000000000003',
    input: { expected: {} },
  });
  await answerHeldWrite(page, 'no_changes');
  await expect(dialog).toBeHidden();
});

test('a refresh during a customer note edit keeps the opened null and a refusal keeps the text', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const record = page.getByRole('group', { name: 'Geladene Arbeit' });
  await record.getByRole('button', { name: 'Notizen bearbeiten' }).click();
  const field = record.getByRole('group', { name: 'Notizen', exact: true });
  const note = field.getByRole('textbox');
  await note.fill('Schlüssel beim Hausmeister');
  await page.evaluate(() => window.uiContractClientNoteChangedElsewhere?.());
  await expect(record.getByRole('definition').getByText('KD-10013', { exact: true })).toBeVisible();
  await field.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateClient');
  const call = await page.evaluate(() => window.uiContractWrites.calls.at(-1));
  expect(call?.input).toEqual({
    clientId: '10000000-0000-4000-8000-000000000003',
    input: { notes: 'Schlüssel beim Hausmeister', expected: { notes: null } },
  });
  await answerHeldWrite(page, 'client_changed');
  await expect(field.getByText(CHANGED_MEANWHILE, { exact: true })).toBeVisible();
  await expect(note).toHaveValue('Schlüssel beim Hausmeister');
});
