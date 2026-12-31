import { expect, test, type Page } from '@playwright/test';
import { PREVIEW_FAILED } from '@/components/auftraege/work-list-copy';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

declare global {
  interface Window {
    /** The header's summary in the first DOM change that shows the created row. */
    firstCreateFrame?: Promise<string | undefined>;
  }
}

async function openOffice(page: Page, width: number, office = true) {
  await page.setViewportSize({ width, height: 950 });
  await page.addInitScript((office) => {
    window.workerListContract = true;
    window.officeListContract = office;
    window.projectListContract = true;
  }, office);
  await openContractFixture(page, 'job-list-filters', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Aktuelle Aufträge und Projekte',
  });
  await expect(
    page.getByRole('heading', { name: office ? 'Aufträge' : 'Meine Aufträge', exact: true }),
  ).toBeVisible();
}

/** The page's outer regions as the audit reads them, and the two regions inside the list. */
async function readRegions(page: Page) {
  const { parts, ...frame } = await readSkeletonGeometry(page);
  const inner = await page.evaluate(() => {
    const box = (region: string) => {
      const element = document.querySelector(`main [data-pattern-region="${region}"]`);
      if (!element) throw new Error(`The list has no region: ${region}`);
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    // The rows give the results their height.
    return { figures: box('figures'), results: { ...box('results'), height: 0 } };
  });
  return { ...frame, parts: { ...parts, ...inner } };
}

for (const role of ['office', 'field'] as const)
  for (const width of [375, 1280, 1920])
    test(`the ${role} list holds its regions while it loads at ${width} px`, async ({ page }) => {
      await openOffice(page, width, role === 'office');
      // The app shell gives the page the screen's height.
      await page.addStyleTag({ content: 'main { height: 100dvh }' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await startSkeletonGeometry(page);
      const ready = await readRegions(page);
      await page.evaluate(() => window.showWorkLoading(true));
      await expect(page.getByRole('main').getByText('Pumpe prüfen')).toHaveCount(0);
      expect(frameBreaches(await readRegions(page), ready)).toEqual([]);
      await stopSkeletonGeometry(page);
    });

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`office navigation, create and the global undated list at ${width} px`, async ({ page }) => {
    await openOffice(page, width);
    await expect(page.getByRole('link', { name: 'Arbeitsvorlagen', exact: true })).toHaveAttribute(
      'href',
      '/arbeitsvorlagen',
    );
    await expect(
      page
        .getByRole('main')
        .locator('[data-pattern-region="primary"]')
        .getByRole('button', { name: 'Auftrag', exact: true }),
    ).toBeVisible();
    const plan = page.getByRole('link', { name: '7 ohne Termin Planen' });
    await expect(plan).toHaveAttribute('href', '/auftraege?active_undated=1');
    await expect(page.getByRole('link', { name: '1 unterbrochen Ansehen' })).toHaveAttribute(
      'href',
      '/auftraege?active_status=interrupted',
    );
    await expect(page.getByRole('link', { name: '1 in Ausführung Im Kalender' })).toHaveAttribute(
      'href',
      '/kalender',
    );
    const pane = page.getByRole('complementary');
    if (width < 1920) {
      await expect(pane).toHaveCount(0);
      expect(await page.evaluate(() => window.workPreviewReads)).toEqual([]);
    } else {
      await expect(pane).toContainText('Bauleitung Kim Muster');
      await expect(pane).toContainText('Musterweg 1');
      await expect(pane).not.toContainText('Interne Notiz');
    }
  });
}

test('the wide office preview groups address and lead directly below the metadata', async ({ page }) => {
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane.getByRole('paragraph')).toHaveText(['Musterweg 1', 'Bauleitung Kim Muster']);
  const geometry = await pane.evaluate((preview) => {
    const meta = preview.querySelector('div:has(> [data-slot="badge"])');
    const [address, lead] = preview.querySelectorAll('p');
    if (!meta || !address || !lead) throw new Error('Missing preview metadata, address or lead');
    const gap = (above: Element, below: Element) =>
      below.getBoundingClientRect().top - above.getBoundingClientRect().bottom;
    return {
      metadataToAddress: gap(meta, address),
      addressToLead: gap(address, lead),
      icons: Array.from(preview.querySelectorAll('p svg'), (icon) => {
        const { width, height } = icon.getBoundingClientRect();
        return [width, height];
      }),
    };
  });
  expect(geometry).toEqual({
    metadataToAddress: 14,
    addressToLead: 10,
    icons: [
      [16, 16],
      [16, 16],
    ],
  });
});

