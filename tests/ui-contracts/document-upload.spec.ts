import { expect, test, type Page, type Route } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

// Each storage PUT carries `/<document id>/<file name>`; the spec answers it.
type StorageAnswer = (fileName: string, attempt: number, route: Route) => Promise<void>;

const saved: StorageAnswer = (_fileName, _attempt, route) => route.fulfill({ status: 200, body: '' });

async function openUploadDialog(
  page: Page,
  {
    answer = saved,
    loseFinalizeAnswer = [],
    failFinalize = [],
    fixture = 'document-upload',
    files = [],
  }: {
    answer?: StorageAnswer;
    loseFinalizeAnswer?: string[];
    failFinalize?: string[];
    fixture?: 'document-upload' | 'document-version-upload' | 'job-files' | 'office-files' | 'project-files';
    files?: string[];
  },
): Promise<Map<string, number>> {
  assertWorkspaceTestLock();
  const puts = new Map<string, number>();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.route('http://localhost/storage/**', async (route) => {
    const fileName = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1) ?? '');
    const attempt = (puts.get(fileName) ?? 0) + 1;
    puts.set(fileName, attempt);
    await answer(fileName, attempt, route);
  });
  await page.goto('http://localhost/ui-contracts');
  await page.evaluate(
    ({ fixtureName, fileNames, ...failures }) => {
      window.uiContractFixture = fixtureName;
      window.uiContractFiles = fileNames;
      window.uiContractDocumentUpload = {
        ...failures,
        filed: false,
        tickets: [],
        registered: [],
        completions: [],
        versions: [
          {
            versionNumber: 1,
            uploadId: 'contract-first-upload',
            storagePath: 'contract-organization/contract-versioned/v1/angebot.pdf',
          },
        ],
      };
    },
    { loseFinalizeAnswer, failFinalize, fixtureName: fixture, fileNames: files },
  );
  await loadContractBundle(page);
  return puts;
}

/** The file's name, size, state and reason. */
function fileRow(page: Page, fileName: string) {
  return page.getByRole('dialog').getByText(fileName, { exact: true }).locator('xpath=..');
}

async function registeredFiles(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.uiContractDocumentUpload.registered].sort());
}

test('a file storage refused stays listed with its reason, and the retry sends only that file', async ({
  page,
}) => {
  const puts = await openUploadDialog(page, {
    answer: (fileName, attempt, route) =>
      fileName === 'aufmass.pdf' && attempt === 1
        ? route.fulfill({ status: 503, body: '' })
        : route.fulfill({ status: 200, body: '' }),
  });

  await expect(fileRow(page, 'aufmass.pdf')).toContainText('Der Speicher hat die Datei nicht angenommen.');
  await expect(fileRow(page, 'angebot.pdf')).toContainText('Gespeichert');
  await expect(fileRow(page, 'abnahme.pdf')).toContainText('Gespeichert');
  expect(await page.evaluate(() => window.uiContractDocumentUpload.completions)).toEqual([
    { failedCount: 1, uploaded: ['angebot.pdf', 'abnahme.pdf'] },
  ]);

  await page.getByRole('button', { name: 'Erneut versuchen' }).click();

  await expect(page.getByLabel('Upload-Dialog')).toHaveText('geschlossen');
  expect(Object.fromEntries(puts)).toEqual({ 'angebot.pdf': 1, 'aufmass.pdf': 2, 'abnahme.pdf': 1 });
  expect(await registeredFiles(page)).toEqual(['abnahme.pdf', 'angebot.pdf', 'aufmass.pdf']);
  expect(await page.evaluate(() => window.uiContractDocumentUpload.completions.at(-1))).toEqual({
    failedCount: 0,
    uploaded: ['aufmass.pdf'],
  });
});

test('a retry after a lost save answer registers the stored file once without sending it again', async ({
  page,
}) => {
  const puts = await openUploadDialog(page, { loseFinalizeAnswer: ['angebot.pdf'] });

  await expect(fileRow(page, 'angebot.pdf')).toContainText('Die Übertragung wurde unterbrochen.');
  await expect(fileRow(page, 'angebot.pdf')).not.toContainText('Gespeichert');

  await page.getByRole('button', { name: 'Erneut versuchen' }).click();

  await expect(page.getByLabel('Upload-Dialog')).toHaveText('geschlossen');
  expect(puts.get('angebot.pdf')).toBe(1);
  expect(
    await page.evaluate(() =>
      window.uiContractDocumentUpload.tickets.filter((name) => name === 'angebot.pdf'),
    ),
  ).toEqual(['angebot.pdf']);
  expect(await registeredFiles(page)).toEqual(['abnahme.pdf', 'angebot.pdf', 'aufmass.pdf']);
});

