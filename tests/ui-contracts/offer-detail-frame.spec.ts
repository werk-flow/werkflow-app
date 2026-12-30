import { expect, test } from '@playwright/test';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const [id, title, number, revision] of [
  ['offer-therme', 'Austausch Gastherme', 'ANG-2026-0042, Revision 1', 1],
  ['offer-steigleitung', 'Steigleitungen erneuern', 'ANG-2026-0041', 2],
] as const) {
  test(`${title} keeps its title and revision visible from 320 px`, async ({ page }) => {
    await openContractFixture(page, 'offer-list', {
      stylesheet: true,
      heading: 'Angebote',
      extraCss: appFonts(),
    });
    await page.evaluate((id) => window.listNavigationContract.commit(`/angebote/${id}?detail=1`), id);
    await showAppFonts(page);
    const main = page.getByRole('main');
    const path = main.getByRole('navigation', { name: 'Pfad', exact: true });
    await expect(path.getByRole('link', { name: 'Angebote', exact: true })).toHaveAttribute(
      'href',
      '/angebote',
    );
    await expect(main.getByRole('navigation')).toHaveCount(1);
    const heading = main.getByRole('heading', { level: 1, name: title, exact: true });
    await expect(heading).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
    const crumb = path.getByText(number, { exact: true });
    if (revision === 2) await expect(main.getByText('Revision 2', { exact: true })).toBeVisible();
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(crumb).toBeInViewport({ ratio: 1 });
      await expect(heading).toBeInViewport({ ratio: 1 });
      const overflow = (element: Element) => element.scrollWidth - element.clientWidth;
      expect(await crumb.evaluate(overflow), `number at ${width}px`).toBe(0);
      expect(await heading.evaluate(overflow), `title at ${width}px`).toBe(0);
      if (revision === 2) expect(await heading.evaluate((e) => e.clientWidth)).toBeLessThanOrEqual(880);
    }
  });
}
