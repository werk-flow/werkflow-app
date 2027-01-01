import { expect, test, type Locator, type Page } from '@playwright/test';
import { Constants } from '@werkflow/database-types';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { ORGANIZATION_MEMORY_LINK } from '@/components/settings/settings-card-texts';
import { ROLE_LABELS, type OrgRole } from '@/lib/roles';
import { navItemsFor } from '@/components/sidebar/sidebar-nav-items';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { frameBreaches, type LoadingFrame } from '@/lib/testing/skeleton-geometry/geometry';
import { readSkeletonGeometry, startSkeletonGeometry } from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, loadContractBundle, openContractFixture } from './open-fixture';

test('sidebar warms only an intended destination and never reenables automatic prefetch', async ({
  page,
}) => {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.evaluate(() => {
    window.uiContractFixture = 'sidebar';
  });
  await loadContractBundle(page);
  const customers = page.getByRole('link', { name: 'Kunden', exact: true });
  const jobs = page.getByRole('link', { name: 'Aufträge', exact: true });
  await expect(customers).toHaveAttribute('data-automatic-prefetch', 'false');
  expect(await page.evaluate(() => window.sidebarPrefetches)).toEqual([]);
  await customers.hover();
  expect(await page.evaluate(() => window.sidebarPrefetches)).toEqual(['/kunden']);
  await jobs.focus();
  expect(await page.evaluate(() => window.sidebarPrefetches)).toEqual(['/kunden', '/auftraege']);
  await page.getByRole('button', { name: 'Ansicht aktualisieren' }).click();
  await expect(page.getByLabel('Aktualisierungen')).toHaveText('1');
  expect(await page.evaluate(() => window.sidebarPrefetches)).toEqual(['/kunden', '/auftraege']);
  await expect(customers).toHaveAttribute('data-automatic-prefetch', 'false');
  await expect(jobs).toHaveAttribute('data-automatic-prefetch', 'false');
  await expect(customers).toHaveAttribute('href', '/kunden');
  await expect(jobs).toHaveAttribute('href', '/auftraege');
});

// The sidebar shows every link and the profile card without scrolling at 1280 × 800, for every
// role (werk-flow/werkflow-planning#912). The contract renders the real app shell with the compiled stylesheet and the entries of a released organization, the longest
// sidebar a member of a released organization gets.

/**
 * How far, in px, the sidebar hides any of its parts: a part reaching below the window, or a
 * scrolling part whose content is taller than its box. 0 when everything shows at once.
 */
function sidebarOverflow(aside: Element): number {
  let overflow = 0;
  for (const part of [aside, ...Array.from(aside.querySelectorAll('*'))]) {
    overflow = Math.max(overflow, part.getBoundingClientRect().bottom - window.innerHeight);
    const { overflowY } = getComputedStyle(part);
    if (overflowY === 'auto' || overflowY === 'scroll')
      overflow = Math.max(overflow, part.scrollHeight - part.clientHeight);
  }
  return Math.ceil(overflow);
}

test('the fit measure catches a sidebar that scrolls its links and one that runs off the window', async ({
  page,
}) => {
  assertWorkspaceTestLock();
  await page.setViewportSize({ width: 1280, height: 800 });
  const links = (count: number): string =>
    Array.from(
      { length: count },
      (_, index) => `<a href="/${index}" style="display:block;height:32px">Link</a>`,
    ).join('');
  const sidebar = (nav: string): string =>
    `<body style="margin:0"><aside style="display:flex;flex-direction:column;height:100dvh;overflow:hidden">${nav}<div style="height:80px">Profil</div></aside></body>`;
  await page.setContent(sidebar(`<nav style="flex:1;min-height:0;overflow-y:auto">${links(30)}</nav>`));
  expect(await page.getByRole('complementary').evaluate(sidebarOverflow)).toBeGreaterThan(0);
  await page.setContent(sidebar(`<nav style="flex:1">${links(30)}</nav>`));
  expect(await page.getByRole('complementary').evaluate(sidebarOverflow)).toBeGreaterThan(0);
  await page.setContent(sidebar(`<nav style="flex:1">${links(3)}</nav>`));
  expect(await page.getByRole('complementary').evaluate(sidebarOverflow)).toBe(0);
});

test('the sidebar labels a profile without a name as Benutzerkonto', async ({ page }) => {
  await page.addInitScript(() => {
    window.sidebarFitRole = 'employee';
    window.sidebarWithoutName = true;
  });
  await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
  const card = page.getByRole('button', { name: 'Kontomenü öffnen' });
  await expect(card).toContainText('Benutzerkonto');
});

test.describe('employee sidebar with touch', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('the report button clears the organization switcher at 844 px', async ({ page }) => {
    await page.addInitScript(() => {
      window.sidebarFitRole = 'employee';
    });
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const sidebar = page.getByRole('complementary', { name: 'Seitenleiste' });
    const switcher = sidebar.getByRole('combobox', { name: 'Organisation wählen' });
    await expect(switcher).toBeVisible();
    const report = await sidebar.getByRole('button', { name: 'Problem melden' }).boundingBox();
    const organization = await switcher.boundingBox();
    if (!report || !organization) throw new Error('Missing sidebar controls');
    expect(report.y + report.height).toBeLessThanOrEqual(organization.y);
  });
});

/** Every link of the role, WerkFlow KI and, for the office, „Automationen“. */
const linkCount = (role: OrgRole) => navItemsFor(role).length + (canDoOfficeWork(role) ? 2 : 1);

for (const role of Constants.public.Enums.org_role) {
  test(`the ${role} sidebar fits at 1280 × 800`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-14T09:00:00Z'));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((member) => {
      window.sidebarFitRole = member;
    }, role);
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const sidebar = page.getByRole('complementary', { name: 'Seitenleiste' });
    await expect(sidebar.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link')).toHaveCount(
      linkCount(role),
    );
    // The organization switcher has settled: its trigger took the place of its skeleton.
    const switcher = sidebar.getByRole('combobox', { name: 'Organisation wählen' });
    await expect(switcher).toBeVisible();
    await expect(switcher.getByText('MH', { exact: true })).toHaveCSS('font-weight', '700');
    const card = sidebar.getByRole('button', { name: 'Kontomenü öffnen' });
    await expect(card).toHaveCSS('padding', '6px 8px');
    const name = card.getByText('Mara Muster');
    await expect(name).toHaveCSS('font-size', '13px');
    await expect(name).toHaveCSS('font-weight', '600');
    await expect(name).toHaveCSS('line-height', '15.6px');
    await expect(name).toBeVisible();
    const line = card.getByText(ROLE_LABELS[role], { exact: true });
    await expect(line).toBeVisible();
    await expect(line).toHaveCSS('line-height', '18px');
    expect(await card.evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBe(49);
    expect(
      await line.evaluate(
        (el) => el.getBoundingClientRect().right <= (el.parentElement?.getBoundingClientRect().right ?? 0),
      ),
    ).toBe(true);
    await expect(card).not.toContainText('@');
    const overflow = await sidebar.evaluate(sidebarOverflow);
    expect(overflow, `the ${role} sidebar reaches ${overflow} px below 800 px`).toBeLessThanOrEqual(0);
  });
}