/** Every count the page shows, in the frame it shows them. */
const shownCounts = (page: Page) =>
  page.evaluate(() => {
    const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim();
    const main = document.querySelector('main');
    const tabs = Array.from(main?.querySelectorAll('[role="tab"], [role="radio"]') ?? [], text);
    return {
      summary: main?.innerText.match(/\d+ Eintr[^\n]*/)?.[0],
      undated: text(main?.querySelector('a[href="/auftraege?active_undated=1"]')),
      tabs,
      row: main?.innerText.includes('Ventil tauschen'),
    };
  });

/** Opens the create dialog of an undated job and fills its title. */
async function fillNewJob(page: Page) {
  await page
    .getByRole('main')
    .locator('[data-pattern-region="primary"]')
    .getByRole('button', { name: 'Auftrag', exact: true })
    .click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: 'Titel', exact: true }).fill('Ventil tauschen');
  return form;
}

/** Answers the open write once the surface has issued it. */
async function answerWrite(page: Page, refusal: string | null) {
  await expect.poll(() => page.evaluate(() => Boolean(window.uiContractWrites.answer))).toBe(true);
  await page.evaluate((answer) => window.uiContractWrites.answer?.(answer), refusal);
}

for (const accepted of [true, false]) {
  test(`the counts follow an own create in the first frame and ${accepted ? 'count it once' : 'go back when it fails'}`, async ({
    page,
  }) => {
    await openOffice(page, 1280);
    const before = await shownCounts(page);
    expect(before.summary).toBe('3 Einträge · 7 ohne Termin · 1 in Ausführung');
    expect(before.undated).toContain('7');
    const form = await fillNewJob(page);
    await page.evaluate(() => {
      window.firstCreateFrame = new Promise((resolve) => {
        const main = document.querySelector('main');
        if (!main) return;
        const observer = new MutationObserver(() => {
          if (!main.innerText.includes('Ventil tauschen')) return;
          observer.disconnect();
          resolve(main.innerText.match(/\d+ Eintr[^\n]*/)?.[0]);
        });
        observer.observe(main, { childList: true, subtree: true, characterData: true });
      });
    });
    await form.getByRole('button', { name: 'Auftrag anlegen', exact: true }).click();
    expect(await page.evaluate(() => window.firstCreateFrame)).toBe(
      '4 Einträge · 8 ohne Termin · 1 in Ausführung',
    );
    const pending = await shownCounts(page);
    expect(pending.undated).toContain('8');
    expect(pending.tabs).not.toEqual(before.tabs);
    await answerWrite(page, accepted ? null : 'refused');
    if (!accepted) {
      await expect.poll(() => shownCounts(page)).toEqual(before);
      return;
    }
    await expect(page.getByRole('alert').filter({ hasText: 'Auftrag erfolgreich erstellt!' })).toBeVisible();
    expect(await shownCounts(page)).toEqual(pending);
    await page.getByRole('button', { name: 'Neu geladen' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Ventil tauschen' })).toHaveCount(1);
    expect(await shownCounts(page)).toEqual(pending);
  });
}

test('a read that brings an own create to another page before its save answers counts it once', async ({
  page,
}) => {
  await openOffice(page, 1280);
  const form = await fillNewJob(page);
  await form.getByRole('button', { name: 'Auftrag anlegen', exact: true }).click();
  const row = page.getByRole('cell').filter({ hasText: 'Ventil tauschen' });
  await expect(row).toBeVisible();
  const counted = await shownCounts(page);
  expect(counted.summary).toBe('4 Einträge · 8 ohne Termin · 1 in Ausführung');

  await page.getByRole('button', { name: 'Auf anderer Seite geladen' }).click();
  await expect(row).toBeVisible();
  expect(await shownCounts(page)).toEqual(counted);

  await answerWrite(page, null);
  await expect(page.getByRole('alert').filter({ hasText: 'Auftrag erfolgreich erstellt!' })).toBeVisible();
  await expect(row).toHaveCount(1);
  expect(await shownCounts(page)).toEqual(counted);
});

test('an own job under a project that is not on the page leaves the counts to the server', async ({
  page,
}) => {
  await openOffice(page, 1280);
  const before = await shownCounts(page);
  const form = await fillNewJob(page);
  await form.getByLabel('Projekt', { exact: true }).click();
  const projectRead = () =>
    page.evaluate(() => window.optionContract.requests.findIndex(({ kind }) => kind === 'projects'));
  await expect.poll(projectRead).toBeGreaterThanOrEqual(0);
  await page.evaluate(
    (index) =>
      window.optionContract.resolve(index, [
        { value: '9a000000-0000-4000-8000-000000000777', label: 'Bad Familie Sommer' },
      ]),
    await projectRead(),
  );
  await page.getByRole('option', { name: 'Bad Familie Sommer' }).click();
  await form.getByRole('button', { name: 'Auftrag anlegen', exact: true }).click();
  const row = page.getByRole('cell').filter({ hasText: 'Ventil tauschen' });
  await expect(row).toBeVisible();
  expect(await shownCounts(page)).toEqual({ ...before, row: true });

  await answerWrite(page, null);
  await expect(page.getByRole('alert').filter({ hasText: 'Auftrag erfolgreich erstellt!' })).toBeVisible();
  expect(await shownCounts(page)).toEqual({ ...before, row: true });
});

test('a deleted project keeps the server counts until the next read brings its jobs', async ({ page }) => {
  await page.addInitScript(() => {
    window.projectAloneContract = true;
  });
  await openOffice(page, 1280);
  const { summary } = await shownCounts(page);
  expect(summary).toBe('1 Eintrag · 0 ohne Termin · 0 in Ausführung');
  const row = page.getByRole('row').filter({ hasText: 'Heizzentrale erneuern' });
  await row.getByRole('button', { name: /Aktionen/ }).click();
  await page.getByRole('menuitem', { name: 'Löschen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(row).toHaveCount(0);
  expect((await shownCounts(page)).summary).toBe(summary);

  // No Realtime event arrives here: the list itself asks for the read.
  await answerWrite(page, null);
  await expect(page.getByRole('alert').filter({ hasText: 'Projekt gelöscht.' })).toBeVisible();
  await expect
    .poll(async () => (await shownCounts(page)).summary)
    .toBe('2 Einträge · 2 ohne Termin · 0 in Ausführung');
});

for (const width of [375, 1280, 1920]) {
  test(`an office read failure keeps desktop headings and one retry at ${width} px`, async ({ page }) => {
    await openOffice(page, width);
    const main = page.getByRole('main');
    await page.evaluate(() => window.failWorkRead('active'));
    await expect(main.getByRole('alert')).toContainText('Aufträge konnten nicht geladen werden');
    await expect(main).not.toContainText('Heizkörper entlüften');
    const headers = main.getByRole('columnheader');
    if (width === 375) {
      await expect(headers).toHaveCount(0);
    } else {
      await expect(headers.filter({ hasText: 'Auftrag' })).toBeVisible();
      await expect(headers.filter({ hasText: 'Status' })).toBeVisible();
      await expect(headers.getByRole('button')).toHaveCount(0);
      await expect(main.getByRole('row')).toHaveCount(1);
    }
    await main.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  });
}

test('a failed office preview retries locally and never leaves old facts on another row', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.failWorkPreview = true;
  });
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane.getByRole('alert')).toContainText(PREVIEW_FAILED);
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(pane).toContainText('Bauleitung Kim Muster');
  await page
    .getByRole('row')
    .filter({ hasText: 'Heizkörper entlüften' })
    .getByRole('cell')
    .filter({ hasText: 'Unterbrochen' })
    .click();
  await expect(pane).toContainText('Hafenweg 12');
  await expect(pane).not.toContainText('Bauleitung Kim Muster');
  await expect(pane).not.toContainText('Musterweg 1');
  expect(await page.evaluate(() => window.workPreviewReads)).toEqual(['project', 'project', 'job']);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).not.toContain('refresh');
});

