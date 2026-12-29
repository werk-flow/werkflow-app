import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractDriftLayout = { page: 'field', fault: 'live-field', example: 'ready' };
  });
  await openContractFixture(page, 'drift-layouts', { stylesheet: true, heading: 'Wärmepumpe prüfen' });
});

test('the field visit leaves room above the route button on phones', async ({ page }) => {
  const quick = page.getByRole('main').locator('[data-pattern-region="quick"]');
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(quick).toHaveCSS('margin-top', width < 768 ? '14px' : '12px');
  }
});

test('wide visits put the live material between contact and order without moving an edit or losing focus', async ({
  page,
}) => {
  const main = page.getByRole('main');
  const contact = main.getByTestId('field-work-pack-contact');
  const reference = main.getByRole('link', { name: /^AUF-.*-LAYOUT$/ });
  const material = main.getByText('Material', { exact: true });
  const draft = main.getByRole('textbox', { name: 'Notiz' });
  await draft.fill('Druck geprüft');
  const original = await material.elementHandle();
  for (const width of [1920, 1280, 375, 1920]) {
    await page.setViewportSize({ width, height: 812 });
    await main.evaluate((element) => {
      element.style.marginInlineStart = innerWidth >= 768 ? '248px' : '0';
    });
    await expect(contact).toBeVisible({ visible: width !== 375 });
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('Druck geprüft');
    expect(await material.evaluate((node, first) => node === first, original)).toBe(true);
    const stock = await material.boundingBox();
    if (!stock) throw new Error('Missing material');
    if (width === 1920) {
      const person = await contact.boundingBox();
      const link = await reference.boundingBox();
      if (!person || !link) throw new Error('Missing contact or job number');
      expect(stock.x).toBe(person.x);
      expect(stock.y).toBeGreaterThan(person.y + person.height);
      expect(link.y).toBeGreaterThan(stock.y + stock.height);
    } else {
      const photo = await main.getByRole('button', { name: 'Foto' }).boundingBox();
      const note = await draft.boundingBox();
      if (!photo || !note) throw new Error('Missing photo or proof');
      expect(stock.y).toBeGreaterThan(photo.y);
      expect(stock.y).toBeLessThan(note.y);
      if (width === 1280) await expect(reference).toBeVisible();
    }
  }
  await main.getByRole('tab', { name: 'Details' }).click();
  await expect(material).toBeHidden();
  await expect(reference).toBeVisible();
  await main.getByRole('tab', { name: 'Arbeitsnachweis' }).click();
  await expect(draft).toHaveValue('Druck geprüft');
});
