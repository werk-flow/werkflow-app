import { expect, test, type Page } from '@playwright/test';
import { expectDefined } from '@/lib/testing/spec-support/expect-defined';
import { visibleText } from '../golden/support/steps/shared';
import { openContractFixture } from './open-fixture';
import { appFonts } from './app-fonts';

const PDF = '**/api/automationen/12790000-0000-4000-8000-000000000001/pdf';

async function open(page: Page, width: number, read: string) {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'automation-case', { stylesheet: true, extraCss: appFonts() });
  await refreshCase(page, read);
}

async function refreshCase(page: Page, read: string) {
  await page.evaluate(
    (detail) => window.dispatchEvent(new CustomEvent('contract-case-read', { detail })),
    read,
  );
}

const pdfDialog = (page: Page) => page.getByRole('dialog', { name: 'Als PDF', exact: true });
const openLink = (page: Page) => pdfDialog(page).getByRole('link', { name: 'PDF öffnen', exact: true });
const saveLink = (page: Page) => pdfDialog(page).getByRole('link', { name: 'Herunterladen', exact: true });

/** On a phone the action stands in the menu. */
async function pressPdf(page: Page) {
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  if (phone) await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  await page.getByRole(phone ? 'menuitem' : 'button', { name: 'Als PDF', exact: true }).click();
}

async function closePdf(page: Page) {
  await page.keyboard.press('Escape');
  await expect(pdfDialog(page)).toHaveCount(0);
}

/** An open dialog holds the page's refreshes, so each of them comes while it is closed. */
async function preparePdf(page: Page) {
  let calls = 0;
  const replacement = Promise.withResolvers<void>();
  await page.route(PDF, async (route) => {
    calls++;
    if (calls === 2) await replacement.promise;
    await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.6' });
  });
  await pressPdf(page);
  await expect(openLink(page)).toHaveAttribute('href', /^blob:/);
  const first = expectDefined(await openLink(page).getAttribute('href'), 'the prepared PDF URL');
  expect(await saveLink(page).getAttribute('href')).toBe(first);
  await closePdf(page);
  return {
    async expectKept() {
      await pressPdf(page);
      expect(await openLink(page).getAttribute('href')).toBe(first);
      expect(await saveLink(page).getAttribute('href')).toBe(first);
      expect(calls).toBe(1);
      await closePdf(page);
    },
    async expectReplaced() {
      await expect.poll(() => calls).toBe(2);
      await pressPdf(page);
      await expect(visibleText(page, 'PDF wird erstellt…', true)).toBeVisible();
      await expect(openLink(page)).toHaveCount(0);
      await expect(saveLink(page)).toHaveCount(0);
      replacement.resolve();
      await expect(openLink(page)).toHaveAttribute('href', /^blob:/);
      const latest = expectDefined(await openLink(page).getAttribute('href'), 'the replacement PDF URL');
      expect(latest).not.toBe(first);
      await expect(saveLink(page)).toHaveAttribute('href', latest);
      expect(calls).toBe(2);
    },
  };
}

/** Where the record stands: its title, the next step and each section, and how far the page scrolls. */
const places = (page: Page) =>
  page.evaluate(() =>
    Array.from(
      document.querySelectorAll('h1, [data-pattern-region="next"], #kontakt, #anfrage, #anliegen, #fotos'),
      (element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [element.id || element.tagName, left, top, width, height];
      },
    ),
  );

test('closing the request keeps the prepared PDF and a corrected phone refreshes both links', async ({
  page,
}) => {
  await open(page, 1280, 'sent');
  const pdf = await preparePdf(page);

  await refreshCase(page, 'closed');
  await expect(visibleText(page, 'Geschlossen')).toBeVisible();
  await pdf.expectKept();

  await refreshCase(page, 'corrected-phone');
  await expect(visibleText(page, '0170 5550110')).toBeVisible();
  await pdf.expectReplaced();
});

test('a late photo check without a reading refreshes both PDF links', async ({ page }) => {
  await open(page, 1280, 'plate-unchecked');
  await expect(visibleText(page, 'Nicht geprüft')).toBeVisible();
  const pdf = await preparePdf(page);

  await refreshCase(page, 'sent');
  await expect(visibleText(page, 'Unscharf')).toBeVisible();
  await pdf.expectReplaced();
});

test('a renewed photo URL keeps the prepared PDF and a new reading refreshes both links', async ({
  page,
}) => {
  await open(page, 1280, 'plate-expired');
  await expect(visibleText(page, 'Das Foto konnte nicht geladen werden.')).toBeVisible();
  const pdf = await preparePdf(page);

  await refreshCase(page, 'plate-renewed');
  await expect(page.getByRole('img', { name: 'Typenschild' })).toBeVisible();
  await pdf.expectKept();

  await refreshCase(page, 'plate-year');
  await expect(visibleText(page, '2019')).toBeVisible();
  await pdf.expectReplaced();
});

for (const width of [375, 1280])
  test(`„Als PDF“ moves nothing on the page while it works, when it is ready and when it failed at ${width}px`, async ({
    page,
  }) => {
    await open(page, width, 'checked');
    const answers = [Promise.withResolvers<number>(), Promise.withResolvers<number>()];
    let calls = 0;
    await page.route(PDF, async (route) => {
      const status = await answers[calls++]?.promise;
      await route.fulfill({ status: status ?? 500, contentType: 'application/pdf', body: '%PDF-1.6' });
    });
    const before = await places(page);
    expect(before.length).toBeGreaterThan(4);

    await pressPdf(page);
    await expect(visibleText(page, 'PDF wird erstellt…', true)).toBeVisible();
    expect(await places(page)).toEqual(before);

    answers[0]?.resolve(500);
    await expect(page.getByRole('alert')).toContainText('PDF konnte nicht erstellt werden');
    expect(await places(page)).toEqual(before);

    await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    const waiting = pdfDialog(page).getByRole('button', { name: 'PDF öffnen', exact: true });
    await expect(waiting).toBeDisabled();
    // Opened again, the dialog shows the attempt that runs and starts no further one.
    await closePdf(page);
    await pressPdf(page);
    await expect(waiting).toBeDisabled();
    const place = await waiting.boundingBox();
    answers[1]?.resolve(200);
    // A real link where the button waited: iOS opens the file only from a direct tap on one.
    await expect(openLink(page)).toBeFocused();
    await expect(openLink(page)).toHaveAttribute('href', /^blob:/);
    await expect(openLink(page)).toHaveAttribute('target', '_blank');
    expect(await openLink(page).boundingBox()).toEqual(place);
    await expect(saveLink(page)).toHaveAttribute('download', 'ANF-2026-0007.pdf');
    expect(await saveLink(page).getAttribute('href')).toEqual(await openLink(page).getAttribute('href'));
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await places(page)).toEqual(before);

    await closePdf(page);
    expect(await places(page)).toEqual(before);
    expect(calls).toBe(2);
  });

test('whoever waits at „Schließen“ while the PDF is made keeps the focus there', async ({ page }) => {
  await open(page, 1280, 'sent');
  const answer = Promise.withResolvers<void>();
  await page.route(PDF, async (route) => {
    await answer.promise;
    await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.6' });
  });
  await pressPdf(page);
  await expect(visibleText(page, 'PDF wird erstellt…', true)).toBeVisible();
  await page.keyboard.press('Tab');
  const close = pdfDialog(page).getByRole('button', { name: 'Schließen', exact: true });
  await expect(close).toBeFocused();
  answer.resolve();
  await expect(openLink(page)).toHaveAttribute('href', /^blob:/);
  await expect(close).toBeFocused();
});