test('the open preview follows lead changes and keeps stale facts until retry', async ({ page }) => {
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane).toContainText('Bauleitung Kim Muster');
  await page.evaluate(() => {
    window.workLead = 'Lou Beispiel';
    window.calendarContract.emit('work_leads', { project_id: 'project' });
  });
  await expect(pane).toContainText('Bauleitung Lou Beispiel');
  await page.evaluate(() => {
    window.failWorkPreview = true;
    window.calendarContract.emit('client_sites');
  });
  await expect(pane.locator('[inert]')).toContainText('Musterweg 1');
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(pane.locator('[inert]')).toHaveCount(0);
  await expect(pane).toContainText('Bauleitung Lou Beispiel');
});

test('a job waiting for the saved version cannot reopen the preview on a different row', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
    window.uiContractWarnings = {
      warning: 'qualification',
      downloads: 'work',
      reasons: [],
      createdNumbers: [],
    };
  });
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await page
    .getByRole('row')
    .filter({ hasText: 'Heizkörper entlüften' })
    .getByRole('button', { name: 'Aktionen öffnen' })
    .click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const form = page.getByRole('dialog', { name: 'Auftrag bearbeiten' });
  await form.getByRole('textbox', { name: 'Titel', exact: true }).fill('Pumpe erneuern');
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  await page.getByRole('textbox', { name: 'Kurze Begründung' }).fill('Abgesprochen');
  await page.getByRole('button', { name: 'Trotz Hinweis zuweisen' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Pumpe erneuern' });
  await expect(row).toHaveAttribute('data-unconfirmed', '');
  await expect(pane).toHaveCount(0);
  await row.getByRole('cell').filter({ hasText: 'Nicht begonnen' }).click();
  await expect(pane).toHaveCount(0);
});