// Creating and joining belong to the organization: the switcher's list ends with the one the role
// may do, and no other link in the sidebar repeats it (werk-flow/werkflow-planning#857).
for (const [role, action, dialog] of [
  ['admin', 'Organisation erstellen', 'Neue Organisation erstellen'],
  ['buero', 'Organisation beitreten', 'Organisation beitreten'],
  ['employee', 'Organisation beitreten', 'Organisation beitreten'],
] as const) {
  test(`the ${role} switches, and reaches „${action}“, inside the organization switcher by keyboard`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((member) => {
      window.sidebarFitRole = member;
    }, role);
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const switcher = page.getByRole('combobox', { name: 'Organisation wählen' });
    await expect(switcher).toContainText(`Musterbetrieb Haustechnik GmbH${ROLE_LABELS[role]}`);
    const actions = page.getByRole('button', { name: /^Organisation (erstellen|beitreten)$/ });
    await expect(actions).toHaveCount(0);

    await switcher.focus();
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('listbox', { name: 'Organisation wählen' }).getByRole('option', { selected: true }),
    ).toContainText('Musterbetrieb Haustechnik GmbH');
    await page.keyboard.press('Escape');
    await expect(switcher).toBeFocused();
    await expect(switcher).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('Enter');
    await expect(actions).toHaveText([action]);
    // Opening hands the focus to the search, and Tab goes on from there.
    await expect(page.getByRole('textbox', { name: 'Name suchen …' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(actions).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
  });
}

// The phone keeps every link two taps away: three beside the clock and all of them in „Mehr“.
const PHONE_TABS = {
  admin: ['Aufgaben', 'Aufträge', 'Kalender'],
  buero: ['Aufgaben', 'Aufträge', 'Kalender'],
  employee: ['Heute', 'Kalender', 'Aufgaben'],
} as const;

for (const role of Constants.public.Enums.org_role) {
  test(`the ${role} reaches three links from the phone's tab bar and every link from „Mehr“`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((member) => {
      window.sidebarFitRole = member;
    }, role);
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const bar = page.getByRole('navigation', { name: 'Schnellzugriff' });
    expect(new Set(await bar.getByRole('link').allInnerTexts())).toEqual(new Set(PHONE_TABS[role]));
    if (role === 'employee') {
      const current = bar.getByRole('link', { name: 'Heute', exact: true });
      await expect(current).toHaveAttribute('aria-current', 'page');
      await expect(current).toHaveCSS('font-weight', '600');
    }
    const more = bar.getByRole('button', { name: 'Mehr', exact: true });
    // Four equal targets around the middle, which the clock's button takes.
    for (const target of [...(await bar.getByRole('link').all()), more]) {
      const box = await target.boundingBox();
      expect(box?.width).toBe(75);
      expect(box?.height).toBe(72);
    }

    await more.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('navigation', { name: 'Hauptnavigation' });
    await expect(menu.getByRole('link')).toHaveCount(linkCount(role));
    await expect(page.getByRole('button', { name: 'Menü schließen' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
  });
}

/** The personal account page, available to every role. */
const ACCOUNT = 'Konto & Sicherheit';
const ACCOUNT_PATH = '/einstellungen/konto-sicherheit';

async function openSettings(
  page: Page,
  role: OrgRole,
  width: number,
  path: string,
  view: 'section' | 'loading' = 'section',
  heading = path === ACCOUNT_PATH ? ACCOUNT : 'Einstellungen',
) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript(
    ({ role, path, view }) => {
      window.sidebarFitRole = role;
      window.sidebarSettings = view;
      if (location.pathname === '/ui-contracts') history.replaceState(null, '', path);
    },
    { role, path, view },
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading,
    extraCss: appFonts(),
  });
  await page.evaluate(() => document.fonts.ready);
}

const visibleInStrip = (link: Locator) =>
  link.evaluate((node) => {
    const bounds = node.closest('nav')?.getBoundingClientRect();
    const row = node.getBoundingClientRect();
    return bounds && row.left >= bounds.left - 1 && row.right <= bounds.right + 1;
  });

async function expectLabelsToFit(links: Locator, layout: 'one line' | 'allow wrapping') {
  const failures = await links.evaluateAll(
    (items, layout) =>
      items
        .filter((link) => {
          // Measure the label itself, without the description positioned at the foot of the rail.
          const label = link.querySelector('span');
          if (!label?.firstChild) throw new Error('Missing settings label');
          const text = document.createRange();
          text.selectNodeContents(label.firstChild);
          const lines = [...text.getClientRects()];
          const row = link.getBoundingClientRect();
          return (
            !lines.length ||
            (layout === 'one line' && lines.length !== 1) ||
            label.scrollWidth > label.clientWidth ||
            label.scrollHeight > label.clientHeight ||
            lines.some(
              (line) =>
                line.left < row.left ||
                line.right > row.right ||
                line.top < row.top ||
                line.bottom > row.bottom,
            )
          );
        })
        .map((link) => link.getAttribute('aria-label')),
    layout,
  );
  expect(failures, `Every settings label fits (${layout})`).toEqual([]);
}

for (const role of Constants.public.Enums.org_role) {
  test(`the ${role} settings column keeps Mitarbeiter in reach and shows only permitted entries`, async ({
    page,
  }) => {
    await openSettings(page, role, 1280, ACCOUNT_PATH);
    const column = page.getByRole('complementary', { name: 'Einstellungsbereiche' });
    await expect(column).toHaveCSS('width', '224px');
    const links = column.getByRole('link');
    await expect(links).toHaveCount(role === 'admin' ? 15 : role === 'buero' ? 13 : 4);
    if (role === 'admin')
      await expect(column.getByRole('link', { name: 'Abonnement & Abrechnung', exact: true })).toBeVisible();
    const current = column.getByRole('link', { name: ACCOUNT });
    await expect(current).toHaveAttribute('aria-current', 'page');
    // The active background leaves room for the keyboard focus outline on both sides.
    const inset = await current.evaluate((link) => {
      const rail = link.closest('aside');
      if (!rail) throw new Error('Missing settings column');
      const left = rail.getBoundingClientRect().left;
      const row = link.getBoundingClientRect();
      return [row.left - left, left + rail.clientWidth - row.right];
    });
    expect(inset).toEqual([4, 4]);
    await expectLabelsToFit(links, 'one line');
    if (role === 'admin') {
      await page.setViewportSize({ width: 1280, height: 680 });
      // Headless Chromium hides scrollbars. Reserve the missing part of the 10 px desktop scrollbar.
      await column.evaluate((rail) => {
        const scroller = rail.firstElementChild;
        if (!(scroller instanceof HTMLElement) || scroller.scrollHeight <= scroller.clientHeight)
          throw new Error('Expected the settings list to scroll');
        const gutter = scroller.offsetWidth - scroller.clientWidth;
        if (gutter < 10) scroller.style.marginRight = `${10 - gutter}px`;
      });
      await expectLabelsToFit(links, 'allow wrapping');
    }
    const people = column.getByRole('link', { name: 'Mitarbeiter', exact: true });
    await expect(people).toHaveCSS('min-height', '36px');
    await expect(people).toHaveAccessibleDescription('Freigaben und Vertretungen');
    await expect(page.getByRole('main').getByRole('link', { name: 'Mitarbeiter' })).toHaveCount(1);
    expect(
      await people.evaluate((link) => {
        const column = link.closest('aside');
        if (!column) throw new Error('Missing settings column');
        const bounds = column.getBoundingClientRect();
        const row = link.getBoundingClientRect();
        return row.top >= bounds.top && row.bottom <= bounds.bottom;
      }),
    ).toBe(true);
    await people.click();
    await expect(page.getByRole('heading', { name: 'Mitarbeiter' })).toBeVisible();
  });

  test(`the ${role} settings strip reveals a deep link and lines its picker up with the page tools`, async ({
    page,
  }) => {
    await openSettings(page, role, 375, '/einstellungen/mitarbeiter', 'section', 'Mitarbeiter');
    const people = page
      .getByRole('navigation', { name: 'Einstellungsbereiche' })
      .getByRole('link', { name: 'Mitarbeiter' });
    await expect(people).toHaveAttribute('aria-current', 'page');
    await expect(people).toHaveCSS('height', role === 'employee' ? '44px' : '38px');
    await expect.poll(() => visibleInStrip(people)).toBe(true);
    const trigger = page.getByRole('button', { name: 'Einstellungsbereiche' });
    await expect(trigger).toHaveCSS('width', '44px');
    await expect(trigger).toHaveCSS('height', '44px');
    const report = page.getByRole('button', { name: 'Problem melden', exact: true });
    const tools = await report.evaluate((button) => {
      const { bottom, right } = button.getBoundingClientRect();
      return { bottom, right };
    });
    const picker = await trigger.evaluate((button) => {
      const { top, right } = button.getBoundingClientRect();
      const icon = button.querySelector('svg')?.getBoundingClientRect();
      if (!icon) throw new Error('Missing picker icon');
      return { top, right, middle: icon.top + icon.height / 2 };
    });
    expect(picker.right).toBe(tools.right);
    expect(picker.top).toBeGreaterThanOrEqual(tools.bottom);
    const label = await people.evaluate((link) => {
      const text = document.createRange();
      text.selectNodeContents(link);
      const { top, height } = text.getBoundingClientRect();
      return top + height / 2;
    });
    expect(Math.abs(picker.middle - label)).toBeLessThanOrEqual(1);
  });

  test(`the ${role} settings sheet returns focus or follows a link, and Back reveals the last one`, async ({
    page,
  }) => {
    await openSettings(page, role, 375, '/einstellungen/mitarbeiter', 'section', 'Mitarbeiter');
    const strip = page.getByRole('navigation', { name: 'Einstellungsbereiche' });
    const people = strip.getByRole('link', { name: 'Mitarbeiter' });
    const trigger = page.getByRole('button', { name: 'Einstellungsbereiche' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Einstellungsbereiche' });
    const close = sheet.getByRole('button', { name: 'Schließen', exact: true });
    await expect(close).toHaveCSS('width', '44px');
    await expect(close).toHaveCSS('height', '44px');
    expect(
      await close.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const icon = button.querySelector('svg')?.getBoundingClientRect();
        const title = button.closest('[role="dialog"]')?.querySelector('h2')?.getBoundingClientRect();
        if (!icon || !title) throw new Error('Missing close icon or sheet title');
        return {
          horizontal: icon.left - box.left,
          vertical: icon.top - box.top,
          ringAboveDivider: box.bottom + 4 < title.bottom,
        };
      }),
    ).toEqual({ horizontal: 14, vertical: 14, ringAboveDivider: true });
    await expect(sheet.getByRole('navigation', { name: 'Persönlich' }).getByRole('link')).toHaveCount(
      role === 'admin' ? 4 : 3,
    );
    await expect(sheet.getByRole('navigation', { name: 'Organisation' }).getByRole('link')).toHaveCount(
      role === 'admin' ? 11 : role === 'buero' ? 10 : 1,
    );
    await expect(sheet.getByRole('link', { name: 'Mitarbeiter' })).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await page
      .getByRole('main')
      .locator('[data-page-body]')
      .evaluate((body) => body.scrollTo(0, 400));
    await trigger.click();
    await sheet.getByRole('link', { name: ACCOUNT }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('heading', { name: ACCOUNT })).toBeFocused();
    await expect(page.getByRole('heading', { name: ACCOUNT })).toBeInViewport();
    await expect(strip.getByRole('link', { name: ACCOUNT })).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(people).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => visibleInStrip(people)).toBe(true);
  });
}

