import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

type PdfUrls = { created: string[]; revoked: string[]; held: Array<() => void>; digested: number };

declare global {
  interface Window {
    uiContractPdfUrls: PdfUrls;
  }
}

/**
 * Before the bundle loads: counts every blob: URL created and revoked, holds
 * each SHA-256 digest until the spec releases it, and counts the digests that
 * ended. The reader's steps after a digest are microtasks, so they have run
 * when the next evaluation reads the count.
 */
async function watchPdfUrls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const urls: PdfUrls = { created: [], revoked: [], held: [], digested: 0 };
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (object) => {
      const url = create(object);
      urls.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.revoked.push(url);
      revoke(url);
    };
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    Object.defineProperty(crypto.subtle, 'digest', {
      value: (algorithm: AlgorithmIdentifier, data: BufferSource) =>
        new Promise<ArrayBuffer>((resolve, reject) => {
          urls.held.push(() =>
            digest(algorithm, data).then((bytes) => {
              urls.digested += 1;
              resolve(bytes);
            }, reject),
          );
        }),
    });
    window.uiContractPdfUrls = urls;
  });
  await page.route('http://localhost/api/angebote/vorschau**', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
}

const pdfUrls = (page: Page) =>
  page.evaluate(() => {
    const { created, revoked, held, digested } = window.uiContractPdfUrls;
    return { created: [...created], revoked: [...revoked], held: held.length, digested };
  });
const releaseDigests = (page: Page) =>
  page.evaluate(() => {
    for (const release of window.uiContractPdfUrls.held.splice(0)) release();
  });

// The preview reads the PDF as bytes and shows it through a blob: URL. Closed
// while the bytes' digest is still computed, it allocates no URL that stays;
// closed after the PDF showed, it revokes the one it made.
test('a preview closed during its digest or after it showed leaves no blob URL behind', async ({ page }) => {
  await watchPdfUrls(page);
  await openContractFixture(page, 'offers');
  const preview = page.getByRole('dialog', { name: 'Vorschau ANG-2026-001' });

  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  await expect.poll(async () => (await pdfUrls(page)).held).toBe(1);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await releaseDigests(page);
  // The read ends after the close: whatever it allocated is revoked again.
  await expect.poll(async () => (await pdfUrls(page)).digested).toBe(1);
  const closedEarly = await pdfUrls(page);
  expect(closedEarly.revoked).toEqual(expect.arrayContaining(closedEarly.created));

  await page.getByRole('button', { name: 'Vorschau', exact: true }).click();
  await expect.poll(async () => (await pdfUrls(page)).held).toBe(1);
  await releaseDigests(page);
  await expect(preview.locator('iframe')).toHaveAttribute('src', /^blob:/);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect
    .poll(async () => {
      const { created, revoked } = await pdfUrls(page);
      return created.length > 0 && created.every((url) => revoked.includes(url));
    })
    .toBe(true);
});
