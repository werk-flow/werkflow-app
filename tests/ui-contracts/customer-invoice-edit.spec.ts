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
      name: 'Erika Musterfrau',
      clientType: 'privat',
      phone: '030 5550123',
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
      input: { name: 'Erika Musterfrau', clientType: 'privat', customerNumber },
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
      name: 'Erika Musterfrau',
      clientType: 'privat',
      invoiceEmail: '',
      invoiceDelivery: 'email',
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
      name: 'Erika Musterfrau',
      clientType: 'privat',
      email: '',
      phone: '',
      address: '',
      notes: '',
    },
  });
  await answerHeldWrite(page, 'update_failed');
});
