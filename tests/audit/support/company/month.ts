import { expect, type Page } from '@playwright/test';
import { previousTestBusinessMonth } from '../../../../lib/testing/runner/business-date';
import { kiOrganizationFor } from '../../../golden/support/db/ki';
import { preparePeriodMonth } from '../../../golden/support/steps/time-tracking';
import { openRolePage } from '../../../golden/support/streamed-content';
import type { TestWorld } from '../../../golden/support/world';
import { surfaceFixture } from '../surface-fixtures';

/**
 * Last month's prepared period. Only the page can calculate a month, so the
 * owner prepares it there, in a session of their own, the first time a screen
 * needs it.
 */
export async function prepareMonth(page: Page, world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'company.month', async () => {
    const browser = page.context().browser();
    if (!browser) throw new Error('The month needs a browser for the owner.');
    const { organizationId, users } = await kiOrganizationFor(world);
    const owner = await openRolePage({
      browser,
      baseUrl: new URL(page.url()).origin,
      world,
      role: 'admin',
      account: { user: users.admin, organizationId },
    });
    await preparePeriodMonth(owner.page, previousTestBusinessMonth().month);
    await expect(owner.page).toHaveURL(/\/zeiterfassung\/perioden\/[0-9a-f-]{36}$/);
    await owner.context.close();
    return 'prepared';
  });
}
