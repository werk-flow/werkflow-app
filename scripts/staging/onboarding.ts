import { expect, type Page } from '@playwright/test';
import { runOrganizationName } from '../../lib/testing/staging/runs';
import { hydrated } from '../../tests/golden/support/steps/interaction';
import {
  payInCheckout,
  runOrganization,
  signIn,
  type Actor,
  type CheckoutMethod,
  type Kit,
  type RunOrganization,
} from './kit';

export async function onboardAdmin(
  kit: Kit,
  page: Page,
  admin: Actor,
  method: CheckoutMethod,
): Promise<RunOrganization> {
  await signIn(page, admin);
  await page.goto('/upgrade');
  await hydrated(page);
  await page.getByRole('button', { name: 'Weiter zur Zahlung' }).click();
  await payInCheckout(page, method);
  await hydrated(page);
  await page.getByLabel('Name der Organisation').fill(runOrganizationName(admin.runId));
  await page.getByRole('button', { name: 'Organisation erstellen' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Organisation erstellt — Du bist jetzt Admin.' }),
  ).toBeVisible({ timeout: 30_000 });
  return runOrganization(kit, admin);
}
