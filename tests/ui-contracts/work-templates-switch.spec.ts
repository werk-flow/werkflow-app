import { expect, test, type Locator } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function switchFrames(region: Locator) {
  return region.evaluate((pair) =>
    Array.from(pair.children, (frame) => {
      const top = frame.getBoundingClientRect().top;
      function box(element: Element | null | undefined) {
        if (!element) throw new Error('Missing template frame region');
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y: y - top, width, height };
      }
      const header = frame.querySelector('[data-page-header]');
      return {
        header: box(header),
        title: box(header?.querySelector('h1')),
        strip: box(header?.lastElementChild),
        body: box(frame.querySelector('[data-page-body]')),
      };
    }),
  );
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the template switch holds the route frame and offers no actions in ${colorScheme}`, async ({
    page,
  }) => {
    await switchScheme(page, colorScheme);
    await openContractFixture(page, 'work-templates-switch', {
      stylesheet: true,
      extraCss: appFonts() + '@media (width >= 768px) {section[aria-label] {margin-left: 248px}}',
    });
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const name of ['admin', 'buero', 'employee', 'unknown']) {
        const pair = page.getByRole('region', { name, exact: true });
        const office = name === 'admin' || name === 'buero';
        const inert = office ? pair.getByRole('group', { name: 'Platzhalter' }) : pair;
        await expect(inert.getByRole('link')).toHaveCount(0);
        await expect(inert.getByRole('button')).toHaveCount(0);
        if (!office) {
          await expect(pair).toBeVisible();
          await expect(pair.getByRole('heading')).toHaveCount(0);
          continue;
        }
        await expect(inert.getByRole('heading', { name: 'Arbeitsvorlagen', exact: true })).toBeVisible();
        const [placeholder, route] = await switchFrames(pair);
        expect(placeholder, `${name} at ${width} px`).toEqual(route);
      }
    }
  });
}