test('closing a running upload warns that unfinished files are lost, and leaving the page asks first', async ({
  page,
}) => {
  // The first file's transfer never ends, so the upload stays running.
  await openUploadDialog(page, { answer: () => new Promise<void>(() => undefined) });
  const dialog = page.getByRole('dialog', { name: 'Dateien hochladen' });
  await expect(fileRow(page, 'angebot.pdf')).toContainText('0 %');

  const leaveIsHeld = () =>
    page.evaluate(() => {
      const leave = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(leave);
      return leave.defaultPrevented;
    });
  expect(await leaveIsHeld()).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toContainText('Dateien, die noch nicht hochgeladen sind, gehen verloren.');
  await expect(dialog.getByRole('button', { name: 'Weiter hochladen' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Weiter hochladen' }).click();
  await expect(dialog).not.toContainText('gehen verloren');

  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await dialog.getByRole('button', { name: 'Trotzdem abbrechen' }).click();

  await expect(page.getByLabel('Upload-Dialog')).toHaveText('geschlossen');
  await expect
    .poll(() => page.evaluate(() => window.uiContractDocumentUpload.completions))
    .toEqual([{ failedCount: 3, uploaded: [] }]);
  expect(await registeredFiles(page)).toEqual([]);
  expect(await leaveIsHeld()).toBe(false);
});

test('a cancel request ends with its run, so a retry runs without the loss warning', async ({ page }) => {
  let failHeldTransfer = () => undefined;
  await openUploadDialog(page, {
    // The first transfer of the first file fails on demand; its retry never ends.
    answer: (fileName, attempt, route) =>
      fileName !== 'angebot.pdf'
        ? route.fulfill({ status: 200, body: '' })
        : new Promise<void>((resolve) => {
            if (attempt === 1)
              failHeldTransfer = () => {
                void route.fulfill({ status: 503, body: '' }).then(resolve);
              };
          }),
  });
  const dialog = page.getByRole('dialog', { name: 'Dateien hochladen' });
  await expect(fileRow(page, 'angebot.pdf')).toContainText('0 %');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog.getByRole('button', { name: 'Trotzdem abbrechen' })).toBeVisible();

  failHeldTransfer();
  await expect(fileRow(page, 'angebot.pdf')).toContainText('Der Speicher hat die Datei nicht angenommen.');
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();

  await expect(fileRow(page, 'angebot.pdf')).toContainText('0 %');
  await expect(dialog.getByRole('button', { name: 'Abbrechen', exact: true })).toBeVisible();
  await expect(dialog).not.toContainText('gehen verloren');
});

test('„Foto“ opens the camera, a cancelled choice changes nothing, and other files keep their own button', async ({
  page,
}) => {
  await openUploadDialog(page, { fixture: 'job-files' });
  const photos = page.getByRole('region', { name: 'Fotos' });
  const documents = page.getByRole('region', { name: 'Dokumente', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Dateien hochladen' });
  const press = async (name: 'Foto' | 'Hochladen') => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name, exact: true }).click();
    return chooser;
  };

  const camera = await press('Foto');
  expect(await camera.element().getAttribute('capture')).toBe('environment');
  expect(await camera.element().getAttribute('accept')).toBe('image/*');
  // A cancelled camera hands back no file.
  await camera.setFiles([]);
  await expect(photos).toContainText('Noch keine Fotos vorhanden.');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractDocumentUpload.tickets)).toEqual([]);

  await (
    await press('Foto')
  ).setFiles({ name: 'Heizkörper vorher.png', mimeType: 'image/png', buffer: Buffer.from('Foto') });
  await expect(photos.getByRole('button', { name: /^Heizkörper vorher\.png, / })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  // The control forgets its last file, or the browser would not report the same one a second time.
  await expect(page.getByTestId('job-photo-input')).toHaveValue('');

  const files = await press('Hochladen');
  expect(files.isMultiple()).toBe(true);
  expect(await files.element().getAttribute('capture')).toBeNull();
  await files.setFiles([
    { name: 'angebot.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Angebot') },
    { name: 'aufmass.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Aufmaß') },
  ]);
  await expect(documents.getByRole('button', { name: /^(?:angebot|aufmass)\.pdf/ })).toHaveCount(2);
  await expect(photos.getByRole('listitem')).toHaveCount(1);
});

