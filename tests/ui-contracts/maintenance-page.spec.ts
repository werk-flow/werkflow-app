import { expect, test, type Page } from '@playwright/test';
import { frameBreaches, type LoadingFrame } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { serviceHeaderMenu } from '../golden/support/steps/service-area';
import { typeIntoDatePickerById, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { answerBillingReads, type BillingAnswers } from './maintenance-billing-support';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

const region = (page: Page, name: 'figures' | 'results' | 'primary') =>
  page.getByRole('main').locator(`[data-pattern-region="${name}"]`);
const tab = (page: Page, name: 'Fälligkeiten' | 'Pläne' | 'Verträge' | 'Abrechnung') =>
  page.getByRole('tab', { name });
const create = (page: Page) => page.getByRole('button', { name: 'Wartungsplan anlegen', exact: true });
const menu = (page: Page) => serviceHeaderMenu(page);
const dueRow = (page: Page, date: string) =>
  page.getByTestId('maintenance-due-row').filter({ hasText: date, visible: true });

async function openPage(page: Page, width = 1280, ...answers: BillingAnswers): Promise<void> {
  await page.setViewportSize({ width, height: 1000 });
  await answerBillingReads(page, ...answers);
  await openContractFixture(page, 'maintenance-page', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Service',
  });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The server answers the newest navigation: its URL commits and the page reads it. */
async function commitNavigation(page: Page): Promise<URLSearchParams> {
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests.length))
    .toBeGreaterThan(0);
  const href = await page.evaluate(() => {
    const request = window.listNavigationContract.requests.at(-1);
    if (!request) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.requests = [];
    window.listNavigationContract.commit(request);
    return request;
  });
  return new URL(href, 'http://localhost').searchParams;
}

async function refreshRoute(page: Page, state: Partial<Window['maintenancePageContract']>): Promise<void> {
  await page.evaluate(
    ({ event, state }) => {
      Object.assign(window.maintenancePageContract, state);
      window.dispatchEvent(new Event(event));
    },
    { event: ROUTE_REFRESH_EVENT, state },
  );
}

async function showLoading(page: Page, loading: 'route' | 'page' | 'switch'): Promise<void> {
  await refreshRoute(page, { loading });
  await expect(
    region(page, 'results').getByRole('status').filter({ hasText: 'Wartung wird geladen.' }),
  ).toHaveCount(1);
  await expect(region(page, 'primary')).toHaveCount(2);
}

async function showLoaded(page: Page): Promise<void> {
  await refreshRoute(page, { loading: false });
  await expect(dueRow(page, '12.11.2037')).toBeVisible();
  await expect(region(page, 'figures').getByRole('button')).toHaveCount(4);
}

test('each figure opens the rows it counts and keeps the search', async ({ page }) => {
  await openPage(page);
  const figures = region(page, 'figures').getByRole('button');
  await expect(figures).toHaveText([
    /^1\s*Überfällig/,
    /^4\s*Pläne/,
    /^2\s*Verträge/,
    /^1\s*Abrechnung offen/,
  ]);

  await page.getByRole('textbox', { name: 'Wartung durchsuchen' }).fill('Lindenhof');
  expect((await commitNavigation(page)).get('q')).toBe('Lindenhof');

  await figures.filter({ hasText: 'Verträge' }).click();
  await expect(tab(page, 'Verträge')).toHaveAttribute('aria-selected', 'true');
  await expect(region(page, 'results')).toContainText('WV-2037-1010');

  await figures.filter({ hasText: 'Überfällig' }).click();
  await expect(tab(page, 'Fälligkeiten')).toHaveAttribute('aria-selected', 'true');
  expect(Object.fromEntries(await commitNavigation(page))).toEqual({
    q: 'Lindenhof',
    faellig: 'ueberfaellig',
  });
  await expect(dueRow(page, '12.11.2037')).toBeVisible();
  await expect(dueRow(page, '03.12.2037')).toHaveCount(0);

  await figures.filter({ hasText: 'Abrechnung' }).click();
  await expect(tab(page, 'Abrechnung')).toHaveAttribute('aria-selected', 'true');
  await expect(visibleText(page.getByRole('main'), 'Hausverwaltung Lindenhof GmbH')).toBeVisible();
});

