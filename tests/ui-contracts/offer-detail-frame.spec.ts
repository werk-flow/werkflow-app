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

test('draft facts pair on desktop, stack on phones and keep the terms and paragraphs readable', async ({
  page,
}) => {
  await openContractFixture(page, 'offer-list', {
    stylesheet: true,
    heading: 'Angebote',
    extraCss: appFonts(),
  });
  await page.evaluate(() => window.listNavigationContract.commit('/angebote/offer-steigleitung?detail=1'));
  const summary = page.getByRole('region', { name: 'Angebotskopf', exact: true });
  const title = summary.getByRole('heading', { name: 'Angebotskopf', level: 2, exact: true });
  const fact = (name: string) => summary.getByRole('group', { name, exact: true });
  await expect(title).toBeVisible();
  await showAppFonts(page);
  await expect(fact('Geschrieben für')).toContainText('Sanierung Hinterhaus');
  const tiers = fact('Skonto für Anzahlung');
  const first = tiers.getByText('2 % Skonto bei 20 % Anzahlung', { exact: true });
  const second = tiers.getByText('3 % Skonto bei 50 % Anzahlung', { exact: true });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  const labels = [
    'Kunde',
    'Einsatzort',
    'Ansprechpartner',
    'Rechnungsempfänger',
    'Gültig bis',
    'Verantwortlich',
    'Geschrieben für',
    'Skonto für Anzahlung',
    'Einleitung',
    'Schluss',
  ];
  for (const width of [1280, 1920, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const boxes = await summary.getByRole('group').evaluateAll((groups) =>
      groups.map((group) => {
        const { x, y, width, bottom } = group.getBoundingClientRect();
        return {
          label: group.getAttribute('aria-label'),
          x,
          y,
          width,
          bottom,
          overflow: group.scrollWidth - group.clientWidth,
        };
      }),
    );
    expect(boxes.map((box) => box.label)).toEqual(labels);
    const frame = await summary.evaluate((e) => {
      const { x, width } = e.getBoundingClientRect();
      return { x, width };
    });
    expect(boxes[0]?.y).toBe((await title.evaluate((e) => e.getBoundingClientRect().bottom)) + 14);
    let bottom = 0;
    for (const [index, box] of boxes.entries()) {
      const paired = width >= 768 && index < 6;
      const right = paired && index % 2 === 1;
      const column = paired ? (frame.width - 24) / 2 : frame.width;
      expect(box.width).toBe(column);
      expect(box.x).toBe(right ? frame.x + column + 24 : frame.x);
      expect(box.overflow, `${box.label} at ${width}px`).toBe(0);
      if (right) expect(box.y).toBe(boxes[index - 1]?.y);
      else if (index > 0) expect(box.y - bottom).toBe(width >= 768 ? 18 : 16);
      bottom = Math.max(bottom, box.bottom);
    }
    expect(await second.evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
      await first.evaluate((e) => e.getBoundingClientRect().bottom),
    );
  }
  expect(await fact('Einleitung').innerText()).toContain('Guten Tag,\n\nvielen Dank für die Anfrage.');
  expect(await fact('Schluss').innerText()).toContain('Viele Grüße\nKai Meier');
  await page.evaluate(() => window.listNavigationContract.commit('/angebote/offer-steigleitung?missing=1'));
  await expect(fact('Geschrieben für')).toHaveCount(0);
  for (const name of [
    'Einsatzort',
    'Ansprechpartner',
    'Verantwortlich',
    'Skonto für Anzahlung',
    'Einleitung',
    'Schluss',
  ]) {
    await expect(fact(name)).toContainText('—');
  }
  await expect(fact('Rechnungsempfänger')).toContainText('WEG Lindenstraße 5');
});
