import { expect, test, type Locator, type Page } from '@playwright/test';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import { DEFAULT_STALE_NOTICE } from '@/components/shared/stale-region';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import {
  projectAssignJobsButton,
  projectJobAssignmentDialog,
  projectJobPicker,
  projectJobPickerWithSelection,
} from '../golden/support/steps/work-projects';
import { textInDom } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, nextStepPanel, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

type Answer = NonNullable<Window['uiContractOfficeProject']>;
const RETRY = { name: 'Erneut versuchen', exact: true } as const;
const REGIONS = ['instructionItems', 'initialArtifacts', 'documents', 'materialSummary'] as const;
const ROWS = ['Arbeitsschritt', 'Bericht', 'Plan.pdf', 'Heizkörper'];
const PEOPLE_FAILED = 'Die Mitarbeiterliste konnte nicht geladen werden';
const MATERIAL_FAILED = 'Material und Inventar konnten nicht geladen werden';
const WIDTHS = [375, 768, 1280, 1920];

/** The project page after its first server answer; `drawn` with the app's stylesheet and fonts. */
async function openProject(page: Page, answer: Answer = { failed: [] }, drawn = false) {
  await page.addInitScript((first) => {
    window.uiContractOfficeProject = first;
  }, answer);
  await openContractFixture(
    page,
    'office-project-page',
    drawn ? { stylesheet: true, extraCss: appFonts() } : {},
  );
  // The page's code arrives after the first frame. A refresh before that has no earlier rows to keep.
  if (!answer.loading && !answer.empty) await expect(listRow(page, 'AUF-2026-202')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** What the server answers from now on; a retry reads it. */
async function answerWith(page: Page, answer: Answer) {
  await page.evaluate((next) => {
    window.uiContractOfficeProject = next;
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
/** An entry of a region. The material's totals name each article once more, so its own line is meant. */
const row = (page: Page, project: 'Erster' | 'Zweiter', name: string) =>
  (name === 'Heizkörper' ? main(page).getByTestId('job-material-line') : main(page)).getByText(
    `${project} ${name}`,
    { exact: true },
  );
const listRow = (page: Page, text: string) =>
  main(page).locator('[data-slot="list-row"]').filter({ hasText: text });
const staleRegions = (page: Page, content = '') =>
  main(page).locator('[data-stale]').filter({ hasText: content });

/** Where the page's regions stand, and each block of the main column. */
async function layout(page: Page) {
  return main(page).evaluate((root) => {
    const boxes: Record<string, number[]> = {};
    for (const key of ['header', 'quick', 'next', 'main', 'facts']) {
      const node = root.querySelector(`[data-pattern-region="${key}"]`);
      if (!node) throw new Error(`The page has no region ${key}.`);
      const { x, y, width, height } = node.getBoundingClientRect();
      // The material and document lists precede the facts on small screens, and a real project has
      // more or fewer jobs than the loading view.
      boxes[key] = key === 'facts' ? [x, width] : key === 'main' ? [x, y, width] : [x, y, width, height];
      if (key === 'main')
        boxes.blocks = Array.from(node.children, (block) => block.getBoundingClientRect().y).slice(0, 3);
    }
    const material = root.querySelector('[data-pattern-region="side"] > .record-stack > *');
    const line = material?.querySelector('[data-testid="job-material-line"], [data-slot="list-row"]');
    if (!material || !line) throw new Error('The page has no material line.');
    // Jobs above it differ in number, so only the way from the heading to the first line is fixed.
    boxes.material = [line.getBoundingClientRect().y - material.getBoundingClientRect().y];
    return boxes;
  });
}

test('the project page holds its header, next step, progress and jobs in place as it loads', async ({
  page,
  context,
}) => {
  const ready = await context.newPage();
  await openProject(page, { failed: [], loading: true }, true);
  await openProject(ready, { failed: [] }, true);
  for (const width of WIDTHS) {
    const size = { width, height: 900 };
    await page.setViewportSize(size);
    await ready.setViewportSize(size);
    const loading = await layout(page);
    for (const [name, box] of Object.entries(await layout(ready)))
      for (const [index, value] of box.entries())
        expect
          .soft(Math.abs(value - (loading[name]?.[index] ?? NaN)), `${name}[${index}] at ${width}`)
          .toBeLessThanOrEqual(8);
  }
});

test('each job row names its date, time and team, or that it has no date', async ({ page }) => {
  await openProject(page);
  await expect(listRow(page, 'AUF-2026-201')).toContainText('08:30');
  await expect(listRow(page, 'AUF-2026-201')).toContainText('Alex Muster, Team Nord');
  await expect(listRow(page, 'AUF-2026-202')).toContainText('Ganztägig');
  await expect(listRow(page, 'AUF-2026-203')).toContainText('Ohne Termin');
  await expect(listRow(page, 'AUF-2026-203')).not.toContainText('Ganztägig');
});

test('the next step updates when another session completes the last job', async ({ page }) => {
  await openProject(page);
  const next = nextStepPanel(page);
  await expect(next).toContainText('Ausführung abschließen');
  await page.evaluate(() => {
    window.uiContractLifecycle.snapshot = {
      ...window.uiContractLifecycle.snapshot,
      executionState: 'execution_complete',
    };
    window.calendarContract.emit('jobs');
  });
  await expect(next).toContainText('Nächster Schritt: Ausführung abgeschlossen');
});

test('a failed refresh keeps the same project’s rows as outdated, and one retry clears every region', async ({
  page,
}) => {
  await openProject(page);
  await refreshWith(page, { failed: [...REGIONS] });
  const notices = page.getByRole('status').filter({ hasText: DEFAULT_STALE_NOTICE });
  for (const name of ROWS) {
    const kept = row(page, 'Erster', name);
    await expect(kept).toBeVisible();
    expect(await kept.evaluate((node) => node.closest('[inert]') !== null)).toBe(true);
  }
  await expect(notices).toHaveCount(REGIONS.length);

  await answerWith(page, { failed: [] });
  await staleRegions(page, 'Erster Heizkörper').getByRole('button', RETRY).click();
  await expect(notices).toHaveCount(0);
  await expect(main(page).locator('[inert]')).toHaveCount(0);
  expect(await routeReads(page)).toBe(1);
});

test('a failed read of another project shows failures instead of the last project’s rows', async ({
  page,
}) => {
  await openProject(page);
  await refreshWith(page, { failed: [...REGIONS], other: true });
  await expect(page.getByRole('heading', { name: 'Lüftung Süd' })).toBeVisible();
  for (const project of ['Erster', 'Zweiter'] as const)
    for (const name of ROWS) await expect(row(page, project, name)).toHaveCount(0);
  await expect(staleRegions(page)).toHaveCount(0);

  await answerWith(page, { failed: [], other: true });
  await main(page).getByRole('alert').filter({ hasText: MATERIAL_FAILED }).getByRole('button', RETRY).click();
  for (const name of ROWS) await expect(row(page, 'Zweiter', name)).toBeVisible();
  expect(await routeReads(page)).toBe(1);
});

test('a failed project read keeps the last page of this project below one notice', async ({ page }) => {
  await openProject(page);
  await refreshWith(page, { failed: ['project'] });
  const notice = page.getByRole('status').filter({ hasText: DEFAULT_STALE_NOTICE });
  await expect(notice).toHaveCount(1);
  for (const name of ROWS) await expect(row(page, 'Erster', name)).toBeVisible();
  const complete = nextStepPanel(page).getByRole('button', {
    name: 'Ausführung abschließen',
    includeHidden: true,
  });
  await expect(complete).toHaveCount(0);
  await expect(nextStepPanel(page)).not.toContainText('Ausführung abschließen');

  await answerWith(page, { failed: [] });
  await notice.getByRole('button', RETRY).click();
  await expect(notice).toHaveCount(0);
  await expect(complete).toBeEnabled();
  await expect(main(page).locator('[inert]')).toHaveCount(0);

  await refreshWith(page, { failed: ['project'], other: true });
  await expect(page.getByRole('alert')).toContainText('Das Projekt konnte nicht geladen werden');
  for (const name of ROWS) await expect(row(page, 'Erster', name)).toHaveCount(0);
});

test('an outdated region of a fully outdated page is as readable as the rest of the page', async ({
  page,
}) => {
  await openProject(page, { failed: [] }, true);
  // The Arbeitsstand fails first, so its regions are already outdated when the whole page follows.
  await refreshWith(page, { failed: ['lifecycleSnapshot'] });
  await expect(staleRegions(page, 'Verlauf')).toHaveCount(1);
  await refreshWith(page, { failed: ['project'] });
  await expect(staleRegions(page, 'Verlauf')).toHaveCount(2);
  // What the reader sees of an element: its own opacity times that of everything around it.
  const visibility = (content: Locator) =>
    content.evaluate((node) => {
      let product = 1;
      for (let part: Element | null = node; part; part = part.parentElement)
        product *= Number(getComputedStyle(part).opacity);
      return product;
    });
  const history = staleRegions(page, 'Verlauf').getByText('Automatische Ableitung', { exact: true });
  await expect(history).toBeVisible();
  const pageFade = await visibility(row(page, 'Erster', 'Bericht'));
  expect(pageFade, 'an outdated page is faded').toBeLessThan(1);
  expect(await visibility(history), 'its outdated region is not faded again').toBeCloseTo(pageFade, 5);
});

test('an outdated Arbeitsstand recommends no completion until its retry succeeds', async ({ page }) => {
  await openProject(page);
  await refreshWith(page, { failed: ['lifecycleSnapshot'] });
  const next = nextStepPanel(page);
  await expect(next).toContainText('Nächster Schritt: Arbeitsstand prüfen');
  await expect(next).not.toContainText('Ausführung abschließen');
  // The controls and the history below are outdated too; the next step alone says so.
  await expect(page.getByRole('status').filter({ hasText: DEFAULT_STALE_NOTICE })).toHaveCount(1);
  await expect(staleRegions(page, 'Abschlussprüfungen')).toHaveCount(1);
  await expect(staleRegions(page, 'Verlauf')).toHaveCount(1);

  await answerWith(page, { failed: [] });
  await staleRegions(page, 'Arbeitsstand prüfen').getByRole('button', RETRY).click();
  await expect(next).toContainText('Ausführung abschließen');
});

test('an outdated Übergabe stays below and is no next step until its retry succeeds', async ({ page }) => {
  await openProject(page, { failed: [], handover: 'draft' });
  const review = nextStepPanel(page).getByRole('link', { name: 'Übergabe prüfen', includeHidden: true });
  await expect(review).toBeVisible();
  await refreshWith(page, { failed: ['handoverWorkspace'], handover: 'draft' });
  await expect(review).toHaveCount(0);
  const kept = staleRegions(page, 'Übergabe an das Büro');
  await expect(kept).toHaveCount(1);
  await expect(kept).toContainText('Übergabe wird vorbereitet');

  await answerWith(page, { failed: [], handover: 'draft' });
  await kept.getByRole('button', RETRY).click();
  await expect(review).toBeVisible();
});

test('an outdated Arbeitsstand recommends no Übergabe until its retry succeeds', async ({ page }) => {
  await openProject(page, { failed: [], handover: 'draft' });
  const next = nextStepPanel(page);
  const review = next.getByRole('link', { name: 'Übergabe prüfen', includeHidden: true });
  await expect(review).toBeVisible();
  await refreshWith(page, { failed: ['lifecycleSnapshot'], handover: 'draft' });
  await expect(next).toContainText('Nächster Schritt: Ausführung abgeschlossen');
  await expect(review).toHaveCount(0);

  await answerWith(page, { failed: [], handover: 'draft' });
  await staleRegions(page, 'Nächster Schritt').getByRole('button', RETRY).click();
  await expect(review).toBeVisible();
});

test('a released Übergabe leaves no next step and stays open to look at', async ({ page }) => {
  await openProject(page, { failed: [], handover: 'released' });
  await expect(nextStepPanel(page)).toContainText('Keine offene Aktion');
  await expect(nextStepPanel(page).getByRole('link', { name: 'Übergabe ansehen' })).toHaveCount(0);
  await expect(main(page).getByRole('link', { name: 'Übergabe ansehen' })).toHaveCount(1);
});

test('a failed Übergabe shows its failure and retry where the last read had none to show', async ({
  page,
}) => {
  await openProject(page);
  const failure = main(page)
    .getByRole('alert')
    .filter({ hasText: 'Die Übergabe konnte nicht geladen werden' });
  await refreshWith(page, { failed: ['handoverWorkspace'] });
  await expect(failure).toBeVisible();
  await answerWith(page, { failed: [] });
  await failure.getByRole('button', RETRY).click();
  await expect(failure).toHaveCount(0);
});

test('the request a project came from stays as outdated after a failed refresh', async ({ page }) => {
  await openProject(page);
  const kept = staleRegions(page, 'Anfrage AN-2026-042');
  const facts = main(page).locator('[data-pattern-region="facts"]');
  await expect(facts.getByRole('link', { name: 'Anfrage AN-2026-042' })).toBeVisible();
  await expect(main(page).getByRole('region', { name: 'Hinzugefügte Anfragen' })).toContainText(
    'Zusätzlicher Heizkörper im Büro',
  );
  await refreshWith(page, { failed: ['originRequest'] });
  await expect(kept).toHaveCount(1);
  await expect(main(page).getByRole('alert')).toHaveCount(0);
  await answerWith(page, { failed: [] });
  await kept.getByRole('button', RETRY).click();
  await expect(kept).toHaveCount(0);
  await expect(main(page).getByRole('link', { name: 'Anfrage AN-2026-042' })).toBeVisible();
});

test('„Anrufen“ dials the customer’s new number after another session corrected it', async ({ page }) => {
  await openProject(page, { failed: [], customerPhone: '030 1111111' });
  const call = main(page).getByRole('link', { name: 'Anrufen', exact: true });
  await expect(call).toHaveAttribute('href', 'tel:0301111111');
  await answerWith(page, { failed: [], customerPhone: '030 2222222' });
  await page.evaluate(
    (id) => window.calendarContract.emit('clients', { id }),
    '10000000-0000-4000-8000-000000000003',
  );
  await expect(call).toHaveAttribute('href', 'tel:0302222222');
});

for (const failed of ['documents', 'project'] as const) {
  test(`an open delete question waits while a failed ${failed} read leaves the files outdated`, async ({
    page,
  }) => {
    await openProject(page);
    await listRow(page, 'Erster Plan.pdf').getByRole('button', { name: 'Dateiaktionen öffnen' }).click();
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

test('a project without jobs recommends its first job, and only assigning one while the team is unread', async ({
  page,
}) => {
  await openProject(page, { failed: [], empty: true });
  const create = { name: 'Auftrag hinzufügen', exact: true } as const;
  await expect(nextStepPanel(page).getByRole('button', create)).toBeVisible();
  await expect(main(page).getByRole('button', create)).toHaveCount(1);

  await refreshWith(page, { failed: ['members'], empty: true });
  await expect(main(page).getByRole('alert').filter({ hasText: PEOPLE_FAILED })).toBeVisible();
  await expect(main(page).getByRole('button', create)).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: 'Zuweisen', exact: true })).toBeVisible();
});

test('without the team’s names the jobs stay, and creating a job waits for the retry', async ({ page }) => {
  await openProject(page, { failed: ['members', 'names'] });
  await expect(listRow(page, 'AUF-2026-202')).toBeVisible();
  const create = main(page).getByRole('button', { name: 'Auftrag hinzufügen', exact: true });
  await expect(main(page).getByRole('alert').filter({ hasText: PEOPLE_FAILED })).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: 'Zuweisen', exact: true })).toBeVisible();

  await answerWith(page, { failed: [] });
  await main(page)
    .getByRole('alert')
    .filter({ hasText: 'Die Zuweisungen konnten nicht geladen werden' })
    .getByRole('button', RETRY)
    .click();
  await expect(create).toBeVisible();
  await expect(main(page).getByRole('alert')).toHaveCount(0);
  expect(await routeReads(page)).toBe(1);
});

test('failed picker reads stay inside their pickers and recover there', async ({ page }) => {
  await openProject(page, { failed: ['inventoryItems', 'inventoryLocations'] });
  await expect(textInDom(page, MATERIAL_FAILED)).toHaveCount(0);
  const material = page.getByRole('dialog', { name: 'Material planen' });
  await main(page).getByRole('button', { name: 'Material planen', exact: true }).click();
  await expect(material.getByRole('alert')).toContainText(MATERIAL_FAILED);
  await answerWith(page, { failed: [] });
  await material.getByRole('button', RETRY).click();
  await expect(material.getByRole('alert')).toHaveCount(0);
  await expect(material.getByRole('button', { name: /Kupferrohr 15 mm/ })).toBeVisible();
  expect(await routeReads(page)).toBe(1);
});

test('a failed document read keeps the link action of a report and its retry inside the picker', async ({
  page,
}) => {
  await openProject(page, { failed: ['documents'] });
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

test('the project and each job keep their photos in one group, and an employee their plain list', async ({
  page,
}) => {
  await openProject(page);
  const group = main(page).getByRole('button', { name: '2 Fotos · 02.11.2026', exact: true });
  await expect(group).toHaveCount(1);
  await expect(row(page, 'Erster', 'Kessel.png')).toBeVisible();
  await group.click();
  await expect(row(page, 'Erster', 'Kessel.png')).toHaveCount(0);
  await expect(row(page, 'Erster', 'Plan.pdf')).toBeVisible();
  for (const number of ['201', '202']) {
    await main(page)
      .getByRole('button', { name: new RegExp(`AUF-2026-${number} .* 3 Dateien`) })
      .click();
    await expect(main(page).getByText(`Auftrag ${number} Pumpe.png`, { exact: true })).toHaveCount(1);
  }
  await expect(group).toHaveCount(3);

  await refreshWith(page, { failed: [], employee: true });
  await expect(main(page).getByText('Projektdateien', { exact: true })).toBeVisible();
  await main(page)
    .getByRole('button', { name: /AUF-2026-202 .* 3 Dateien/ })
    .click();
  for (const photo of ['Kessel.png', 'Pumpe.png'])
    await expect(main(page).getByText(`Auftrag 202 ${photo}`, { exact: true })).toBeVisible();
  await expect(group).toHaveCount(0);
});

test('a cancelled project offers no next execution step and no order from a shop', async ({ page }) => {
  await openProject(page, { failed: [], cancelled: true });
  for (const action of ['Ausführung starten', 'Ausführung abschließen'])
    await expect(main(page).getByRole('button', { name: action, exact: true })).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: /Im Shop bestellen/ })).toHaveCount(0);
  await main(page).getByRole('button', { name: 'Weitere Materialaktionen', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Aus Lager entnehmen', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Im Shop bestellen', exact: true })).toHaveCount(0);
});

