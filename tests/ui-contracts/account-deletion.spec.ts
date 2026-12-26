import { expect, test, type Page } from '@playwright/test';
import type { AccountDeletionState } from '@/lib/account-deletion/own-state';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Konto löschen“ answers in the first frame: the request shows as made, or
// as gone, while the write is open, stays unconfirmed and locked until the
// refreshed props carry it, and turns back with the reason when refused.
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'account-deletion');
});

const ORGANIZATION = '00000000-0000-4000-8000-0000000000a1';
const requestButton = (page: Page) => page.getByRole('button', { name: 'Löschung anfragen', exact: true });
const withdrawButton = (page: Page) =>
  page.getByRole('button', { name: 'Anfrage zurückziehen', exact: true });
const requested = (page: Page) => visibleText(page, 'Löschung angefragt am');

async function releaseRefresh(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => window.uiContractAccountDeletionReleaseRefresh !== null))
    .toBe(true);
  await page.evaluate(() => window.uiContractAccountDeletionReleaseRefresh?.());
}

async function showState(page: Page, state: AccountDeletionState | 'load_failed'): Promise<void> {
  await page.evaluate((next) => {
    window.uiContractAccountDeletion = next;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, state);
}

test('a member asks and withdraws, and each answers at once and locks until the server confirms', async ({
  page,
}) => {
  await requestButton(page).click();
  await expect(requested(page)).toBeVisible();
  await expect(withdrawButton(page)).toBeDisabled();
  await expectHeldWrite(page, 'request-account-deletion');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toBe(ORGANIZATION);
  await answerHeldWrite(page, null);
  await expect(withdrawButton(page)).toBeDisabled();
  await releaseRefresh(page);
  await expect(withdrawButton(page)).toBeEnabled();
  await expect(visibleText(page, 'Löschung angefragt am 23.12.2026')).toBeVisible();

  await withdrawButton(page).click();
  await expect(requested(page)).toHaveCount(0);
  await expect(requestButton(page)).toBeDisabled();
  await expectHeldWrite(page, 'request-account-deletion', 'withdraw-account-deletion');
  await answerHeldWrite(page, null);
  await releaseRefresh(page);
  await expect(requestButton(page)).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a refused request turns back and says why', async ({ page }) => {
  await requestButton(page).click();
  await expectHeldWrite(page, 'request-account-deletion');
  await answerHeldWrite(page, 'write_failed');
  await expect(page.getByRole('alert')).toHaveText(
    'Deine Anfrage konnte nicht gesendet werden. Versuche es erneut.',
  );
  await expect(requested(page)).toHaveCount(0);
  await expect(requestButton(page)).toBeEnabled();
});

test('an Admin gets the way to the organization only while it can be deleted, and never a request', async ({
  page,
}) => {
  const way = page.getByRole('link', { name: 'Zur Organisation', exact: true });
  await showState(page, { kind: 'admin', organizationDeletable: true });
  await expect(way).toHaveAttribute('href', '/einstellungen/organisation');
  await expect(requestButton(page)).toHaveCount(0);

  await showState(page, { kind: 'admin', organizationDeletable: false });
  await expect(visibleText(page, 'kann zurzeit nicht gelöscht werden')).toBeVisible();
  await expect(way).toHaveCount(0);
  await expect(requestButton(page)).toHaveCount(0);
});

test('a failed read offers the retry instead of a request', async ({ page }) => {
  await showState(page, 'load_failed');
  await expect(page.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  await expect(requestButton(page)).toHaveCount(0);
});
