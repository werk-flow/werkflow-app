import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function sizeRecord(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  const main = page.getByRole('main');
  await main.evaluate((element, width) => {
    element.style.marginInlineStart = width >= 768 ? '248px' : '0';
  }, width);
}

async function loadingFacts(page: Page) {
  return page
    .getByRole('main')
    .locator('[data-pattern-region="facts"]')
    .evaluate((facts) => {
      const bars = Array.from(facts.querySelectorAll('[data-slot="skeleton"]'));
      const [customer, name, type, , , phone, site, , , access] = bars;
      const project = facts.querySelector('section[aria-label="Projekt"]');
      if (!customer || !name || !type || !phone || !site || !access || !project)
        throw Error('Missing customer, contact, site or project placeholder');
      const top = (element: Element) => element.getBoundingClientRect().top;
      const label = (element: Element) => {
        const style = getComputedStyle(element);
        return [style.fontSize, style.fontWeight, style.lineHeight];
      };
      return {
        labels: [label(customer), label(site)],
        name: top(name) - top(customer),
        type: top(type) - top(name),
        gap: top(site) - phone.getBoundingClientRect().bottom,
        site: top(site) - top(customer),
        siteHeight: access.getBoundingClientRect().bottom - top(site),
        project: top(project) - top(customer),
      };
    });
}

async function populatedPositions(page: Page) {
  const customer = page.getByRole('region', { name: 'Kunde', exact: true });
  const site = page.getByRole('region', { name: 'Einsatzort', exact: true });
  const project = page.getByRole('region', { name: 'Projekt', exact: true });
  const start = await customer.evaluate((element) => element.getBoundingClientRect().top);
  // The fixture omits the contact, its phone and the access note. Each adds a 20 px line and a 4 px gap.
  const line = 20 + 4;
  return {
    site: (await site.evaluate((element) => element.getBoundingClientRect().top)) - start + 2 * line,
    project: (await project.evaluate((element) => element.getBoundingClientRect().top)) - start + 3 * line,
  };
}

for (const theme of ['light', 'dark'] as const) {
  test(`project loading reserves one contact and an access note before the project heading in ${theme}`, async ({
    page,
    context,
  }) => {
    const ready = await context.newPage();
    for (const view of [page, ready]) {
      await view.addInitScript((loading) => {
        window.uiContractJobRecord = loading ? 'office-project-loading' : 'office-project';
      }, view === page);
      await openContractFixture(view, 'edit-job', { stylesheet: true, extraCss: appFonts() });
      await switchScheme(view, theme);
      await view.evaluate(() => document.fonts.ready);
    }
    for (const width of [320, 375, 768, 1280, 1920]) {
      await Promise.all([sizeRecord(page, width), sizeRecord(ready, width)]);
      const label = ['12px', '500', '16px'];
      expect.soft(await loadingFacts(page), 'project facts at ' + width).toEqual({
        labels: [label, label],
        name: 20,
        type: 24,
        gap: 22,
        siteHeight: 88,
        ...(await populatedPositions(ready)),
      });
    }
  });
}
