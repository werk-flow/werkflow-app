import type { Page } from '@playwright/test';
import { seedInvoiceChain } from '../../golden/support/db/invoices';
import { freezeLiveUpdates, realtimeSubscribed } from '../../golden/support/live';
import { hydrated, hydratedAndSettled, settled } from '../../golden/support/steps/interaction';
import { expect, test } from '../support/fixtures';
import { paymentCopy as copy } from '../support/invoice-steps';

const gross = '128,52 €',
  afterWrong = '108,52 €',
  remaining = '100,00 €';
async function record(page: Page, amount: string) {
  await page.getByRole('main').getByRole('button', { name: copy.payment, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.payment });
  await dialog.getByLabel(copy.amount).fill(amount);
  await dialog.getByRole('button', { name: copy.payment }).click();
  await expect(dialog).toHaveCount(0);
}

test('a wrong receipt stays in the invoice after correction and only settlement removes the row @AUDIT-W3-INVOICE-PAYMENTS @AUDIT-W3', async ({
  bueroPage: phone,
  adminPage: office,
  world,
}) => {
  const { originalId, originalNumber } = await seedInvoiceChain({
    orgId: world.orgId,
    actorId: world.users.buero.id,
    customerName: 'Hausverwaltung Birkenhof ' + world.runId,
    state: 'issued',
  });
  const list = '/rechnungen/offene-posten?q=' + encodeURIComponent(originalNumber);
  const main = phone.getByRole('main');
  const balance = phone.getByRole('region', { name: copy.amount, exact: true });
  const history = phone.getByRole('region', { name: copy.history, exact: true });
  const row = office.getByRole('row').filter({ hasText: originalNumber });
  await test.step('Open the current customer invoice on the phone and its row in another session', async () => {
    await freezeLiveUpdates(phone);
    await phone.setViewportSize({ width: 375, height: 812 });
    // An invoice can be issued only today. The overdue filter must exclude it.
    await phone.goto(list + '&frist=ueberfaellig');

    await expect(main.getByText(copy.noResults)).toBeVisible();
    await phone.goto(list);
    const invoice = main.getByRole('link', { name: copy.openInvoice });
    await expect(invoice).toContainText(originalNumber);
    await expect(main.getByRole('button', { name: copy.payment })).toHaveCount(0);
    await invoice.click();
    await expect(phone).toHaveURL((url) => url.pathname === '/rechnungen/' + originalId);
    // The frozen phone hydrates without ever joining the realtime channel.
    await hydrated(phone);
    await settled(phone);
    await expect(balance).toContainText(copy.open('128,52'));
    await office.setViewportSize({ width: 768, height: 900 });
    await office.goto(list);

    await expect(row).toContainText(gross);
    await expect(realtimeSubscribed(office)).toBeAttached();
    await hydratedAndSettled(office);
  });
  await test.step('A receipt updates both balances with live updates frozen on the phone', async () => {
    await record(phone, '20');
    await expect(balance).toContainText(copy.open('108,52'));
    await expect(row).toContainText(afterWrong);
  });
  await test.step('Undo keeps the author’s entry and the reason on reload', async () => {
    await history.getByRole('button', { name: copy.menu }).click();
    await phone.getByRole('menuitem', { name: copy.undo }).click();
    const dialog = phone.getByRole('dialog', { name: copy.reversal });
    await dialog.getByLabel(copy.reason).fill(copy.mistake);
    await dialog.getByRole('button', { name: copy.undo }).click();
    await expect(dialog).toHaveCount(0);
    await expect(history).toContainText(copy.mistake);
    await expect(balance).toContainText(copy.open('128,52'));
    await phone.reload();
    await expect(history).toContainText(copy.mistake);
    await expect(history.getByRole('button', { name: copy.menu })).toHaveCount(0);
    await expect(balance).toContainText(copy.open('128,52'));
  });
  await test.step('Correct the amount and settle the rest from the tablet row', async () => {
    await hydrated(phone);
    await settled(phone);
    await record(phone, '28,52');
    await expect(balance).toContainText(copy.open('100,00'));
    await expect(row).toContainText(remaining);
    await row.getByRole('button', { name: copy.payment }).click();
    const settle = office.getByRole('dialog', { name: copy.payment });
    await expect(settle.getByLabel(copy.amount)).toHaveValue('100,00');
    await settle.getByRole('button', { name: copy.payment }).click();
    await expect(settle).toHaveCount(0);
    await expect(office.getByRole('main').getByText(copy.noResults)).toBeVisible();
    await expect(row).toHaveCount(0);
    await phone.reload();
    await expect(balance).toContainText(copy.open('0,00'));
    await expect(history.getByRole('listitem')).toHaveCount(3);
  });
});
