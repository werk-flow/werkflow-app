import { expect, test, type Locator, type Page } from '@playwright/test';
import { composeReadiness } from '@/lib/dispatch/readiness';
import { DEFAULT_STALE_NOTICE } from '@/components/shared/stale-region';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { nextStepPanel, openContractFixture } from './open-fixture';

type Answer = NonNullable<Window['uiContractOfficeJob']>;
const RETRY = { name: 'Erneut versuchen', exact: true } as const;
const REGIONS = ['instructionItems', 'initialArtifacts', 'documents', 'materialLines'] as const;
const PEOPLE_FAILED = 'Die Mitarbeiter konnten nicht geladen werden.';
const MATERIAL_FAILED = 'Material und Inventar konnten nicht geladen werden';
const ROWS = ['Arbeitsschritt', 'Bericht', 'Plan.pdf', 'Heizkörper'];

const { dimensions, unplannedReason } = composeReadiness({
  planning: { state: 'assessed', localDate: '2027-01-15', conflicts: [] },
  site: { known: true, name: 'Werkhalle Nord', accessNotes: null },
  travelNotes: [],
  material: { state: 'no_demand' },
});

/** The job page after its first server answer. */
async function openJob(page: Page, answer: Answer = { failed: [] }) {
  await page.addInitScript(
    ({ first, readiness }) => {
      window.uiContractOfficeJob = first;
      window.uiContractLifecycleSeed = { readiness };
    },
    { first: answer, readiness: { dimensions, unplannedReason, snapshot: [] } },
  );
  await openContractFixture(page, 'office-job-page');
  // The page's code arrives after the first frame. A refresh before that has no earlier rows to keep.
  await expect(page.getByRole('heading', { name: 'Heizkörper entlüften' })).toBeVisible();
}

/** What the server answers from now on; a retry reads it. */
async function answerWith(page: Page, answer: Answer) {
  await page.evaluate((next) => {
    window.uiContractOfficeJob = next;
  }, answer);
}

/** Someone else's change renders the page again with this answer. */
async function refreshWith(page: Page, answer: Answer) {
  await answerWith(page, answer);
  await page.evaluate((event) => window.dispatchEvent(new Event(event)), ROUTE_REFRESH_EVENT);
}

const routeReads = (page: Page) =>
  page.evaluate(() => window.uiContractServices.navigation.filter((call) => call === 'refresh').length);
const main = (page: Page) => page.getByRole('main');
const row = (page: Page, job: 'Erster' | 'Zweiter', name: string) =>
  main(page).getByText(`${job} ${name}`, { exact: true });
/** Every region that shows its last read as outdated, or the one with this content. */
const staleRegions = (page: Page, content = '') =>
  main(page).locator('[data-stale]').filter({ hasText: content });
const startWork = (page: Page) =>
  nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', includeHidden: true });
const nextStep = (page: Page, step: string) =>
  nextStepPanel(page).getByRole('heading', { name: `Nächster Schritt: ${step}`, includeHidden: true });

async function expectHeld(content: Locator) {
  await expect(content).toBeVisible();
  expect(await content.evaluate((node) => node.closest('[inert]') !== null)).toBe(true);
}