test('Back in the settings moves only the link strip and keeps the page where it was read', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, '/einstellungen/kunden');
  const strip = page.getByRole('navigation', { name: 'Einstellungsbereiche' });
  const customers = strip.getByRole('link', { name: 'Kunden' });
  const wholesaler = strip.getByRole('link', { name: 'Großhändler' });
  await wholesaler.click();
  await expect(wholesaler).toHaveAttribute('aria-current', 'page');
  const scrolled = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((node) => node.getAttribute('data-scroll-region') !== 'area-nav')
        .filter((node) => node.scrollTop !== 0 || node.scrollLeft !== 0)
        .map((node) => [node.hasAttribute('data-page-body'), node.scrollTop, node.scrollLeft]),
    );
  await page
    .getByRole('main')
    .locator('[data-page-body]')
    .evaluate((body) => {
      // The section headings differ in height, for which the browser would correct the position itself.
      body.style.overflowAnchor = 'none';
      body.scrollTo(0, 400);
    });
  expect(await scrolled()).toEqual([[true, 400, 0]]);
  await page.goBack();
  await expect(customers).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => visibleInStrip(customers)).toBe(true);
  expect(await scrolled()).toEqual([[true, 400, 0]]);
});

const JOBS = 'Aufträge & Projekte';

for (const [name, loadedControl] of [
  [JOBS, 'Ansicht speichern'],
  ['Organisation', 'Organisation speichern'],
  ['Mitarbeiter', 'Erneut versuchen'],
  ['Profil', 'Profil speichern'],
  ['Rechnungen', 'Nummernkreis hinzufügen'],
  ['Zeiterfassung', 'Zeiterfassung speichern'],
  ['Dokumente & Briefpapier', 'Angaben speichern'],
  ['Datenexport', 'Export starten'],
] as const)
  for (const width of [375, 1280, 1920]) {
    test(`„${name}“ draws its own title and keeps the navigation in place at ${width} px`, async ({
      page,
    }) => {
      await openSettings(page, 'admin', width, ACCOUNT_PATH);
      const navigation =
        width < 1024
          ? page.getByRole('navigation', { name: 'Einstellungsbereiche' })
          : page.getByRole('complementary', { name: 'Einstellungsbereiche' });
      const link = (label: string) => navigation.getByRole('link', { name: label, exact: true });
      const loaded = page.getByRole('button', { name: loadedControl });
      const title = page.getByRole('main').getByRole('heading', { level: 1 });
      const place = await navigation.boundingBox();
      // Every commit of the navigation, not only the frames the spec happens to look at.
      await page.evaluate(() => {
        window.settingsTitleCounts = [];
        new MutationObserver(() =>
          window.settingsTitleCounts?.push(
            [...document.querySelectorAll('main h1')].filter((title) => title.checkVisibility()).length,
          ),
        ).observe(document.body, { childList: true, subtree: true });
      });

      await link(name).click();
      await expect(title).toHaveText(name);
      await expect(loaded).toHaveCount(0);
      if (name === 'Mitarbeiter' || name === 'Datenexport') {
        // The HTML parser would close the paragraph before a block placeholder on the server-rendered page.
        await expect(page.getByRole('main').locator('p div[data-slot="skeleton"]')).toHaveCount(0);
      }
      expect(await navigation.boundingBox()).toEqual(place);
      if (width < 1024) await expect.poll(() => visibleInStrip(link(name))).toBe(true);

      await page.evaluate(() => window.sidebarSettingsLoaded?.());
      await expect(loaded).toBeVisible();
      await expect(title).toHaveText(name);
      await expect(link(name)).toHaveAttribute('aria-current', 'page');
      expect(await navigation.boundingBox()).toEqual(place);
      if (width < 1024) await expect.poll(() => visibleInStrip(link(name))).toBe(true);

      await link(ACCOUNT).click();
      await expect(title).toHaveText(ACCOUNT);
      await expect(link(ACCOUNT)).toHaveAttribute('aria-current', 'page');
      expect(await navigation.boundingBox()).toEqual(place);
      if (width < 1024) await expect.poll(() => visibleInStrip(link(ACCOUNT))).toBe(true);
      expect(new Set(await page.evaluate(() => window.settingsTitleCounts))).toEqual(new Set([1]));
    });
  }

