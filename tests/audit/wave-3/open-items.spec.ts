import { expectGone } from '../../golden/support/steps/shared';
import { seedOpenPair } from '../../golden/support/db/open-items';
import { freezeLiveUpdates } from '../../golden/support/live';
import { expect, test } from '../support/fixtures';
import {
  NO_MATCHING_ITEMS,
  confirmOffset,
  offsetLayer,
  offsetTrigger,
  openItemRow,
} from '../support/invoice-steps';

test('setting off equal amounts removes both open items in the save response @AUDIT-W3-OPEN-ITEMS @AUDIT-W3', async ({
  bueroPage: page,
  world,
}) => {
  const suffix = seedOpenPair(world.orgId, world.users.buero.id);
  await freezeLiveUpdates(page);
  await page.goto('/rechnungen/offene-posten?bei=lieferanten&q=' + suffix);
  const invoice = openItemRow(page, 'RE-' + suffix);
  const credit = openItemRow(page, 'GS-' + suffix);
  await expect(invoice).toBeVisible();
  await expect(credit).toBeVisible();
  await offsetTrigger(page, suffix).click();
  await confirmOffset(page).click();
  await expect(offsetLayer(page)).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(NO_MATCHING_ITEMS);
  await expectGone(invoice);
  await expectGone(credit);
});