test('an assigned employee sees their own job and none of the office’s facts or actions', async ({
  page,
}) => {
  await openProject(page, { failed: [], employee: true });
  await expect(textInDom(page, 'AUF-2026-201')).toHaveCount(0);
  for (const office of ['Schlüssel beim Hausmeister', 'Alex Muster, Team Nord', 'Projektleitung'])
    await expect(textInDom(page, office)).toHaveCount(0);
  for (const action of ['Auftrag hinzufügen', 'Zuweisen', 'Material planen', 'Bearbeiten'])
    await expect(main(page).getByRole('button', { name: action, exact: true })).toHaveCount(0);
});

test('an assigned employee returns to their own jobs and reads whose project it is above its state', async ({
  page,
}) => {
  await openProject(page, { failed: [], employee: true });
  const back = main(page).getByRole('link', { name: 'Meine Aufträge', exact: true });
  await expect(back).toHaveAttribute('href', '/auftraege');
  await expect(main(page).getByRole('link', { name: 'Aufträge', exact: true })).toHaveCount(0);
  await expect(main(page).locator('.record-summary')).toContainText('Familie Beispiel');
});

test('an employee’s jobs name their date and state, and only the running one is marked as running', async ({
  page,
}) => {
  await openProject(page, { failed: [], employee: true }, true);
  const running = 'Jemand arbeitet gerade an diesem Auftrag';
  const dated = listRow(page, 'AUF-2026-202');
  await expect(dated).toContainText('18.01.2027');
  await expect(dated).toContainText('Ganztägig');
  await expect(dated.getByTitle(running)).toBeVisible();
  const undated = listRow(page, 'AUF-2026-203');
  await expect(undated).toContainText('Ohne Termin');
  await expect(undated).not.toContainText('Ganztägig');
  await expect(undated.getByTitle(running)).toHaveCount(0);
});