test('the settings sheet focuses the destination title across pages with and without their own frame', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH);
  const trigger = page.getByRole('button', { name: 'Einstellungsbereiche' });
  const sheet = page.getByRole('dialog', { name: 'Einstellungsbereiche' });
  await trigger.click();
  await sheet.getByRole('link', { name: JOBS }).click();
  await expect(sheet).toHaveCount(0);
  const jobs = page.getByRole('heading', { name: JOBS, level: 1 });
  await expect(jobs).toBeFocused();
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await expect(page.getByRole('checkbox', { name: 'Auftragsnummer' })).toBeVisible();
  await expect(jobs).toBeFocused();
  await trigger.click();
  await sheet.getByRole('link', { name: ACCOUNT }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { name: ACCOUNT })).toBeFocused();
});

test('a settings page that arrives keeps the open sheet, its focus and the place of the link strip', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH);
  // The open sheet hides the page from the roles.
  const main = page.getByRole('main', { includeHidden: true });
  const strip = main
    .getByRole('navigation', { name: 'Einstellungsbereiche', includeHidden: true })
    .locator('[data-scroll-region]')
    .filter({ visible: true });
  const scrolled = () => strip.evaluate((links) => links.scrollLeft);
  const trigger = page.getByRole('button', { name: 'Einstellungsbereiche' });
  const sheet = page.getByRole('dialog', { name: 'Einstellungsbereiche' });
  await strip.getByRole('link', { name: JOBS }).click();
  await expect(page.getByRole('heading', { name: JOBS, level: 1 })).toBeVisible();
  await strip.evaluate((links) => links.scrollTo(700, 0));
  const place = await scrolled();
  expect(place).toBeGreaterThan(400);
  await trigger.click();
  const people = sheet.getByRole('link', { name: 'Mitarbeiter' });
  await people.focus();
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await expect(main.getByRole('checkbox', { name: 'Auftragsnummer', includeHidden: true })).toBeVisible();
  await expect(sheet).toBeVisible();
  await expect(people).toBeFocused();
  expect(await scrolled()).toBe(place);
  // The button the sheet was opened with went with the loading screen: the page's own one takes the focus.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await scrolled()).toBe(place);
  await trigger.click();
  await sheet.getByRole('link', { name: ACCOUNT }).click();
  await expect(page.getByRole('heading', { name: ACCOUNT })).toBeFocused();
});

test('unsaved settings survive a visit to another area, and each settings page keeps its own frame', async ({
  page,
}) => {
  await openSettings(page, 'admin', 1280, '/einstellungen/auftraege-projekte', 'section', JOBS);
  const title = page.getByRole('main').getByRole('heading', { level: 1 });
  const settings = page.getByRole('complementary', { name: 'Einstellungsbereiche' });
  const jobNumber = page.getByRole('checkbox', { name: 'Auftragsnummer' });
  const days = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen' });
  const visitJobs = async () => {
    await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
    await expect(title).toHaveText('Aufträge');
    await expect(settings).toHaveCount(0);
    // Someone who stays there for a moment: the hidden settings have rendered with the new path.
    await expect(
      page.getByRole('status', { includeHidden: true }).filter({ hasText: /^\/auftraege$/ }),
    ).toHaveCount(1);
  };
  await jobNumber.uncheck();
  await days.fill('30');
  await visitJobs();
  await page.goBack();
  await expect(title).toHaveText(JOBS);
  await expect(jobNumber).not.toBeChecked();
  await expect(days).toHaveValue('30');

  await settings.getByRole('link', { name: ACCOUNT }).click();
  await expect(title).toHaveText(ACCOUNT);
  await visitJobs();
  await page.goBack();
  await expect(title).toHaveText(ACCOUNT);
  await settings.getByRole('link', { name: JOBS }).click();
  await expect(title).toHaveText(JOBS);
});

test('unsaved entries and the scroll position survive a change between a page with its own frame and a shared one', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, '/einstellungen/auftraege-projekte', 'section', JOBS);
  const main = page.getByRole('main');
  const area = (name: string) =>
    main.getByRole('navigation', { name: 'Einstellungsbereiche' }).getByRole('link', { name, exact: true });
  const title = main.getByRole('heading', { level: 1 });
  const jobNumber = main.getByRole('checkbox', { name: 'Auftragsnummer' });
  const days = main.getByRole('textbox', { name: 'Fällige Wartungen anzeigen' });
  const firstName = main.getByRole('textbox', { name: 'Vorname' });
  const body = main.locator('[data-page-body]').filter({ visible: true });
  const scrolled = () => body.evaluate((region) => region.scrollTop);
  await page.setViewportSize({ width: 375, height: 500 });
  await jobNumber.uncheck();
  await days.fill('30');
  await body.evaluate((region) => region.scrollTo(0, 90));

  await area('Großhändler').click();
  await expect(title).toHaveText('Einstellungen');
  // The tapped link is a new element in the other frame and keeps the keyboard's place.
  await expect(area('Großhändler')).toBeFocused();
  await firstName.fill('Mara');
  await area(JOBS).click();
  await expect(title).toHaveText(JOBS);
  await expect(area(JOBS)).toBeFocused();
  await expect(jobNumber).not.toBeChecked();
  await expect(days).toHaveValue('30');
  expect(await scrolled()).toBe(90);

  await page.goBack();
  await expect(title).toHaveText('Einstellungen');
  await expect(firstName).toHaveValue('Mara');
});

async function scrollBody(body: Locator, top: number) {
  await body.evaluate(
    (region, to) =>
      new Promise((done) => {
        region.addEventListener('scroll', done, { once: true });
        region.scrollTo(0, to);
      }),
    top,
  );
}

