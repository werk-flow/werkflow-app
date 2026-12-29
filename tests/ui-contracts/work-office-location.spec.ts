import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test('office customer and site facts keep their spacing and compact icons across record layouts', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractJobRecord = 'office-project';
  });
  await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
  const customer = page.getByRole('region', { name: 'Kunde', exact: true });
  const site = page.getByRole('region', { name: 'Einsatzort', exact: true });
  await expect(customer.getByRole('link', { name: '030 000000' })).toHaveAttribute('href', 'tel:030000000');
  for (const width of [375, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const bottom = await customer.evaluate((element) => element.getBoundingClientRect().bottom);
    const top = await site.evaluate((element) => element.getBoundingClientRect().top);
    expect(top - bottom, 'space between customer and site at ' + width).toBe(22);
    for (const section of [customer, site]) {
      const label = section.getByRole('heading');
      await expect(label).toHaveCSS('font-size', '12px');
      await expect(label).toHaveCSS('font-weight', '500');
      const icon = section.locator('svg');
      await expect(icon).toHaveCSS('width', '15px');
      await expect(icon).toHaveCSS('height', '15px');
    }
  }
});