test('an employee’s files count only what they may open, after the jobs on a phone and beside them on a wide screen', async ({
  page,
}) => {
  await openProject(page, { failed: [], employee: true }, true);
  const files = main(page).getByTestId('contextual-documents-section');
  const facts = main(page).locator('[data-pattern-region="facts"]');
  const jobs = main(page).locator('[data-pattern-region="main"]');
  const place = (region: Locator) =>
    region.evaluate((node) => {
      const { x, y, right, bottom } = node.getBoundingClientRect();
      return { x, y, right, bottom };
    });
  // Three files of the project and three of the employee's job: the other job's three stay out.
  const heading = files.locator('[data-slot="contextual-documents-header"]');
  await expect(heading.getByText('6', { exact: true })).toBeVisible();
  for (const width of [375, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const [job, fact, file] = [await place(jobs), await place(facts), await place(files)];
    if (width === 375) {
      expect(file.y, 'the files follow the jobs').toBeGreaterThanOrEqual(job.bottom);
      expect(fact.y, 'the facts follow the files').toBeGreaterThanOrEqual(file.bottom);
    } else if (width === 1280) {
      expect(file.x, 'the files share the facts’ column').toBeCloseTo(fact.x, 0);
      expect(file.y).toBeGreaterThanOrEqual(fact.bottom);
    } else expect(file.x, 'the files have the right column').toBeGreaterThanOrEqual(job.right);
    const outside = await facts.evaluate(
      (column) =>
        Array.from(column.querySelectorAll('[data-slot="badge"]')).filter(
          (pill) => pill.getBoundingClientRect().right > column.getBoundingClientRect().right,
        ).length,
    );
    expect(outside, `state pills across the facts’ edge at ${width}`).toBe(0);
  }
});

test('on a phone the employee finds their job before the project’s facts, and the customer opens nothing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openProject(page, { failed: [], employee: true });
  const job = main(page).getByRole('link', { name: /AUF-2026-202/ });
  const customer = main(page).getByText('Telefon: 030 000000', { exact: true });
  const [jobBox, customerBox] = [await job.boundingBox(), await customer.boundingBox()];
  if (!jobBox || !customerBox) throw new Error('The page shows the job and the customer.');
  expect(jobBox.y + jobBox.height).toBeLessThanOrEqual(customerBox.y);
  // The customer's page sends an employee away.
  await expect(main(page).locator('a[href^="/kunden"]')).toHaveCount(0);
});