test('a settings page keeps its scroll position on every return, and another page starts at its top', async ({
  page,
}) => {
  await openSettings(page, 'admin', 1280, '/einstellungen/auftraege-projekte', 'section', JOBS);
  await page.setViewportSize({ width: 1280, height: 420 });
  const main = page.getByRole('main');
  const title = main.getByRole('heading', { level: 1 });
  const areas = page.getByRole('complementary', { name: 'Einstellungsbereiche' });
  const body = main.locator('[data-page-body]').filter({ visible: true });
  const visit = async (area: string, heading: string, top: number) => {
    await areas.getByRole('link', { name: area }).click();
    await expect(title).toHaveText(heading);
    await expect(body, `${area} stands where the person left it`).toHaveJSProperty('scrollTop', top);
  };
  await scrollBody(body, 120);
  await visit('Großhändler', 'Einstellungen', 0);
  await scrollBody(body, 200);
  // The router sorts the hidden pages anew from the second return on.
  for (let round = 0; round < 3; round += 1) {
    await visit(JOBS, JOBS, 120);
    await visit('Großhändler', 'Einstellungen', 200);
  }
  await visit(JOBS, JOBS, 120);
  await visit('Kunden', 'Einstellungen', 0);
  // Kunden and Großhändler take turns using the same body.
  await visit(JOBS, JOBS, 120);
  await visit('Großhändler', 'Einstellungen', 200);
});

for (const hidden of [false, true]) {
  test(`a settings page that finishes loading ${hidden ? 'in the background' : 'in view'} stays where the person scrolled its loading screen`, async ({
    page,
  }) => {
    await openSettings(page, 'admin', 1280, ACCOUNT_PATH);
    await page.setViewportSize({ width: 1280, height: 420 });
    const main = page.getByRole('main');
    const body = main.locator('[data-page-body]').filter({ visible: true });
    await page
      .getByRole('complementary', { name: 'Einstellungsbereiche' })
      .getByRole('link', { name: JOBS })
      .click();
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(JOBS);
    await scrollBody(body, 90);
    if (hidden) {
      await page.goBack();
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(ACCOUNT);
      await expect(body).toHaveJSProperty('scrollTop', 0);
      // The retained page has replaced its loading screen behind Konto.
      await expect(
        main.getByRole('checkbox', { name: 'Auftragsnummer', includeHidden: true }),
      ).toBeAttached();
      await page.goForward();
    } else {
      await page.evaluate(() => window.sidebarSettingsLoaded?.());
    }
    await expect(main.getByRole('checkbox', { name: 'Auftragsnummer' })).toBeVisible();
    await expect(body).toHaveJSProperty('scrollTop', 90);
  });
}

test('the settings navigation keeps the focus on the same control when the page or its frame arrives', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH);
  const main = page.getByRole('main');
  const title = main.getByRole('heading', { level: 1 });
  const strip = main.getByRole('navigation', { name: 'Einstellungsbereiche' });
  const other = strip.getByRole('link', { name: 'Organisation', exact: true });
  const picker = main.getByRole('button', { name: 'Einstellungsbereiche' });
  const jobNumber = main.getByRole('checkbox', { name: 'Auftragsnummer' });
  await strip.getByRole('link', { name: JOBS }).click();
  await expect(title).toHaveText(JOBS);
  await picker.focus();
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await expect(jobNumber).toBeVisible();
  await expect(picker).toBeFocused();

  await page.goBack();
  await expect(title).toHaveText(ACCOUNT);
  await expect(picker).toBeFocused();
  await other.focus();
  await page.goForward();
  await expect(title).toHaveText(JOBS);
  await expect(other).toBeFocused();
  await expect.poll(() => visibleInStrip(other)).toBe(true);
});

test('the focus never goes to a settings page that is out of view', async ({ page }) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH);
  const trigger = page.getByRole('button', { name: 'Einstellungsbereiche' });
  const sheet = page.getByRole('dialog', { name: 'Einstellungsbereiche' });
  const choose = async (name: string) => {
    await trigger.click();
    await sheet.getByRole('link', { name }).click();
    await expect(sheet).toHaveCount(0);
  };
  await choose(JOBS);
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await expect(page.getByRole('heading', { name: JOBS, level: 1 })).toBeFocused();
  await choose(ACCOUNT);
  await expect(page.getByRole('heading', { name: ACCOUNT })).toBeFocused();
  await choose(JOBS);
  await expect(page.getByRole('heading', { name: JOBS, level: 1 })).toBeFocused();

  // The phone's Back button changes the page under the open sheet.
  await trigger.click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: ACCOUNT, includeHidden: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: JOBS, level: 1, includeHidden: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('a settings page with its own frame never shows the shared one on a direct visit', async ({ page }) => {
  await page.addInitScript(() => {
    const titles = new Set<string | null>();
    window.settingsTitles = titles;
    // Removed parts count too: two commits can follow each other before the observer runs.
    new MutationObserver((changes) => {
      for (const node of changes.flatMap(({ addedNodes, removedNodes }) => [...addedNodes, ...removedNodes]))
        if (node instanceof Element)
          for (const title of node.querySelectorAll('h1')) titles.add(title.textContent);
    }).observe(document, { childList: true, subtree: true });
  });
  await openSettings(page, 'admin', 375, '/einstellungen/auftraege-projekte', 'section', JOBS);
  await expect(page.getByRole('checkbox', { name: 'Auftragsnummer' })).toBeVisible();
  expect(await page.evaluate(() => [...(window.settingsTitles ?? [])])).toEqual([JOBS]);
});

for (const role of ['admin', 'employee'] as const) {
  test(`a failed membership read keeps the title and the navigation of ${role} on the phone`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.sidebarSettingsFailed = true;
    });
    await openSettings(page, role, 375, '/einstellungen/auftraege-projekte', 'section', JOBS);
    const main = page.getByRole('main');
    await expect(main.getByText('Einstellungen konnten nicht geladen werden')).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(JOBS);
    const strip = main.getByRole('navigation', { name: 'Einstellungsbereiche' });
    await expect(strip.getByRole('link')).toHaveCount(role === 'admin' ? 15 : 4);
    await main.getByRole('button', { name: 'Einstellungsbereiche' }).click();
    await expect(page.getByRole('dialog', { name: 'Einstellungsbereiche' }).getByRole('link')).toHaveCount(
      role === 'admin' ? 15 : 4,
    );
  });
}

test('a link picked in the settings sheet moves the focus once and never on a later visit', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH);
  const strip = page.getByRole('navigation', { name: 'Einstellungsbereiche' });
  const sheet = page.getByRole('dialog', { name: 'Einstellungsbereiche' });
  const jobs = page.getByRole('heading', { name: JOBS, level: 1 });
  await page.getByRole('button', { name: 'Einstellungsbereiche' }).click();
  await sheet.getByRole('link', { name: JOBS }).click();
  await expect(jobs).toBeFocused();
  await page.goBack();
  await expect(strip.getByRole('link', { name: ACCOUNT })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: ACCOUNT })).not.toBeFocused();
  await strip.getByRole('link', { name: JOBS }).click();
  await expect(jobs).toBeVisible();
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await expect(page.getByRole('checkbox', { name: 'Auftragsnummer' })).toBeVisible();
  await expect(jobs).not.toBeFocused();
});

test('a settings page that finishes loading leaves the focus where the person moved it', async ({ page }) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH);
  await page.getByRole('button', { name: 'Einstellungsbereiche' }).click();
  await page.getByRole('dialog', { name: 'Einstellungsbereiche' }).getByRole('link', { name: JOBS }).click();
  await expect(page.getByRole('heading', { name: JOBS, level: 1 })).toBeFocused();
  const report = page.getByRole('button', { name: 'Problem melden', exact: true });
  await report.focus();
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await expect(page.getByRole('checkbox', { name: 'Auftragsnummer' })).toBeVisible();
  await expect(report).toBeFocused();
});

