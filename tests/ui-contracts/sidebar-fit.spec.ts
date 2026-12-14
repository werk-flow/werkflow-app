import { expect, test } from '@playwright/test';
import { Constants } from '@werkflow/database-types';
import { navItemsFor } from '@/components/sidebar/sidebar-nav-items';
import breaches from '@/lib/ui/sidebar-fit-baseline.json';
import { openContractFixture } from './open-fixture';

// The sidebar shows every link and the profile card without scrolling at 1280 × 800, for every
// role (werk-flow/werkflow-planning#912). lib/ui/sidebar-fit-baseline.json names each role whose
// sidebar does not fit yet; it only shrinks, and a role that fits must leave it. The contract
// renders the real app shell with the compiled stylesheet and the WerkFlow KI entry, the longest
// sidebar a member of a released organization gets.

for (const role of Constants.public.Enums.org_role) {
  const breach = breaches.includes(role);
  test(`the ${role} sidebar ${breach ? 'is a known overflow' : 'fits'} at 1280 × 800`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-14T09:00:00Z'));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((member) => {
      window.sidebarFitRole = member;
    }, role);
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const sidebar = page.getByRole('complementary', { name: 'Seitenleiste' });
    await expect(sidebar.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link')).toHaveCount(
      navItemsFor(role).length + 1,
    );
    // How far the sidebar's content reaches below the window: its last part is the profile card.
    const overflow = await sidebar.evaluate((aside) =>
      Math.ceil(
        Math.max(...Array.from(aside.children, (part) => part.getBoundingClientRect().bottom)) -
          window.innerHeight,
      ),
    );
    if (breach)
      expect(overflow, `the ${role} sidebar fits now: remove it from lib/ui/sidebar-fit-baseline.json`).toBeGreaterThan(0);
    else expect(overflow, `the ${role} sidebar reaches ${overflow} px below 800 px`).toBeLessThanOrEqual(0);
  });
}