test("a photo tile leaves out the phone's file ending and nothing else of the name", async ({ page }) => {
  await openUploadDialog(page, {
    fixture: 'job-files',
    files: ['Bad 1.01', 'Bad 1.02', 'Bad 1.03.jpg', 'Haus Nr.12.HEIC', '.jpg'],
  });
  await expect(page.getByRole('region', { name: 'Fotos' }).getByRole('listitem')).toHaveText([
    'Bad 1.01',
    'Bad 1.02',
    'Bad 1.03',
    'Haus Nr.12',
    '.jpg',
  ]);
});

test('closing the viewer of a photo another person deleted focuses the next photo, then the heading', async ({
  page,
}) => {
  await openUploadDialog(page, { fixture: 'job-files', files: ['Bad.jpg', 'Keller.jpg', 'Plan.pdf'] });
  const photos = page.getByRole('region', { name: 'Fotos' });
  const viewer = page.getByRole('dialog');
  for (const [name, next] of [
    ['Keller', photos.getByRole('button', { name: /^Bad/ })],
    ['Bad', photos.getByRole('heading', { name: 'Fotos' })],
  ] as const) {
    await photos.getByRole('button', { name: new RegExp(`^${name}`) }).press('Enter');
    await expect(viewer).toBeVisible();
    await page.evaluate((file) => window.uiContractLoseFile(file), `${name}.jpg`);
    await expect(
      photos.getByRole('button', { name: new RegExp(`^${name}`), includeHidden: true }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(next).toBeFocused();
  }
});

test('deleting a file focuses the next row, then the heading of the empty list', async ({ page }) => {
  await openUploadDialog(page, { fixture: 'office-files', files: ['Angebot.pdf', 'Plan.pdf'] });
  const region = page.getByRole('region', { name: 'Dokumente & Bilder' });
  for (const [name, next] of [
    ['Angebot', region.getByRole('button', { name: /^Plan/ })],
    ['Plan', region.getByRole('heading', { name: 'Dokumente & Bilder' })],
  ] as const) {
    const row = region.locator('[data-slot="list-row"]').filter({ hasText: name });
    await row.getByRole('button', { name: 'Dateiaktionen öffnen' }).press('Enter');
    await page.getByRole('menuitem', { name: 'In Papierkorb verschieben' }).press('Enter');
    await page.getByRole('button', { name: 'In Papierkorb verschieben' }).press('Enter');
    await expect(region.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(0);
    await expect(next).toBeFocused();
  }
});

test("deleting a file of a project's job stays in that job when the project links the next file too", async ({
  page,
}) => {
  await openUploadDialog(page, { fixture: 'project-files', files: ['Angebot.pdf', 'Plan.pdf'] });
  const rows = page.getByRole('region', { name: 'Dokumente & Bilder' }).locator('[data-slot="list-row"]');
  await page.getByRole('button', { name: /^Bad erneuern/ }).click();
  const plans = rows.filter({ hasText: 'Plan.pdf' });
  await expect(plans).toHaveCount(2);
  const row = rows.filter({ hasText: 'Angebot.pdf' });
  await row.getByRole('button', { name: 'Dateiaktionen öffnen' }).press('Enter');
  await page.getByRole('menuitem', { name: 'In Papierkorb verschieben' }).press('Enter');
  await page.getByRole('button', { name: 'In Papierkorb verschieben' }).press('Enter');
  await expect(row).toHaveCount(0);
  // The project's own list comes first on the page, the job's group after it.
  await expect
    .poll(() =>
      plans.evaluateAll((elements) => elements.map((plan) => plan.contains(document.activeElement))),
    )
    .toEqual([false, true]);
});

test('Tab goes on from the place of a focused photo that another person deleted', async ({ page }) => {
  await openUploadDialog(page, { fixture: 'job-files', files: ['Bad.jpg', 'Keller.jpg', 'Dach.jpg'] });
  const photos = page.getByRole('region', { name: 'Fotos' });
  await photos.getByRole('button', { name: /^Keller/ }).focus();
  await page.evaluate(() => window.uiContractLoseFile('Keller.jpg'));
  await expect(photos.getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Tab');
  await expect(photos.getByRole('button', { name: /^Dach/ })).toBeFocused();
});

/** Another person's version 2 of the versioned document, under the same file name as ours. */
const COLLEAGUE_VERSION = {
  versionNumber: 2,
  uploadId: 'contract-colleague-upload',
  storagePath: 'contract-organization/contract-versioned/v2/angebot-v2.pdf',
};

/** Uploads a new version of the versioned document, then retries with the first try's stored bytes. */
async function uploadVersionTwice(page: Page, beforeRetry: 'nothing' | 'another person saves a version') {
  return page.evaluate(
    async ({ between, colleagueVersion }) => {
      const file = new File(['Version 2'], 'angebot-v2.pdf', { type: 'application/pdf' });
      const documentId = 'contract-versioned';
      const first = await window.uiContractUploadVersion({ documentId, file, transferred: null });
      if (first.status !== 'failed') throw new Error('expected the first try to fail');
      if (between === 'another person saves a version') {
        window.uiContractDocumentUpload.versions.push(colleagueVersion);
      }
      const retry = await window.uiContractUploadVersion({
        documentId,
        file,
        transferred: first.transferred,
      });
      return {
        first: first.reason,
        retry: retry.status === 'failed' ? retry.reason : retry.status,
        versions: window.uiContractDocumentUpload.versions.map((version) => version.storagePath),
      };
    },
    { between: beforeRetry, colleagueVersion: COLLEAGUE_VERSION },
  );
}

test('a version retry after a lost save answer reports its own saved version as saved', async ({ page }) => {
  const puts = await openUploadDialog(page, { loseFinalizeAnswer: ['angebot-v2.pdf'] });

  expect(await uploadVersionTwice(page, 'nothing')).toEqual({
    first: 'interrupted',
    retry: 'saved',
    versions: [
      'contract-organization/contract-versioned/v1/angebot.pdf',
      'contract-organization/contract-versioned/v2/angebot-v2.pdf',
    ],
  });
  expect(puts.get('angebot-v2.pdf')).toBe(1);
});

test('a version retry after another person saved the same file name never reports it saved', async ({
  page,
}) => {
  await openUploadDialog(page, { failFinalize: ['angebot-v2.pdf'] });

  expect(await uploadVersionTwice(page, 'another person saves a version')).toEqual({
    first: 'not_saved',
    retry: 'version_conflict',
    versions: [
      'contract-organization/contract-versioned/v1/angebot.pdf',
      'contract-organization/contract-versioned/v2/angebot-v2.pdf',
    ],
  });
});

test('a first version upload after another person saved a version is a conflict', async ({ page }) => {
  const puts = await openUploadDialog(page, {
    // Another person saves version 2 while our version's bytes are on their way.
    answer: async (fileName, _attempt, route) => {
      if (fileName === 'angebot-v2.pdf') {
        await page.evaluate((colleagueVersion) => {
          window.uiContractDocumentUpload.versions.push(colleagueVersion);
        }, COLLEAGUE_VERSION);
      }
      await route.fulfill({ status: 200, body: '' });
    },
  });

  const outcome = await page.evaluate(async () => {
    const file = new File(['Version 2'], 'angebot-v2.pdf', { type: 'application/pdf' });
    const result = await window.uiContractUploadVersion({
      documentId: 'contract-versioned',
      file,
      transferred: null,
    });
    return result.status === 'failed' ? result.reason : result.status;
  });

  expect(outcome).toBe('version_conflict');
  expect(puts.get('angebot-v2.pdf')).toBe(1);
});

test('a version upload whose document was filed meanwhile names the filing and offers no retry', async ({
  page,
}) => {
  const puts = await openUploadDialog(page, {
    fixture: 'document-version-upload',
    // Another manager files the document while our version's bytes are on their way.
    answer: async (_fileName, _attempt, route) => {
      await page.evaluate(() => {
        window.uiContractDocumentUpload.filed = true;
      });
      await route.fulfill({ status: 200, body: '' });
    },
  });
  const dialog = page.getByRole('dialog', { name: 'Neue Version hochladen' });

  await expect(fileRow(page, 'angebot-v2.pdf')).toContainText(
    'Die Datei wurde inzwischen festgeschrieben und nimmt keine neue Version mehr an.',
  );
  // The finished run offers only its two close buttons: the footer's and the dialog's own.
  await expect(dialog.getByRole('button')).toHaveText(['Schließen', 'Schließen']);
  await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
  expect(puts.get('angebot-v2.pdf')).toBe(1);
  expect(await page.evaluate(() => window.uiContractDocumentUpload.versions.length)).toBe(1);
});