test('a refused organization save answers at its field or above its button and keeps the draft', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, '/einstellungen/organisation', 'section', 'Allgemeine Angaben');
  const name = page.getByRole('textbox', { name: 'Name der Organisation' });
  const save = page.getByRole('button', { name: 'Organisation speichern' });
  await name.fill('Zweiter Betrieb');
  await save.click();
  await expectHeldWrite(page, 'organization-settings');
  await expect(page.getByRole('button', { name: 'Speichert…' })).toBeDisabled();
  await answerHeldWrite(page, 'name_taken');
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/Du hast bereits eine Organisation mit diesem Namen\./);
  await name.fill('Dritter Betrieb');
  await save.click();
  await expectHeldWrite(page, 'organization-settings', 'organization-settings');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('form', { name: 'Allgemeine Angaben' }).getByRole('alert')).toHaveText(
    'Die Organisation konnte nicht gespeichert werden.',
  );
  // A save that never leaves the page clears the last error too.
  await name.fill('');
  await save.click();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(
    page
      .getByRole('form', { name: 'Allgemeine Angaben' })
      .getByRole('alert')
      .filter({ hasText: 'Die Organisation konnte nicht gespeichert werden.' }),
  ).toHaveCount(0);
  await name.fill('Dritter Betrieb');
  await page.evaluate(() => window.failOrganizationRead?.(true));
  await expect(page.getByRole('status').getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await page.evaluate(() => window.failOrganizationRead?.(false));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
  await expect(name).toHaveValue('Dritter Betrieb');
});

test('after a rename, deletion waits for a fresh organization name while WerkFlow KI stays available', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, '/einstellungen/organisation', 'section', 'Allgemeine Angaben');
  const remove = page.getByRole('button', { name: 'Organisation löschen', exact: true });
  await page.getByRole('textbox', { name: 'Name der Organisation' }).fill('Zweiter Betrieb');
  await page.getByRole('button', { name: 'Organisation speichern' }).click();
  await expectHeldWrite(page, 'organization-settings');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('button', { name: 'Organisation speichern' })).toBeEnabled();
  await page.evaluate(() => window.failOrganizationRead?.(true));
  await expect(remove).toHaveCount(0);
  const danger = page
    .getByRole('alert')
    .filter({ hasText: 'Der Organisationsname konnte nicht geladen werden' });
  await expect(danger.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  await expect(page.getByRole('checkbox', { name: /WerkFlow KI/ })).toBeEnabled();
  await page.evaluate(() => window.failOrganizationRead?.(false));
  await expect(remove).toBeEnabled();
});

const SUBSCRIPTION_ENDED =
  'Das WerkFlow-Abo der Organisation ist bereits beendet. Wenn du die Organisation weiter nutzen möchtest, schließ das Abo neu ab.';

/** Opens the deletion of the fixture's organization, types its name and confirms; the write stays held. */
async function confirmOrganizationDeletion(page: Page): Promise<Locator> {
  await openSettings(page, 'admin', 375, '/einstellungen/organisation', 'section', 'Allgemeine Angaben');
  await page.getByRole('button', { name: 'Organisation löschen', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Organisation löschen' });
  await dialog.getByRole('textbox').fill('Musterbetrieb Haustechnik GmbH');
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expectHeldWrite(page, 'organization-deletion');
  return dialog;
}

test('a deletion that failed after the subscription ended says so and leads to a new subscription', async ({
  page,
}) => {
  const dialog = await confirmOrganizationDeletion(page);
  const failure = dialog.getByRole('alert');
  // A failure before Stripe claims nothing about the subscription.
  await answerHeldWrite(page, 'delete_org_failed');
  await expect(failure).toHaveText(
    'Die Organisation konnte nicht gelöscht werden. Es wurde nichts gelöscht. Versuche es erneut.',
  );

  await page.evaluate(() => {
    window.organizationSubscriptionEnded = true;
  });
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expectHeldWrite(page, 'organization-deletion', 'organization-deletion');
  await answerHeldWrite(page, 'delete_org_failed');
  await expect(failure).toContainText(
    'Die Organisation konnte nicht gelöscht werden. Es wurde nichts gelöscht. Versuche es erneut.',
  );
  await expect(failure).toContainText(SUBSCRIPTION_ENDED);
  await expect(failure.getByRole('link', { name: 'Abonnement & Abrechnung' })).toHaveAttribute(
    'href',
    '/einstellungen/abonnement-abrechnung',
  );

  // The next attempt fails before it reaches Stripe: the subscription is still ended.
  await page.evaluate(() => {
    window.organizationSubscriptionEnded = false;
  });
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expectHeldWrite(page, 'organization-deletion', 'organization-deletion', 'organization-deletion');
  // No link leaves the page while the deletion runs.
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await answerHeldWrite(page, 'load_failed');
  await expect(failure).toContainText(SUBSCRIPTION_ENDED);

  // The page left behind stays mounted. Back shows it without the dialog, and a new visit claims nothing old.
  await failure.getByRole('link', { name: 'Abonnement & Abrechnung' }).click();
  await expect(page).toHaveURL(/\/einstellungen\/abonnement-abrechnung$/);
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await page.getByRole('button', { name: 'Organisation löschen', exact: true }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('');
  await expect(failure).toHaveCount(0);
});

for (const refusal of ['has_time_records', 'has_retained_documents'] as const) {
  test(`the ended subscription stays named when ${refusal} turns the deletion into its refusal`, async ({
    page,
  }) => {
    const dialog = await confirmOrganizationDeletion(page);
    await page.evaluate(() => {
      window.organizationSubscriptionEnded = true;
    });
    await answerHeldWrite(page, refusal);
    await expect(dialog.getByRole('alert')).toContainText(SUBSCRIPTION_ENDED);
    await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
    await page.evaluate((reason) => window.retainOrganization?.([reason]), refusal);
    await expect(dialog).toContainText('Diese Organisation kann nicht gelöscht werden');
    await expect(dialog.getByRole('button', { name: 'Endgültig löschen' })).toHaveCount(0);
    await expect(dialog.getByRole('alert')).toContainText(SUBSCRIPTION_ENDED);
    await expect(dialog.getByRole('link', { name: 'Abonnement & Abrechnung' })).toHaveAttribute(
      'href',
      '/einstellungen/abonnement-abrechnung',
    );
  });
}

test('an unsaved organization name survives a visit to another settings page and to another area', async ({
  page,
}) => {
  await openSettings(page, 'admin', 1280, '/einstellungen/organisation', 'section', 'Allgemeine Angaben');
  const title = page.getByRole('main').getByRole('heading', { level: 1 });
  const name = page.getByRole('textbox', { name: 'Name der Organisation' });
  await name.fill('Zweiter Betrieb');
  await page
    .getByRole('complementary', { name: 'Einstellungsbereiche' })
    .getByRole('link', { name: ACCOUNT })
    .click();
  await expect(title).toHaveText(ACCOUNT);
  await page.goBack();
  await expect(title).toHaveText('Organisation');
  await expect(name).toHaveValue('Zweiter Betrieb');
  await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
  await expect(title).toHaveText('Aufträge');
  await page.goBack();
  await expect(name).toHaveValue('Zweiter Betrieb');
});

test('an unsaved name in the profile survives a visit to another settings page and to another area', async ({
  page,
}) => {
  await openSettings(page, 'admin', 1280, '/einstellungen/profil', 'section', 'Anzeigename');
  const title = page.getByRole('main').getByRole('heading', { level: 1 });
  const firstName = page.getByRole('textbox', { name: 'Vorname' });
  await firstName.fill('Marlene');
  await page
    .getByRole('complementary', { name: 'Einstellungsbereiche' })
    .getByRole('link', { name: ACCOUNT })
    .click();
  await expect(title).toHaveText(ACCOUNT);
  await page.goBack();
  await expect(title).toHaveText('Profil');
  await expect(firstName).toHaveValue('Marlene');
  await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
  await expect(title).toHaveText('Aufträge');
  await page.goBack();
  await expect(firstName).toHaveValue('Marlene');
});

test('the office keeps its company details draft on return from another settings page', async ({ page }) => {
  await openSettings(page, 'buero', 1280, '/einstellungen/dokumente', 'section', 'Firmenangaben');
  const city = page.getByLabel('Ort', { exact: true });
  await city.fill('Sonnenstadt');
  await page
    .getByRole('complementary', { name: 'Einstellungsbereiche' })
    .getByRole('link', { name: ACCOUNT })
    .click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(ACCOUNT);
  await page.goBack();
  await expect(city).toHaveValue('Sonnenstadt');
});

test('Büro reads the organization and is offered neither a save, the switch nor the deletion', async ({
  page,
}) => {
  await openSettings(page, 'buero', 1280, '/einstellungen/organisation', 'section', 'Allgemeine Angaben');
  const main = page.getByRole('main');
  await expect(main.getByRole('definition').filter({ hasText: 'ABC234' })).toBeVisible();
  await expect(main.getByRole('textbox')).toHaveCount(0);
  await expect(
    main.getByText('Du kannst diese Daten einsehen, aber nur der Admin kann sie ändern.'),
  ).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Gefahrenzone' })).toHaveCount(0);
  await expect(main.getByRole('link', { name: 'Was WerkFlow KI über den Betrieb weiß' })).toBeVisible();
  await expect(main.getByRole('checkbox')).toHaveCount(0);
  await expect(main.getByRole('button', { name: /speichern|löschen/ })).toHaveCount(0);
});

test('the settings redirect already has a single profile title and scroll region', async ({ page }) => {
  await openSettings(page, 'admin', 375, '/einstellungen', 'section', 'Anzeigename');
  const main = page.getByRole('main');
  await expect(main.locator('h1')).toHaveText(['Profil']);
  await expect(main.locator('[data-page-body]')).toHaveCount(1);
});

test('the settings loading screen of an organization switch shows its navigation without taking input', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, ACCOUNT_PATH, 'loading');
  const account = page
    .getByRole('navigation', { name: 'Einstellungsbereiche', includeHidden: true })
    .getByRole('link', { name: ACCOUNT, includeHidden: true });
  await expect(account).toBeVisible();
  await account.focus();
  await expect(account).not.toBeFocused();
});

test('the organization stays current on its knowledge page and Büro can edit notes and closure days', async ({
  page,
}) => {
  await openSettings(
    page,
    'buero',
    1280,
    '/einstellungen/organisation/ki-wissen',
    'section',
    ORGANIZATION_MEMORY_LINK,
  );
  const column = page.getByRole('complementary', { name: 'Einstellungsbereiche' });
  const org = column.getByRole('link', { name: 'Organisation', exact: true });
  await expect(org).toHaveAttribute('aria-current', 'page');
  const notice = page
    .getByRole('main')
    .getByText('Du kannst diesen Bereich einsehen, aber nur Admins können ihn bearbeiten.');
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
    ORGANIZATION_MEMORY_LINK,
  );
  await org.click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Organisation');
  await column.getByRole('link', { name: 'Großhändler' }).click();
  await expect(notice).toBeVisible();
  await column.getByRole('link', { name: 'Zeiterfassung' }).click();
  await expect(notice).toHaveCount(0);
});