test('the job loads the material form on intent and returns focus after a press and a keyboard open', async ({
  page,
}) => {
  await openJob(page);
  const plan = main(page).getByRole('button', { name: 'Material planen', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Material planen', exact: true });
  const downloads = () =>
    page.evaluate(() => performance.getEntriesByName('material-selection-dialog').length);
  await expect(plan).toBeEnabled();
  expect(await downloads(), 'the job alone must not load the material form').toBe(0);
  await plan.hover();
  await expect.poll(downloads).toBe(1);
  await plan.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(plan).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(plan).toBeFocused();
});

test('an ordered job links its waiting basket and focuses a blank Nachtrag price without writing', async ({
  page,
}) => {
  await openJob(page, { failed: [], reportedExtra: true, noMaterial: true });
  const basket = page.getByRole('link', {
    name: 'Warenkorb von Rohrhandel Weserland wartet auf Übernahme',
    exact: true,
  });
  await expect(basket).toBeVisible();
  await refreshWith(page, { failed: [], reportedExtra: true });
  await expect(row(page, 'Erster', 'Heizkörper')).toBeVisible();
  await expect(basket).toBeVisible();
  await expect(basket).toHaveAttribute('href', '/inventar/warenkoerbe/basket');
  const price = { name: 'Preis erfassen', exact: true };
  await page.getByRole('button', price).click();
  const dialog = page.getByRole('dialog', price);
  const amount = dialog.getByRole('textbox', { name: 'Betrag netto' });
  await amount.clear();
  await dialog.getByRole('button', price).click();
  await expect(amount).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('a failed refresh keeps the same job’s rows as outdated, and one retry clears every region', async ({
  page,
}) => {
  await openJob(page);
  await refreshWith(page, { failed: [...REGIONS] });
  const notices = page.getByRole('status').filter({ hasText: DEFAULT_STALE_NOTICE });
  for (const name of ROWS) await expectHeld(row(page, 'Erster', name));
  await expect(notices).toHaveCount(REGIONS.length);

  await answerWith(page, { failed: [] });
  await staleRegions(page, 'Erster Heizkörper').getByRole('button', RETRY).click();
  await expect(notices).toHaveCount(0);
  await expect(main(page).locator('[inert]')).toHaveCount(0);
  expect(await routeReads(page)).toBe(1);
});

test('a failed read of another job shows failures instead of the last job’s rows, and one retry fills every region', async ({
  page,
}) => {
  await openJob(page);
  await refreshWith(page, { failed: [...REGIONS], other: true });
  await expect(page.getByRole('heading', { name: 'Pumpe tauschen' })).toBeVisible();
  for (const job of ['Erster', 'Zweiter'] as const)
    for (const name of ROWS) await expect(row(page, job, name)).toHaveCount(0);
  await expect(staleRegions(page)).toHaveCount(0);

  await answerWith(page, { failed: [], other: true });
  await page.getByRole('region', { name: 'Material', exact: true }).getByRole('button', RETRY).click();
  for (const name of ROWS) await expect(row(page, 'Zweiter', name)).toBeVisible();
  expect(await routeReads(page)).toBe(1);
});

test('a failed job read keeps the last page of this job below one notice and advises no start', async ({
  page,
}) => {
  await openJob(page);
  await expect(startWork(page)).toBeVisible();
  await refreshWith(page, { failed: ['job'] });
  const notice = page.getByRole('status').filter({ hasText: DEFAULT_STALE_NOTICE });
  await expect(notice).toHaveCount(1);
  for (const name of ROWS) await expectHeld(row(page, 'Erster', name));
  await expect(nextStep(page, 'Einsatzbereitschaft prüfen')).toBeVisible();
  await expect(startWork(page)).toHaveCount(0);

  await answerWith(page, { failed: [] });
  await notice.getByRole('button', RETRY).click();
  await expect(notice).toHaveCount(0);
  await expect(startWork(page)).toBeEnabled();
  await expect(main(page).locator('[inert]')).toHaveCount(0);

  await refreshWith(page, { failed: ['job'], other: true });
  await expect(page.getByRole('alert')).toContainText('Der Auftrag konnte nicht geladen werden');
  for (const name of ROWS) await expect(row(page, 'Erster', name)).toHaveCount(0);
});

for (const other of [false, true]) {
  test(`a keyboard retry leads into the ${other ? 'loaded' : 'refreshed'} material and returns to the button when it fails`, async ({
    page,
  }) => {
    await openJob(page);
    await refreshWith(page, { failed: ['materialLines'], other });
    const material = other
      ? page.getByRole('region', { name: 'Material', exact: true })
      : staleRegions(page, 'Erster Heizkörper');
    const retry = material.getByRole('button', RETRY);
    await retry.press('Enter');
    await expect.poll(() => routeReads(page)).toBe(1);
    await expect(retry).toBeEnabled();
    await expect(retry).toBeFocused();

    await answerWith(page, { failed: [], other });
    await page.keyboard.press('Enter');
    await expect(retry).toHaveCount(0);
    const loaded = main(page).locator(':focus');
    await expect(loaded).toContainText(`${other ? 'Zweiter' : 'Erster'} Heizkörper`);
    await expect(loaded).not.toContainText('Plan.pdf');
  });
}

test('an outdated Arbeitsstand advises no start until its retry succeeds', async ({ page }) => {
  await openJob(page);
  await expect(nextStep(page, 'Arbeit starten')).toBeVisible();
  await refreshWith(page, { failed: ['lifecycleSnapshot', 'materialLines'] });
  await expect(nextStep(page, 'Einsatzbereitschaft prüfen')).toBeVisible();
  await expect(startWork(page)).toHaveCount(0);
  await expectHeld(row(page, 'Erster', 'Heizkörper'));

  await answerWith(page, { failed: [] });
  await staleRegions(page, 'Erster Heizkörper').getByRole('button', RETRY).click();
  await expect(nextStep(page, 'Arbeit starten')).toBeVisible();
  await expect(startWork(page)).toBeEnabled();
  await expect(main(page).locator('[inert]')).toHaveCount(0);
  expect(await routeReads(page)).toBe(1);
});

test('the request a job came from stays as outdated after a failed refresh', async ({ page }) => {
  await openJob(page);
  const request = main(page).getByRole('link', { name: 'Anfrage AN-2026-041', includeHidden: true });
  const kept = staleRegions(page, 'Anfrage AN-2026-041');
  await expect(request).toBeVisible();
  await refreshWith(page, { failed: ['originRequest'] });
  await expect(kept).toHaveCount(1);
  await expectHeld(request);
  // The page's own reads of the billing parties and the qualifications have no answer in this fixture.
  await expect(main(page).getByRole('alert').filter({ hasText: 'Die Anfrage, aus der' })).toHaveCount(0);

  await answerWith(page, { failed: [] });
  await kept.getByRole('button', RETRY).click();
  await expect(kept).toHaveCount(0);
  await expect(request).toBeVisible();
});

test('an outdated Übergabe stays below and is no next step until its retry succeeds', async ({ page }) => {
  await openJob(page, { failed: [], handoverDue: true });
  const review = nextStepPanel(page).getByRole('link', { name: 'Übergabe prüfen', includeHidden: true });
  await expect(review).toBeVisible();
  await refreshWith(page, { failed: ['handoverWorkspace'], handoverDue: true });
  await expect(review).toHaveCount(0);
  const kept = staleRegions(page, 'Übergabe an das Büro');
  await expect(kept).toHaveCount(1);

  await answerWith(page, { failed: [], handoverDue: true });
  await kept.getByRole('button', RETRY).click();
  await expect(review).toBeVisible();
});

test('a failed Übergabe shows its failure and retry where the last read had none to show', async ({
  page,
}) => {
  await openJob(page);
  const failure = main(page)
    .getByRole('alert')
    .filter({ hasText: 'Die Übergabe konnte nicht geladen werden' });
  await refreshWith(page, { failed: ['handoverWorkspace'] });
  await expect(failure).toBeVisible();
  await answerWith(page, { failed: [] });
  await failure.getByRole('button', RETRY).click();
  await expect(failure).toHaveCount(0);
});

for (const failed of ['documents', 'job'] as const) {
  test(`an open delete question waits while a failed ${failed} read leaves the files outdated`, async ({
    page,
  }) => {
    await openJob(page);
    const files = main(page).getByTestId('contextual-documents-section');
    await files.getByRole('button', { name: 'Dateiaktionen öffnen' }).click();
    await page.getByRole('menuitem', { name: 'In Papierkorb verschieben' }).click();
    const question = page.getByRole('alertdialog');
    const confirm = question.getByRole('button', { name: 'In Papierkorb verschieben' });
    await expect(confirm).toBeEnabled();
    await refreshWith(page, { failed: [failed] });
    await expect(confirm).toBeDisabled();

    await answerWith(page, { failed: [] });
    await question.getByRole('button', RETRY).click();
    await expect(confirm).toBeEnabled();
  });
}

test('a retry at the unread material check also recovers the material rows', async ({ page }) => {
  await openJob(page);
  await refreshWith(page, { failed: ['materialLines'] });
  await expectHeld(row(page, 'Erster', 'Heizkörper'));
  await expect(startWork(page)).toHaveCount(0);

  await answerWith(page, { failed: [] });
  const checks = page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
  await checks.getByRole('button', RETRY).click();
  await expect(main(page).locator('[inert]')).toHaveCount(0);
  await expect(checks.getByRole('button', RETRY)).toHaveCount(0);
  await expect(startWork(page)).toBeEnabled();
  expect(await routeReads(page)).toBe(1);
});

test('a recovered report read shows the report’s newer version', async ({ page }) => {
  await openJob(page);
  await refreshWith(page, { failed: ['initialArtifacts'] });
  await expectHeld(row(page, 'Erster', 'Bericht'));

  await answerWith(page, { failed: [], revised: true });
  await staleRegions(page, 'Erster Bericht').getByRole('button', RETRY).click();
  await expect(row(page, 'Erster', 'Bericht, geändert')).toBeVisible();
  await expect(row(page, 'Erster', 'Bericht')).toHaveCount(0);
  await expect(main(page).locator('[inert]')).toHaveCount(0);
});

test('a failed refresh of an empty Auftragsumfang and Abrechnungsgrundlage names both and retries', async ({
  page,
}) => {
  await openJob(page);
  const alerts = main(page).getByRole('alert');
  const orders = alerts.filter({ hasText: 'Der Auftragsumfang konnte nicht geladen werden' });
  const basis = alerts.filter({ hasText: 'Die Abrechnungsgrundlage konnte nicht geladen werden' });
  await refreshWith(page, { failed: ['orders'] });
  await expect(orders).toBeVisible();
  await expect(basis).toBeVisible();

  await answerWith(page, { failed: [] });
  await orders.getByRole('button', RETRY).click();
  await expect(orders).toHaveCount(0);
  await expect(basis).toHaveCount(0);
  expect(await routeReads(page)).toBe(1);
});

test('failed picker reads stay inside their pickers and recover there', async ({ page }) => {
  await openJob(page, { failed: ['members', 'inventoryItems', 'inventoryLocations'] });
  await expect(row(page, 'Erster', 'Heizkörper')).toBeVisible();
  for (const failure of [PEOPLE_FAILED, MATERIAL_FAILED])
    await expect(textInDom(page, failure)).toHaveCount(0);

  const people = page.getByRole('dialog', { name: 'Mitarbeiter zuweisen' });
  await page.getByRole('button', { name: 'Zuweisen', exact: true }).click();
  await people.getByRole('combobox', { name: 'Mitarbeiter' }).click();
  await expect(visibleText(page, PEOPLE_FAILED)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(people).toHaveCount(0);

  const material = page.getByRole('dialog', { name: 'Material planen' });
  await page.getByRole('button', { name: 'Material planen', exact: true }).click();
  await expect(material.getByRole('alert')).toContainText(MATERIAL_FAILED);
  await answerWith(page, { failed: [] });
  await material.getByRole('button', RETRY).click();
  await expect(material.getByRole('alert')).toHaveCount(0);
  await expect(material.getByRole('button', { name: /Kupferrohr 15 mm/ })).toBeVisible();
  expect(await routeReads(page)).toBe(1);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Zuweisen', exact: true }).click();
  await people.getByRole('combobox', { name: 'Mitarbeiter' }).click();
  await expect(page.getByRole('option', { name: /Alex Muster/ })).toBeVisible();
});

test('a failed document read keeps the link action of a report and its retry inside the picker', async ({
  page,
}) => {
  await openJob(page, { failed: ['documents'] });
  await row(page, 'Erster', 'Bericht').click();
  const report = page.getByRole('dialog');
  await report.getByRole('button', { name: 'Dokument verknüpfen' }).click();
  await report.getByRole('combobox', { name: 'Dokument auswählen' }).click();
  // The dialog hides the page behind it from the accessibility tree, so this is the picker's own.
  await expect(page.getByRole('alert')).toContainText('Dokumente und Bilder konnten nicht geladen werden');
  await answerWith(page, { failed: [] });
  await page.getByRole('button', RETRY).click();
  await expect(page.getByRole('option', { name: 'Erster Plan.pdf' })).toBeVisible();
});
