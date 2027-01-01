import { randomUUID } from 'node:crypto';
import { expectBannerAfter } from '../../golden/support/steps/shared';
import { expect, test } from '../support/fixtures';
import {
  expectCorrectionOwners,
  handoverJourney,
  prepareCorrectionMonth,
} from '../support/accounting-correction';
import { uuidSchema } from '../../../lib/validation/uuid';

test('Büro replaces a rejected handover once, retaining its original ZIP and every invoice @AUDIT-W3', async ({
  bueroPage: page,
  world,
}) => {
  const invoices = [randomUUID(), randomUUID()] as const;
  prepareCorrectionMonth(world, invoices);
  const office = handoverJourney(page);
  await page.goto('/rechnungen/buchhaltung/2025-11');
  await office.close.click();
  await expect(office.send).toBeVisible();
  const saved = page.url();
  const original = await office.zip();
  expect(original.length).toBeGreaterThan(22);
  await office.send.click();
  await office.reject.click();
  await office.reason.fill('Bitte auf Konto 8401 buchen.');
  await office.submit.click();
  await office.accounts.click();
  await expect(office.account).toHaveValue('8400');
  await office.account.fill('8401');
  await expectBannerAfter(page, office.saved, () => office.save.click());
  await page.goto(saved);
  await office.review.click();
  await expect(office.main).toContainText(office.difference);
  await page.goBack();
  await expect(page).toHaveURL(saved);
  await office.review.click();
  await expect(office.main).toContainText(office.difference);
  await page.reload();
  await expect(office.main).toContainText(office.summary);
  await office.close.click();
  await office.send.click();
  await office.accept.click();
  await expect(office.accept).toHaveCount(0);
  await expect(office.main).toContainText(office.accepted);
  const corrected = page.url();
  const successor = uuidSchema.parse(new URL(corrected).searchParams.get('stapel'));
  await office.previous.click();
  await expect(page).toHaveURL(saved);
  await expect(office.main).toContainText(office.replaced);
  expect(await office.zip(true)).toEqual(original);
  await office.next.click();
  await expect(page).toHaveURL(corrected);
  await expect(office.main).toContainText(office.accepted);
  await expectCorrectionOwners(world.orgId, invoices, successor);
});