test('a page scrolls in its body alone, though a control far down holds an unseen input', async ({
  page,
}) => {
  await openSettings(page, 'admin', 375, '/einstellungen/grosshaendler');
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: 'Datei auswählen' })).toHaveCount(1);
  const scrolled = await main.locator('[data-page-body]').evaluate((body) => {
    const regions: string[] = [];
    for (let region: Element | null = body; region; region = region.parentElement) {
      region.scrollTop = 50;
      if (region.scrollTop > 0) regions.push(region === body ? 'page body' : region.className);
    }
    return regions;
  });
  expect(scrolled).toEqual(['page body']);
});

for (const width of [375, 1280, 1920]) {
  test(`an area form has one title, one navigation and one scroll region at ${width} px`, async ({
    page,
  }) => {
    await openSettings(page, 'admin', width, '/einstellungen/profil', 'section', 'Anzeigename');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Profil');
    await expect(main.getByRole('link', { name: 'Mitarbeiter' })).toHaveCount(1);
    await expect(main.locator('[data-page-body]')).toHaveCount(1);
    await expect(main.getByRole('textbox', { name: 'Vorname' })).toBeVisible();
  });
}

// Every way out of the menu closes it, so the page the person chose is the one they see.
for (const way of ['Einstellungen', 'Meine Meldungen']) {
  test(`„${way}“ in the account menu closes the phone's menu`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => {
      window.sidebarFitRole = 'employee';
    });
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const more = page.getByRole('button', { name: 'Mehr', exact: true });
    await more.click();
    await page.getByRole('button', { name: 'Kontomenü öffnen' }).click();
    await page.getByRole('menuitem', { name: way }).click();
    await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toHaveCount(0);
    await expect(more).toBeFocused();
  });
}

// A page load paints the layout's static shell first (components/sidebar/app-shell-skeleton.tsx),
// then the member's shell. The static shell knows no role, so it holds the regions, not the links:
// each region of the rail and the tab bar stays within the skeleton geometry's 8 px.
async function shellRegions(page: Page): Promise<LoadingFrame> {
  await startSkeletonGeometry(page);
  const frame = await readSkeletonGeometry(page);
  const parts = Object.entries(frame.parts).filter(
    ([key]) => key.startsWith('shell:') && !key.includes(':link:'),
  );
  return { ...frame, parts: Object.fromEntries(parts) };
}

/** The breaches between the static shell, with `staticCss` added, and the role's shell. */
async function staticShellBreaches(
  page: Page,
  role: OrgRole,
  width: number,
  staticCss = '',
): Promise<string[]> {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript((member) => {
    window.sidebarFitRole = member;
  }, role);
  await openContractFixture(page, 'app-shell-skeleton', { stylesheet: true, extraCss: staticCss });
  const loading = await shellRegions(page);
  await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
  await expect(page.getByRole('combobox', { name: 'Organisation wählen' })).toHaveCount(width < 768 ? 0 : 1);
  const ready = await shellRegions(page);
  expect(Object.keys(ready.parts).length, 'the shell regions are measured').toBeGreaterThan(1);
  return frameBreaches(loading, ready);
}

