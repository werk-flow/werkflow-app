import { expect, test, type Page } from '@playwright/test';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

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

for (const [extra, note, acceptances] of [
  ['current', 'Nachtragsangebot zum Nachtrag', 1],
  ['outdated', 'Nachtragsangebot zum Nachtrag', 0],
  ['failed', 'Der Nachtrag ist gerade nicht erreichbar', 0],
] as const) {
  test(`a sent Nachtragsangebot whose Nachweis reads ${extra} offers ${acceptances} Annahme`, async ({
    page,
  }) => {
    await openContractFixture(page, 'offer-list', { heading: 'Angebote' });
    await page.evaluate(
      (extra) => window.listNavigationContract.commit(`/angebote/offer-therme?detail=1&extra=${extra}`),
      extra,
    );
    const main = page.getByRole('main');
    await expect(main.getByText(note, { exact: false })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Weitere Aktionen', exact: true })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Annahme erfassen', exact: true })).toHaveCount(
      acceptances,
    );
  });
}

test('after a failed refresh a sent offer says so below its path, holds its steps and keeps the way back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'offer-list', { stylesheet: true, heading: 'Angebote' });
  await page.evaluate(() => window.listNavigationContract.commit('/angebote/offer-therme?detail=1'));
  const main = page.getByRole('main');
  const usable = main.locator('button:enabled:not([inert] *)');
  const menu = main.getByRole('button', { name: 'Weitere Aktionen', exact: true });
  await expect(menu.and(usable)).toHaveCount(1);
  // A menu already open renders outside the record, so it closes.
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Zurückziehen' })).toBeVisible();
  await page.evaluate(() => window.listNavigationContract.commit('/angebote/offer-therme?detail=1&fehler=1'));
  const notice = main.getByRole('status').filter({ hasText: 'nicht aktualisiert' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(usable).toHaveText(['Erneut versuchen']);
  const path = main.getByRole('navigation', { name: 'Pfad', exact: true });
  await expect(path.locator('a[href="/angebote"]:not([inert] *)')).toHaveCount(1);
  const [above, shown, below] = await Promise.all([
    path.boundingBox(),
    notice.boundingBox(),
    main.getByRole('heading', { level: 1, includeHidden: true }).boundingBox(),
  ]);
  expect(shown?.y ?? 0).toBeGreaterThanOrEqual((above?.y ?? Infinity) + (above?.height ?? 0));
  expect((shown?.y ?? Infinity) + (shown?.height ?? 0)).toBeLessThanOrEqual(below?.y ?? 0);
  expect(shown?.x).toBe(below?.x);
});

test('a long name in the path stays inside the phone bar', async ({ page }) => {
  await openContractFixture(page, 'offer-list', {
    stylesheet: true,
    heading: 'Angebote',
    extraCss: appFonts(),
  });
  // A customer without a number shows its name here, in the same bar.
  const name = 'Wohnungseigentümergemeinschaft Friedrich-Wilhelm-Straße und Lindenhof Hausverwaltung '.repeat(
    2,
  );
  await page.evaluate(
    (number) => window.listNavigationContract.commit(`/angebote/offer-steigleitung?number=${number}`),
    encodeURIComponent(name),
  );
  await showAppFonts(page);
  const path = page.getByRole('main').getByRole('navigation', { name: 'Pfad', exact: true });
  const label = path.getByText(name.trim(), { exact: false });
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 });
    const [bar, box] = await label.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      const parent = element.closest('nav')?.parentElement?.getBoundingClientRect();
      return [parent && { top: parent.top, bottom: parent.bottom }, { top, bottom }];
    });
    expect(box?.top, `top at ${width}px`).toBeGreaterThanOrEqual(bar?.top ?? Infinity);
    expect(box?.bottom, `bottom at ${width}px`).toBeLessThanOrEqual(bar?.bottom ?? 0);
  }
});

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

type Status = 'entwurf' | 'gesendet' | 'angenommen';
/** Each step that swaps the page, driven up to its held write, and the control that carries on from it. */
const STATUS_CHANGES: {
  name: string;
  from: Status;
  to: Status;
  hold: (page: Page) => Promise<void>;
  next: string;
}[] = [
  {
    name: 'a send',
    from: 'entwurf',
    to: 'gesendet',
    hold: async (page) => {
      await page.getByRole('button', { name: 'Vorschau', exact: true }).press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Vorschau ANG-2026-0042' });
      await expect(dialog.locator('iframe')).toHaveAttribute('src', /^blob:/);
      const sentBy = dialog.getByRole('combobox', { name: 'Gesendet per' });
      await sentBy.click();
      await page.getByRole('option', { name: 'Heruntergeladen', exact: true }).click();
      await expect(sentBy).toBeFocused();
      await dialog.getByRole('button', { name: 'Als gesendet festhalten', exact: true }).press('Enter');
      await expectHeldWrite(page, 'send-offer');
    },
    next: 'Annahme erfassen',
  },
  {
    name: 'an Annahme',
    from: 'gesendet',
    to: 'angenommen',
    hold: async (page) => {
      await page.getByRole('button', { name: 'Annahme erfassen', exact: true }).press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Annahme von Revision 1 erfassen' });
      await dialog.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
      const acceptedBy = dialog.getByRole('combobox', { name: 'Angenommen per' });
      await acceptedBy.click();
      await page.getByRole('option', { name: 'Telefon', exact: true }).click();
      await expect(acceptedBy).toBeFocused();
      await dialog.getByRole('button', { name: 'Annahme erfassen', exact: true }).press('Enter');
      await expectHeldWrite(page, 'accept-offer');
    },
    next: 'In Arbeit übernehmen',
  },
  {
    name: 'the start of a revision',
    from: 'gesendet',
    to: 'entwurf',
    hold: async (page) => {
      await page.getByRole('button', { name: 'Bearbeiten', exact: true }).press('Enter');
      await page
        .getByRole('alertdialog', { name: 'Revision 2 bearbeiten?' })
        .getByRole('button', { name: 'Revision 2 bearbeiten', exact: true })
        .press('Enter');
      await expectHeldWrite(page, 'start-offer-revision');
    },
    next: 'Bearbeiten',
  },
];

for (const { name, from, to, hold, next } of STATUS_CHANGES) {
  test(`${name} keeps its dialog while the page changes, then the focus and the way back`, async ({
    page,
  }) => {
    await page.route('http://localhost/api/angebote/vorschau**', (route) =>
      route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
    );
    await openContractFixture(page, 'offer-list', { stylesheet: true, heading: 'Angebote' });
    const show = (status: Status, version: number) =>
      page.evaluate((search) => {
        window.offerPreviewContract.sections = [
          { title: 'Wartung', positions: [{ kind: 'text', name: 'Jährliche Wartung', description: '' }] },
        ];
        window.listNavigationContract.commit(`/angebote/offer-therme?${search}`);
      }, `status=${status}&version=${version}`);
    await show(from, 1);
    await hold(page);
    // The page of the new status arrives before the answer, with other controls in another frame.
    await show(to, 2);
    await expect(
      page
        .getByRole('main', { includeHidden: true })
        .getByRole('button', { name: next, exact: true, includeHidden: true }),
    ).toHaveCount(1);
    const layer = page.getByRole('dialog').or(page.getByRole('alertdialog'));
    await expect(layer).toBeVisible();
    await answerHeldWrite(page, null);
    await expect(layer).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: next, exact: true })).toBeFocused();
    await expect(
      page.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: 'Angebote', exact: true }),
    ).toHaveAttribute('href', '/angebote');
  });
}