test('assigning jobs compares the picked customers and keeps only the refused job selected', async ({
  page,
}) => {
  await openProject(page);
  await projectAssignJobsButton(page).click();
  const dialog = projectJobAssignmentDialog(page);
  await projectJobPicker(dialog).click();
  const options = [
    { value: '9a000000-0000-4000-8000-000000000155', label: 'AUF-2026-155', clientId: 'customer-a' },
    { value: 'job-b', label: 'AUF-2026-156', clientId: 'customer-b', projectId: 'other-project' },
  ];
  const jobsRead = (selected: number) =>
    page.evaluate(
      (selected) =>
        window.optionContract.requests.findIndex(
          ({ kind, selectedIds }) => kind === 'jobs' && (selectedIds?.length ?? 0) === selected,
        ),
      selected,
    );
  const answerJobsRead = async (selected: number, options: JobEntityOption[]) => {
    await expect.poll(() => jobsRead(selected)).toBeGreaterThanOrEqual(0);
    await page.evaluate(({ index, options }) => window.optionContract.resolve(index, options), {
      index: await jobsRead(selected),
      options,
    });
  };
  await answerJobsRead(0, options);
  for (const option of options) await page.getByRole('option', { name: option.label }).click();
  // The read after the last pick already holds a colleague's customer. The save still names the picked ones.
  await answerJobsRead(2, [
    ...options.map((option) => ({ ...option, clientId: 'customer-of-a-colleague' })),
    { value: 'job-c', label: 'AUF-2026-157' },
  ]);
  await expect(page.getByRole('option', { name: 'AUF-2026-157' })).toBeVisible();
  await page.keyboard.press('Escape');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expectHeldWrite(page, 'update-job', 'update-job');
  await expect(save).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input))).toEqual(
    options.map(({ value, clientId }) => ({
      jobId: value,
      input: { projectId: 'project', expected: { projectId: null, clientId } },
    })),
  );
  await answerHeldWrite(page, 'job_changed');
  await expect(dialog.getByText(CHANGED_MEANWHILE)).toBeVisible();
  await projectJobPickerWithSelection(dialog, 1).click();
  await expect(page.getByRole('option', { selected: true })).toHaveText('AUF-2026-156');
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(listRow(page, 'AUF-2026-155')).toBeVisible();
  await expect(listRow(page, 'AUF-2026-156')).toHaveCount(0);
});