for (const role of Constants.public.Enums.org_role) {
  for (const width of [375, 1280]) {
    test(`the static shell holds the ${role} shell's regions at ${width} px`, async ({ page }) => {
      expect(await staticShellBreaches(page, role, width)).toEqual([]);
    });
  }
}

test('a static rail placeholder 16 px taller than its control breaks the frame', async ({ page }) => {
  const taller = '[data-shell-region="rail"] > :nth-child(2) { height: calc(var(--spacing) * 11 + 16px) }';
  expect(await staticShellBreaches(page, 'admin', 1280, taller)).toContain('shell:rail:1');
});

test('a placeholder has 5 px corners, in the static shell too, and keeps a rounder shape of its own', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'app-shell-skeleton', { stylesheet: true });
  const rail = page.getByRole('complementary', { name: 'Seitenleiste' });
  const looks = await rail.locator('[data-slot="skeleton"], nav > p').evaluateAll((all) =>
    all.map((el) => {
      const style = getComputedStyle(el);
      const corners = Number.parseFloat(style.borderRadius);
      return `${style.animationName} ${style.backgroundColor} ${corners > 100 ? 'circle' : `${corners}px`}`;
    }),
  );
  // The organization, the search, ten links and the profile card's words; its avatar stays a circle.
  expect(looks.toSorted()).toEqual([
    ...Array.from({ length: 13 }, () => 'pulse rgb(32, 69, 106) 5px'),
    'pulse rgb(32, 69, 106) circle',
  ]);
});

test("the phone's search and report icons are 22 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.sidebarFitRole = 'employee';
  });
  await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
  for (const name of ['Suchen', 'Problem melden']) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toHaveCSS('width', '44px');
    await expect(button.locator('svg')).toHaveCSS('width', '22px');
    await expect(button.locator('svg')).toHaveCSS('height', '22px');
  }
});

// The field worker's jobs page has no create button, and its longer title needs the row for itself.
for (const [role, title, actions, width] of [
  ['employee', 'Meine Aufträge', 0, 320],
  ['employee', 'Meine Aufträge', 0, 375],
  ['admin', 'Aufträge', 1, 320],
  ['admin', 'Aufträge', 1, 375],
  ['buero', 'Aufträge', 1, 375],
] as const) {
  test(`the loading jobs page keeps its title on one line on ${ROLE_LABELS[role]}'s phone at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript((member: OrgRole) => {
      window.sidebarFitRole = member;
      window.sidebarJobsLoading = true;
    }, role);
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const header = page.getByRole('main').locator('[data-page-header]');
    await expect(header.getByRole('heading', { name: title, exact: true })).toHaveCSS('height', '28px');
    const placeholders = header.locator('[data-slot="skeleton"]');
    await expect(placeholders).toHaveCount(2 + actions);
    await expect(placeholders.filter({ hasText: 'Auftrag' })).toHaveCount(actions);
    await expect(header.getByRole('link', { name: 'Arbeitsvorlagen', exact: true })).toHaveCount(actions);
    const figures = page.getByRole('main').locator('[data-pattern-region="figures"]');
    await expect(figures).toContainText('unterbrochen');
    await expect(figures).toContainText('in Ausführung');
    await expect(figures.getByText('ohne Termin', { exact: true })).toHaveCount(actions);
    if (role === 'employee') await expect(figures).not.toContainText('Planen');
    await expect(figures.getByRole('link')).toHaveCount(0);
    // The status filters share the real control's box, not its corners.
    const filter = page
      .getByRole('main')
      .locator('[data-pattern-region="strip"] [data-slot="skeleton"]', { hasText: 'Unterbrochen' });
    await expect(filter).toHaveCSS('border-radius', '5px');
  });
}

// The loading screen of a switch has the shape of the role it leads to, so its controls take that role's
// touch size at once: 44 px for the field worker, compact for the office.
for (const [role, other, before, during] of [
  ['employee', 'admin', '44px', '32px'],
  ['admin', 'employee', '32px', '44px'],
] as const) {
  test(`a switch from ${ROLE_LABELS[role]} to ${ROLE_LABELS[other]} sizes controls for the new role at once`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(
      (roles: readonly [OrgRole, OrgRole]) => {
        [window.sidebarFitRole, window.sidebarOtherRole] = roles;
      },
      [role, other] as const,
    );
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const button = page.getByRole('button', { name: 'Organisation wechseln', includeHidden: true });
    await expect(button).toHaveCSS('height', before);
    await button.click();
    // The cookie write stays unanswered, so the switch stays open.
    await expect.poll(() => page.evaluate(() => window.organizationContract.writes)).toEqual(['org-b']);
    await expect(button).toHaveCSS('height', during);
  });
}

for (const width of [375, 1280]) {
  test(`the current navigation count at ${width} px has pill corners and its rail colours`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.sidebarFitRole = 'admin';
      window.sidebarTasksOpen = true;
    });
    await openContractFixture(page, 'sidebar-fit', { stylesheet: true });
    const nav = page.getByRole('navigation', { name: width === 375 ? 'Schnellzugriff' : 'Hauptnavigation' });
    const tasks = nav.getByRole('link', { name: /^Aufgaben/ });
    await expect(tasks).toHaveAttribute('aria-current', 'page');
    const count = tasks.getByText('7', { exact: true });
    await expect(count).toHaveCSS('border-radius', '6px');
    await expect(count).toHaveCSS('height', '18px');
    await expect(count).toHaveCSS('font-size', '12px');
    if (width === 375) {
      const offset = await tasks.evaluate((el) => {
        const icon = el.querySelector('svg')?.getBoundingClientRect();
        const badge = el.querySelector('span[aria-hidden="true"]')?.getBoundingClientRect();
        const label = el.querySelector('svg + span')?.getBoundingClientRect();
        if (!icon || !badge || !label) throw new Error('The task tab needs its icon, label and count.');
        return {
          top: icon.top - el.getBoundingClientRect().top,
          badge: badge.top - icon.top,
          height: label.bottom - icon.top,
          gap: label.top - icon.bottom,
        };
      });
      expect(offset).toEqual({ top: 8, badge: -4, height: 42.5, gap: 4 });
    }
    await expect(count).toHaveCSS('background-color', width === 375 ? 'rgb(32, 69, 106)' : 'rgb(16, 41, 71)');
    await expect(count).toHaveCSS('color', width === 375 ? 'rgb(245, 250, 255)' : 'rgb(106, 223, 255)');
  });
}

test('a dismissed template keeps its draft across a visit to another settings page', async ({ page }) => {
  await openSettings(page, 'admin', 1280, '/einstellungen/mitarbeiter', 'section', 'Mitarbeiter');
  const create = page.getByRole('button', { name: 'Vorlage', exact: true });
  await create.click();
  const dialog = page.getByRole('dialog', { name: 'Onboardingvorlage veröffentlichen' });
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await name.fill('Neu im Kundendienst');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const areas = page.getByRole('complementary', { name: 'Einstellungsbereiche' });
  await areas.getByRole('link', { name: 'Profil' }).click();
  await expect(page.getByRole('heading', { name: 'Profil', exact: true })).toBeVisible();
  await areas.getByRole('link', { name: 'Mitarbeiter' }).click();
  await create.click();
  await expect(name).toHaveValue('Neu im Kundendienst');
});