test('every tab offers one filled create and the contract behind the rarer actions', async ({ page }) => {
  await openPage(page);
  for (const name of ['Fälligkeiten', 'Pläne', 'Verträge', 'Abrechnung'] as const) {
    await tab(page, name).click();
    await expect(create(page)).toHaveCount(1);
    await menu(page).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Wartungsvertrag erfassen']);
    await page.keyboard.press('Escape');
  }
});

test('a failed workspace offers no create, keeps the billing and reads again on retry', async ({ page }) => {
  await openPage(page);
  await refreshRoute(page, { failing: true });
  await page.evaluate(() => window.listNavigationContract.commit('?q=Lindenhof'));
  const failure = visibleText(page.getByRole('main'), 'Die Wartungsübersicht konnte nicht geladen werden');
  await expect(failure).toBeVisible();
  await expect(create(page)).toHaveCount(0);
  await expect(menu(page)).toHaveCount(0);
  await expect(region(page, 'figures').getByRole('button')).toHaveText([/Abrechnung offen/]);

  await tab(page, 'Abrechnung').click();
  await expect(failure).toHaveCount(0);
  await expect(visibleText(page.getByRole('main'), 'Hausverwaltung Lindenhof GmbH')).toBeVisible();

  await tab(page, 'Fälligkeiten').click();
  await page.evaluate(() => {
    window.maintenancePageContract.failing = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(dueRow(page, '12.11.2037')).toBeVisible();
  await expect(create(page)).toBeVisible();
});

test('a failed refresh keeps the rows and their preview, closed to actions until the retry', async ({
  page,
}) => {
  await openPage(page, 1920);
  const preview = page.getByRole('complementary');
  await expect(preview).toContainText('WPL-2037-1042');
  await refreshRoute(page, { failing: true });
  const inert = page.getByRole('main').locator('[inert]');
  await expect(inert.filter({ has: dueRow(page, '12.11.2037') })).toHaveCount(1);
  await expect(preview.locator('[inert]')).toContainText('WPL-2037-1042');
  await page.evaluate(() => {
    window.maintenancePageContract.failing = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(inert).toHaveCount(0);
  await expect(dueRow(page, '12.11.2037').getByRole('button', { name: 'Auftrag anlegen' })).toBeEnabled();
});

test('a failed refresh takes every number of the lists away instead of leaving a zero', async ({ page }) => {
  await openPage(page);
  const main = page.getByRole('main');
  const figures = region(page, 'figures').getByRole('button');
  const overdue = main.getByRole('group', { name: 'Fälligkeiten filtern' }).getByRole('button', {
    name: /^Überfällig/,
  });
  const total = page.getByRole('status').filter({ hasText: /^\d+ Fälligkeiten?$/, visible: true });
  await page.evaluate(() => window.listNavigationContract.commit('?q=Niemand'));
  await expect(figures.filter({ hasText: 'Pläne' })).toHaveText(/^0/);
  await expect(overdue).toHaveText(/0$/);
  await expect(total).toHaveText('0 Fälligkeiten');

  await refreshRoute(page, { failing: true });
  await expect(main.locator('[data-stale]')).toBeVisible();
  await expect(figures).toHaveText([/Abrechnung offen/]);
  for (const name of ['Fälligkeiten', 'Pläne', 'Verträge'] as const)
    await expect(tab(page, name)).not.toHaveText(/\d/);
  await expect(overdue).not.toHaveText(/\d/);
  await expect(total).toHaveCount(0);

  await refreshRoute(page, { failing: false });
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(total).toHaveText('0 Fälligkeiten');
  await expect(tab(page, 'Pläne')).toHaveText(/0$/);
});

test('rows of the filter before allow no action while the chosen filter is read', async ({ page }) => {
  await openPage(page);
  const main = page.getByRole('main');
  const figures = region(page, 'figures').getByRole('button');
  const held = main.locator('[inert]');
  await expect(dueRow(page, '03.12.2037')).toBeVisible();
  await expect(held).toHaveCount(0);
  await figures.filter({ hasText: 'Überfällig' }).click();
  await expect(main.getByRole('button', { name: /^Überfällig/, pressed: true })).toBeVisible();
  await expect(held.filter({ has: dueRow(page, '03.12.2037') })).toHaveCount(1);
  await commitNavigation(page);
  await expect(dueRow(page, '03.12.2037')).toHaveCount(0);
  await expect(held).toHaveCount(0);

  await tab(page, 'Abrechnung').click();
  await main.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await commitNavigation(page);
  const invoice = visibleText(main, 'Rechnung RE-2037-42');
  await expect(invoice).toBeVisible();
  // Nothing answers this navigation yet, so the settled visit would stand under „Offen“ for as long.
  await figures.filter({ hasText: 'Abrechnung offen' }).click();
  await expect(main.getByRole('button', { name: /^Offen/, pressed: true })).toBeVisible();
  await expect(invoice).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Zurücknehmen', exact: true })).toHaveCount(0);
  // Every drawing from the new address to its rows, also one that stands for a single frame.
  const drawn = await main.evaluateHandle((element) => {
    const texts: string[] = [];
    new MutationObserver(() => texts.push(element.textContent)).observe(element, {
      childList: true,
      subtree: true,
    });
    return texts;
  });
  await commitNavigation(page);
  await expect(
    main.getByRole('button', { name: 'In Sykasoft abgerechnet', exact: true }).filter({ visible: true }),
  ).toBeVisible();
  const texts = await drawn.jsonValue();
  expect(texts.at(-1)).toContain('In Sykasoft abgerechnet');
  expect(texts.filter((text) => text.includes('RE-2037-42'))).toEqual([]);
});

test('a visit just settled stays away when the office looks at „Erledigt“ and back before its refresh', async ({
  page,
}) => {
  const refresh = Promise.withResolvers<void>();
  let answered = Promise.resolve();
  await openPage(page, 1280, () => answered);
  await tab(page, 'Abrechnung').click();
  const main = page.getByRole('main');
  const decide = main.getByRole('button', { name: 'Nicht abrechnen', exact: true }).filter({ visible: true });
  await decide.click();
  answered = refresh.promise;
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Im Vertrag enthalten');
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await main.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await main.getByRole('button', { name: /^Offen/ }).click();
  await expect(visibleText(main, 'Jeder abgeschlossene Wartungsbesuch ist abgerechnet.')).toBeVisible();
  await expect(decide).toHaveCount(0);
  refresh.resolve();
});

/** What the office may do between a lost answer and its repeat. All but the tab mount the lists anew. */
const LIST_CHANGES: Record<string, (page: Page) => Promise<void>> = {
  'a search': async (page) => {
    await page.getByRole('textbox', { name: 'Wartung durchsuchen' }).fill('Lindenhof');
    expect((await commitNavigation(page)).get('q')).toBe('Lindenhof');
  },
  'a filter': async (page) => {
    await region(page, 'figures')
      .getByRole('button', { name: /Überfällig/ })
      .click();
    expect((await commitNavigation(page)).get('faellig')).toBe('ueberfaellig');
  },
  'another tab': async (page) => {
    await tab(page, 'Abrechnung').click();
    await expect(page.getByTestId('maintenance-coverage-row')).toHaveCount(0);
  },
  'another page': async (page) => {
    await page.evaluate(() => window.listNavigationContract.commit('?coveragePage=2'));
    await expect(page.getByTestId('maintenance-coverage-row')).toHaveCount(0);
    await page.evaluate(() => window.listNavigationContract.commit('?'));
  },
};

for (const [change, make] of Object.entries(LIST_CHANGES))
  test(`a follow-up whose answer was lost stays the same attempt after ${change}`, async ({ page }) => {
    await openPage(page);
    const dialog = page.getByRole('dialog', { name: 'Nachfassaktion anlegen' });
    /** Saves the contract's follow-up with the values it opens with. */
    const save = async (...kinds: [string, ...string[]]) => {
      await tab(page, 'Verträge').click();
      await page
        .getByTestId('maintenance-coverage-row')
        .filter({ hasText: 'WV-2037-1010', visible: true })
        .getByRole('button', { name: 'Wiedervorlage', exact: true })
        .click();
      await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
      await expectHeldWrite(page, ...kinds);
      return page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);
    };
    const lost = await save('create-follow-up');
    expect(lost).toHaveProperty('attemptKey', expect.any(String));
    await answerHeldWrite(page, 'lost_answer');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await make(page);
    expect(await save('create-follow-up', 'create-follow-up')).toEqual(lost);
  });

/** A return after a long absence reads every live view of the open page again, and its route. */
async function returnAfterAbsence(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2037-11-20T10:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.setFixedTime(new Date('2037-11-20T10:01:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

test('a workspace read refused for lack of access takes the rows, their preview and the create with it', async ({
  page,
}) => {
  await openPage(page, 1920);
  const preview = page.getByRole('complementary');
  await expect(preview).toContainText('WPL-2037-1042');
  await refreshRoute(page, { refused: true });
  await returnAfterAbsence(page);
  await expect(
    visibleText(page.getByRole('main'), 'Die Wartungsübersicht konnte nicht geladen werden'),
  ).toBeVisible();
  await expect(page.getByTestId('maintenance-due-row')).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  await expect(create(page)).toHaveCount(0);
  await expect(region(page, 'figures').getByRole('button')).toHaveText([/Abrechnung offen/]);

  await refreshRoute(page, { refused: false });
  await expect(dueRow(page, '12.11.2037')).toBeVisible();
  await expect(preview).toContainText('WPL-2037-1042');
});

test('completed visits whose read is refused leave the page and come back on retry', async ({ page }) => {
  await openPage(page);
  await refreshRoute(page, { visits: true });
  const visit = page.getByTestId('service-report-row');
  await expect(visit.filter({ visible: true })).toContainText('Bäckerei Sonnental GmbH');

  await refreshRoute(page, { failing: true });
  await returnAfterAbsence(page);
  await expect(page.getByRole('main').locator('[inert]').filter({ has: visit })).toHaveCount(1);

  await refreshRoute(page, { failing: false, refused: true });
  await returnAfterAbsence(page);
  const failure = page
    .getByRole('main')
    .getByRole('alert')
    .filter({ hasText: 'Die abgeschlossenen Wartungsbesuche konnten nicht geladen werden' });
  await expect(failure).toBeVisible();
  await expect(visit).toHaveCount(0);

  await page.evaluate(() => {
    window.maintenancePageContract.refused = false;
  });
  await failure.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(visit.filter({ visible: true })).toContainText('Bäckerei Sonnental GmbH');
});

test('the open billing count belongs to the search it was read for and never outlives a failed or refused read', async ({
  page,
}) => {
  await openPage(page);
  let answered = Promise.resolve();
  await answerBillingReads(page, () => answered);
  const figures = region(page, 'figures');
  const counted = figures.getByRole('button').filter({ hasText: 'Abrechnung offen' });
  const expectCount = async () => {
    await expect(counted).toHaveText(/^1\s*Abrechnung offen/);
    await expect(tab(page, 'Abrechnung')).toHaveText(/1$/);
  };
  const expectNoCount = async (state: string) => {
    await expect(counted, state).toHaveCount(0);
    await expect(tab(page, 'Abrechnung'), state).not.toHaveText(/\d/);
  };
  /** Holds the next billing read, runs the step that asks for it and gives the function that lets it answer. */
  const holdRead = async (step: () => Promise<void>) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    answered = promise;
    const asked = page.waitForRequest(/background-read/);
    await step();
    await asked;
    return resolve;
  };
  await expectCount();

  const answerSearch = await holdRead(() =>
    page.evaluate(() => window.listNavigationContract.commit('?q=Lindenhof')),
  );
  await expectNoCount('while the new search is read');
  await expect(figures).toContainText('Abrechnung offen');
  answerSearch();
  await expectCount();

  for (const error of ['load_failed', 'not_authorized']) {
    await page.evaluate((failed) => window.maintenanceBillingAccess.failRead(failed), error);
    await returnAfterAbsence(page);
    await expectNoCount(`after ${error}`);
    await page.evaluate(() => window.maintenanceBillingAccess.failRead(null));
    await returnAfterAbsence(page);
    await expectCount();
  }

  await tab(page, 'Abrechnung').click();
  await expect(visibleText(page.getByRole('main'), 'Hausverwaltung Lindenhof GmbH')).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('not_authorized'));
  await returnAfterAbsence(page);
  await expect(
    visibleText(page.getByRole('main'), 'Du hast keinen Zugriff auf die Abrechnung'),
  ).toBeVisible();
  const answerAfterRefusal = await holdRead(() => tab(page, 'Fälligkeiten').click());
  await expect(dueRow(page, '12.11.2037')).toBeVisible();
  await expectNoCount('while the read after the refusal runs');
  answerAfterRefusal();
});

for (const width of [1536, 1920])
  test(`the chosen row stands beside its list and gives the focus back at ${width} px`, async ({ page }) => {
    await openPage(page, width);
    const preview = page.getByRole('complementary');
    await expect(preview).toContainText('12.11.2037');
    await expect(preview.getByText('Auftrag', { exact: true })).toHaveCount(0);

    await dueRow(page, '03.12.2037').getByText('Heizzentrale Lindenhof', { exact: false }).click();
    await expect(preview).toContainText('AUF-2037-10042');
    // Neither a due date nor a plan has a page of its own.
    await expect(preview.getByRole('link')).toHaveCount(0);
    const opener = page.getByRole('button', { name: 'Vorschau: 03.12.2037, WPL-2037-1042', exact: true });
    await expect(opener).toHaveAttribute('aria-pressed', 'true');
    await preview.getByRole('button', { name: 'Vorschau schließen', exact: true }).click();
    await expect(preview).toHaveCount(0);
    await expect(opener).toBeFocused();

    await tab(page, 'Pläne').click();
    await expect(preview).toContainText('Jahreswartung Gas-Brennwertkessel');
    await expect(preview.getByRole('link')).toHaveCount(0);
    const plan = (number: string) => page.getByTestId('maintenance-plan-card').filter({ hasText: number });
    await expect(plan('WPL-2037-1042')).toHaveAttribute('data-state', 'open');
    await expect(plan('WPL-2037-1043')).not.toHaveAttribute('data-state', 'open');

    await tab(page, 'Verträge').click();
    await expect(preview.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute(
      'href',
      '/service/wartung/vertraege/WV-2037-1009',
    );

    // A visit to settle already shows everything in its row.
    await tab(page, 'Abrechnung').click();
    await expect(visibleText(page.getByRole('main'), 'Hausverwaltung Lindenhof GmbH')).toBeVisible();
    await expect(preview).toHaveCount(0);
  });

test('a page past the end leads back to the first and keeps the search', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => window.listNavigationContract.commit('?q=Lindenhof&duePage=9'));
  await expect(tab(page, 'Pläne')).toContainText('4');
  await page.getByRole('button', { name: 'Zur ersten Seite', exact: true }).click();
  const params = await commitNavigation(page);
  expect(params.get('q')).toBe('Lindenhof');
  await expect(dueRow(page, '12.11.2037')).toBeVisible();
});

test('the phone filters due work and billing in a sheet and removes each filter from its chip', async ({
  page,
}) => {
  await openPage(page, 375);
  const apply = page.getByRole('button', { name: 'Ergebnisse anzeigen', exact: true });
  const filter = page.getByRole('button', { name: /^Filter/ });

  await filter.click();
  await page.getByRole('radio', { name: 'Überfällig', exact: true }).click();
  await apply.click();
  expect((await commitNavigation(page)).get('faellig')).toBe('ueberfaellig');
  await expect(dueRow(page, '03.12.2037')).toHaveCount(0);
  await page.getByRole('button', { name: 'Fälligkeit: Überfällig entfernen', exact: true }).click();
  expect((await commitNavigation(page)).has('faellig')).toBe(false);
  await expect(dueRow(page, '03.12.2037')).toBeVisible();

  await tab(page, 'Pläne').click();
  await expect(filter).toHaveCount(0);

  await tab(page, 'Abrechnung').click();
  await filter.click();
  await page.getByRole('radio', { name: 'Erledigt', exact: true }).click();
  await apply.click();
  expect((await commitNavigation(page)).get('billingState')).toBe('settled');
  await expect(visibleText(page.getByRole('main'), 'Rechnung RE-2037-42')).toBeVisible();
  await page.getByRole('button', { name: 'Abrechnungsstand: Erledigt entfernen', exact: true }).click();
  expect((await commitNavigation(page)).has('billingState')).toBe(false);
});

test('the page keeps its regions in place while its route loads', async ({ page }) => {
  await openPage(page);
  await startSkeletonGeometry(page);
  for (const width of [1280, 375, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await showLoading(page, 'route');
    const before = await readSkeletonGeometry(page);
    await showLoaded(page);
    const after = await readSkeletonGeometry(page);
    expect(
      frameBreaches(before, after),
      JSON.stringify({ width, before: before.parts, after: after.parts }),
    ).toEqual([]);
  }
  await stopSkeletonGeometry(page);
});

test('the figures and the list stand still when an organization switch ends', async ({ page }) => {
  // The placeholder also draws the reports below the list, which this fixture's page leaves out.
  const places = () =>
    Promise.all(
      (['figures', 'results'] as const).map(async (name) => {
        const box = await region(page, name).boundingBox();
        return box && { name, x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width) };
      }),
    );
  await openPage(page);
  for (const width of [1280, 375, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await showLoading(page, 'switch');
    const before = await places();
    await showLoaded(page);
    expect(await places(), `at ${width} px`).toEqual(before);
  }
});

for (const width of [375, 1280, 1920])
  test(`an organization switch draws the parts of the loading page in their places at ${width} px`, async ({
    page,
  }) => {
    const parts = {
      count: '[data-page-header] .h-5[data-slot="skeleton"]',
      figure: '[data-pattern-region="figures"] .bg-panel',
      // On a phone the search stands beside the filter button.
      tool: '[data-pattern-region="tools"] [data-slot="skeleton"]',
      ...(width >= 768 && { filter: '[data-pattern-region="filters"] [data-slot="skeleton"]' }),
      tabs: '[data-pattern-region="tabs"]',
      // The due list and the completed visits.
      row: ':is(tbody tr, [data-slot="list-row"])',
      visits: '#service-reports-heading',
      create: '[data-pattern-region="primary"]',
      ...(width >= 1536 && { preview: '[data-pattern-region="detail"]' }),
    };
    const frame = async (loading: 'page' | 'switch'): Promise<LoadingFrame> => {
      await showLoading(page, loading);
      const boxes = await page.evaluate(
        (selectors) =>
          Object.entries(selectors).flatMap(([name, selector]) => {
            const drawn = Array.from(document.querySelectorAll(`main ${selector}`), (part) =>
              part.getBoundingClientRect(),
            ).filter((box) => box.width > 0);
            if (!drawn.length) throw new Error(`The view draws no ${name}.`);
            return drawn.map(({ x, y, width, height }, index) => ({
              part: `${name}:${index}`,
              box: { x, y, width, height },
            }));
          }),
        parts,
      );
      return {
        headerRetained: true,
        skeletons: {},
        parts: Object.fromEntries(boxes.map(({ part, box }) => [part, box])),
      };
    };
    await openPage(page, width);
    for (const address of ['', '?faellig=ueberfaellig']) {
      await page.evaluate((href) => window.listNavigationContract.commit(href), address);
      const route = await frame('page');
      const change = await frame('switch');
      expect(
        frameBreaches(route, change),
        JSON.stringify({ address, route: route.parts, change: change.parts }),
      ).toEqual([]);
    }
  });

test.describe('on a device ahead of Berlin', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });

  const keepsTheTypedDay = async (page: Page, date: string) => {
    const dialog = page.getByRole('dialog');
    for (const { typed, shown } of [
      { typed: '2037-11-20', shown: '20.11.2037' },
      { typed: '0202-11-20', shown: '20.11.0202' },
    ]) {
      await typeIntoDatePickerById(dialog, date, typed);
      await page.keyboard.press('Tab');
      await expect(dialog.locator(`#${date}`)).toHaveText(shown);
    }
  };

  test('a new maintenance contract keeps the day and the year as typed', async ({ page }) => {
    await openPage(page);
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'Wartungsvertrag erfassen', exact: true }).click();
    await keepsTheTypedDay(page, 'coverage-valid-from');
  });

  test('a new maintenance plan keeps the day and the year as typed', async ({ page }) => {
    await openPage(page);
    await create(page).click();
    await keepsTheTypedDay(page, 'maintenance-first-due');
  });
});

test('a plan search from a contract opens Pläne, including when there are no due visits', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (location.pathname === '/ui-contracts')
      history.replaceState(null, '', '/service/wartung?q=WPL-2037-1045&tab=plans');
  });
  await openPage(page);
  await expect(tab(page, 'Pläne')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Wartung durchsuchen' })).toHaveValue('WPL-2037-1045');
  await expect(region(page, 'results')).toContainText('WPL-2037-1045');
  await expect(region(page, 'results')).toContainText('Archiviert');
  await tab(page, 'Fälligkeiten').click();
  await expect(tab(page, 'Fälligkeiten')).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([]);
});
