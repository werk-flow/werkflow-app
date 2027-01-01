import { seedOpenPair } from '../../golden/support/db/open-items';
import { freezeLiveUpdates } from '../../golden/support/live';
import { hydrated, settled } from '../../golden/support/steps/interaction';
import { expectGone } from '../../golden/support/steps/shared';
import { expect, test } from '../support/fixtures';
import { paymentCopy as copy, supplierPaymentCopy as supplier } from '../support/invoice-steps';

test('Skonto and its payment reverse separately before a set-off closes and links both documents @AUDIT-W3-OPEN-ITEMS @AUDIT-W3', async ({
  bueroPage: page,
  world,
}) => {
  const suffix = await seedOpenPair(world.orgId, world.users.buero.id);
  const number = 'RE-' + suffix;
  const note = 'GS-' + suffix;
  const list = '/rechnungen/offene-posten?bei=lieferanten&q=' + suffix;
  const invoice = page.getByRole('row').filter({ hasText: number });
  const credit = page.getByRole('row').filter({ hasText: note });
  const history = page.getByRole('region', { name: copy.history, exact: true });
  await freezeLiveUpdates(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(list);
  await hydrated(page);
  await settled(page);
  const link = await invoice.getByRole('link', { name: copy.openInvoice }).getAttribute('href');
  if (!link) throw new Error('Supplier row must open its document');
  await invoice.getByRole('button', { name: copy.payment }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(copy.amount).fill('210');
  await expect(dialog.getByRole('radio', { name: supplier.skonto })).toBeChecked();
  await dialog.getByRole('button', { name: copy.payment }).click();
  // An open dialog hides the list from role queries, so absence counts only after it closes.
  await expect(dialog).toHaveCount(0);
  await expect(credit).toBeVisible();
  await expectGone(invoice);
  await page.goto(link);
  await hydrated(page);
  await settled(page);
  await expect(history.getByRole('listitem')).toHaveCount(2);
  for (const label of [supplier.payment, supplier.skonto]) {
    const row = history.getByRole('listitem').filter({ hasText: label });
    await row.getByRole('button', { name: copy.menu }).click();
    await page.getByRole('menuitem', { name: copy.undo }).click();
    await dialog.getByLabel(copy.reason).fill(copy.mistake);
    await dialog.getByRole('button', { name: copy.undo }).click();
    await expect(row).toContainText(copy.mistake);
  }
  await page.goto(list);
  await hydrated(page);
  await settled(page);
  await credit.getByRole('button', { name: supplier.offset }).click();
  await dialog.getByRole('button', { name: supplier.offset, exact: true }).click();
  await expect(page.getByRole('main')).toContainText(copy.noResults);
  await page.goto(link);
  await expect(history.getByRole('link', { name: supplier.linkedCredit + note })).toBeVisible();
  await page.reload();
  await history.getByRole('link', { name: supplier.linkedCredit + note }).click();
  await expect(history.getByRole('link', { name: supplier.linkedInvoice + number })).toHaveAttribute(
    'href',
    link,
  );
  await page.reload();
  await expect(history.getByRole('link', { name: supplier.linkedInvoice + number })).toHaveAttribute(
    'href',
    link,
  );
});
