import { expect, test, type Page, type Route } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle, openContractFixture } from './open-fixture';

// Each storage PUT carries `/<document id>/<file name>`; the spec answers it.
type StorageAnswer = (fileName: string, attempt: number, route: Route) => Promise<void>;

const saved: StorageAnswer = (_fileName, _attempt, route) => route.fulfill({ status: 200, body: '' });

async function openUploadDialog(
  page: Page,
  {
    answer = saved,
    switchAfterRegistration = '',
    droppedFolder = false,
    loseFinalizeAnswer = [],
    failFinalize = [],
    fixture = 'document-upload',
    files = [],
  }: {
    answer?: StorageAnswer;
    switchAfterRegistration?: string;
    droppedFolder?: boolean;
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
        ticketRequests: [],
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
    {
      droppedFolder,
      switchAfterRegistration,
      loseFinalizeAnswer,
      failFinalize,
      fixtureName: fixture,
      fileNames: files,
    },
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

const organizationChanged =
  'Die Organisation hat gewechselt. Lade die Datei in der ursprünglichen Organisation erneut hoch.';

test('a change of organization between library files refuses the second ticket and stops the batch', async ({
  page,
}) => {
  const puts = await openUploadDialog(page, { switchAfterRegistration: 'angebot.pdf' });
  await expect(fileRow(page, 'angebot.pdf')).toContainText('Gespeichert');
  await expect(fileRow(page, 'aufmass.pdf')).toContainText(organizationChanged);
  await expect(fileRow(page, 'abnahme.pdf')).toContainText(organizationChanged);
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractDocumentUpload)).toMatchObject({
    ticketRequests: ['angebot.pdf', 'aufmass.pdf'],
    tickets: ['angebot.pdf'],
    registered: ['angebot.pdf'],
    completions: [{ failedCount: 2, uploaded: ['angebot.pdf'] }],
  });
  expect(Object.fromEntries(puts)).toEqual({ 'angebot.pdf': 1 });
});

test('a dropped folder after a switch stops before creating it or sending a file', async ({ page }) => {
  const puts = await openUploadDialog(page, { droppedFolder: true, switchAfterRegistration: 'angebot.pdf' });
  await expect(fileRow(page, 'aufmass.pdf')).toContainText(organizationChanged);
  await expect(fileRow(page, 'abnahme.pdf')).toContainText(organizationChanged);
  expect(await page.evaluate(() => window.uiContractDocumentUpload.ticketRequests)).toEqual(['angebot.pdf']);
  expect(Object.fromEntries(puts)).toEqual({ 'angebot.pdf': 1 });
});

test('a switch after a library PUT stops registration and the remaining files', async ({ page }) => {
  const puts = await openUploadDialog(page, {
    answer: async (name, attempt, route) => {
      await page.evaluate(() => {
        window.uiContractDocumentUpload.activeOrganizationId = 'other-organization';
      });
      await saved(name, attempt, route);
    },
  });
  await expect(fileRow(page, 'angebot.pdf')).toContainText(organizationChanged);
  await expect(fileRow(page, 'abnahme.pdf')).toContainText(organizationChanged);
  expect(await registeredFiles(page)).toEqual([]);
  expect(Object.fromEntries(puts)).toEqual({ 'angebot.pdf': 1 });
});

test('a lost library registration answer cannot redirect a retry to another organization', async ({
  page,
}) => {
  const puts = await openUploadDialog(page, { loseFinalizeAnswer: ['angebot.pdf', 'aufmass.pdf'] });
  await expect(fileRow(page, 'angebot.pdf')).toContainText('Die Übertragung wurde unterbrochen.');
  await expect(fileRow(page, 'abnahme.pdf')).toContainText('Gespeichert');
  await page.evaluate(() => {
    window.uiContractDocumentUpload.activeOrganizationId = 'other-organization';
    window.uiContractRenderUploadOrganization('other-organization');
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  for (const name of ['angebot.pdf', 'aufmass.pdf']) {
    await expect(fileRow(page, name)).toContainText(
      'Die Organisation hat gewechselt. Prüfe in der ursprünglichen Organisation, ob die Datei schon gespeichert ist.',
    );
    await expect(fileRow(page, name)).not.toContainText(organizationChanged);
    expect(puts.get(name)).toBe(1);
  }
  expect(await registeredFiles(page)).toEqual(['abnahme.pdf', 'angebot.pdf', 'aufmass.pdf']);
});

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

/** The row checkboxes of the library, by the row's kind and name. */
function rowCheckbox(page: Page, name: 'Ordner Vorlagen' | 'Datei Angebot' | 'Datei Strangschema') {
  return page.getByRole('checkbox', { name: new RegExp(`^${name}.* auswählen$`) });
}

test.describe('the library table', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('a checkbox adds one row, and the head shows a part, then all, then none', async ({ page }) => {
    await openContractFixture(page, 'document-rows', { stylesheet: true });
    const head = page.getByRole('checkbox', { name: /^Alle sichtbaren Einträge/ });
    const folder = rowCheckbox(page, 'Ordner Vorlagen');
    const offer = rowCheckbox(page, 'Datei Angebot');
    await expect(head).not.toBeChecked();
    await folder.click();
    await offer.click();
    await expect(folder).toBeChecked();
    await expect(offer).toBeChecked();
    await expect(head).toHaveAttribute('aria-checked', 'mixed');
    // The row's context menu must not overwrite the state that fills a selected row.
    await expect(page.getByRole('row', { name: /Angebot\.pdf/ })).toHaveAttribute('data-state', 'selected');
    await head.press('Space');
    await expect(rowCheckbox(page, 'Datei Strangschema')).toBeChecked();
    await expect(head).toBeChecked();
    await head.click();
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(page.getByLabel('Geöffnet')).toHaveText('nichts');
  });

  test('a rectangle drawn from below selects the rows it crosses', async ({ page }) => {
    await openContractFixture(page, 'document-rows', { stylesheet: true });
    // The folder is the lowest row: the table sorts by name.
    const box = await page.getByRole('row', { name: /Vorlagen/ }).boundingBox();
    if (!box) throw new Error('The folder row has no box.');
    const rectangle = page.getByRole('main').locator('[data-slot="list-selection-rectangle"]');
    await page.mouse.move(box.x + 200, box.y + box.height + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 320, box.y + box.height / 2, { steps: 4 });
    await expect(rectangle).toBeVisible();
    await page.mouse.up();
    await expect(rectangle).toHaveCount(0);
    await expect(rowCheckbox(page, 'Ordner Vorlagen')).toBeChecked();
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1);
  });

  test('a dragged file names its count at the pointer and lands in the folder under it', async ({ page }) => {
    await openContractFixture(page, 'document-rows', { stylesheet: true });
    const from = await page.getByRole('row', { name: /Angebot\.pdf/ }).boundingBox();
    const folder = page.getByRole('row', { name: /Vorlagen/ });
    await rowCheckbox(page, 'Ordner Vorlagen').click();
    await expect(folder).toHaveAttribute('data-state', 'selected');
    const to = await folder.boundingBox();
    if (!from || !to) throw new Error('The document or folder row has no box.');
    await page.mouse.move(from.x + 400, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 400, to.y + to.height / 2, { steps: 6 });
    await expect(page.getByRole('main').getByText('1 Dokument', { exact: true })).toBeVisible();
    await expect(folder).toHaveCSS('outline-style', 'solid');
    // The pointer is over the folder: neither its hover grey nor its selected fill covers the drop tint.
    await expect(folder).toHaveClass(/bg-primary-text\/15/);
    await expect(folder).not.toHaveClass(/hover:bg-/);
    await expect(folder).not.toHaveAttribute('data-state', 'selected');
    await page.mouse.up();
    await expect(page.getByLabel('Geöffnet')).toHaveText('verschoben: offer');
  });

  for (const { target, role, does } of [
    { target: 'Papierkorb', role: 'button', does: 'gelöscht: offer' },
    { target: 'Dokumente', role: 'link', does: 'verschoben: offer nach Dokumente' },
    { target: 'Vorlagen', role: 'link', does: 'verschoben: offer nach folder' },
  ] as const) {
    test(`a file dragged onto „${target}“ above the table lights it up and lands there`, async ({ page }) => {
      await openContractFixture(page, 'document-drop-targets', { stylesheet: true });
      const from = await page.getByRole('row', { name: /Angebot\.pdf/ }).boundingBox();
      const drop = page.getByRole(role, { name: target, exact: true });
      const to = await drop.boundingBox();
      if (!from || !to) throw new Error('The document row or the drop target has no box.');
      const lit = role === 'button' ? /\bbg-destructive-soft\b/ : /\bborder-primary-text\b/;
      await expect(drop).not.toHaveClass(lit);
      await page.mouse.move(from.x + 400, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
      await expect(drop).toHaveClass(lit);
      await page.mouse.up();
      await expect(page.getByLabel('Abgelegt')).toHaveText(does);
      await expect(drop).not.toHaveClass(lit);
    });
  }

  for (const width of [768, 1280, 1920]) {
    test(`at ${width} px a file shows its link once, and a long name keeps the row menu in the page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openContractFixture(page, 'document-rows', { stylesheet: true });
      // From 768 px the app's sidebar and the library's frame take this much of the width.
      await page.getByRole('main').evaluate((main) => {
        main.style.marginLeft = '264px';
      });
      const row = page.getByRole('row', { name: /Angebot\.pdf/ });
      await expect(row.getByText(/Familie Sommer/).filter({ visible: true })).toHaveCount(1);
      const longName = page.getByRole('row', { name: /Strangschema/ });
      await longName.hover();
      const menu = longName.getByRole('button', { name: /^Dateiaktionen/ });
      await expect(menu).toBeInViewport({ ratio: 1 });
    });
  }
});

test.describe('the library on the phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('a row opens in place from touch and keyboard, and its checkbox only selects', async ({ page }) => {
    await openContractFixture(page, 'document-rows', { stylesheet: true });
    const opened = page.getByLabel('Geöffnet');
    const offer = page.getByRole('link', { name: 'Angebot.pdf', exact: true });
    const checkbox = rowCheckbox(page, 'Datei Angebot');
    await checkbox.tap();
    await expect(checkbox).toBeChecked();
    await expect(opened).toHaveText('nichts');
    await expect(offer).toHaveAttribute('href', /offer/);
    // A new tab cannot open a deleted document by its id.
    await expect(page.getByRole('link', { name: /^Strangschema/ })).toHaveAttribute(
      'href',
      '/dokumente?view=trash',
    );
    await offer.press('Enter');
    await expect(opened).toHaveText('Angebot.pdf');
    await page.getByRole('link', { name: 'Vorlagen', exact: true }).tap();
    await expect(opened).toHaveText('Vorlagen');
    expect(new URL(page.url()).pathname).toBe('/ui-contracts');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  });
});

/** The visible rows of the linked files, by the name each one starts with. */
async function linkedRowNames(page: Page): Promise<string[]> {
  const names = /Neubau|Projektplan|Rohbau|Strangschema|Wartung|Bericht|Familie Sommer|Lea Roth|Pass/;
  const rows = await page.getByRole('row').filter({ hasText: names }).allInnerTexts();
  return rows.map((text) => names.exec(text)?.[0] ?? '');
}

test.describe('the linked files', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('records keep their order, and an open project shows its own files, then its jobs with theirs', async ({
    page,
  }) => {
    await openContractFixture(page, 'document-work-context', { stylesheet: true });
    expect(await linkedRowNames(page)).toEqual(['Neubau', 'Wartung', 'Familie Sommer', 'Lea Roth']);
    const open = page.getByRole('button', { name: 'Projekt aufklappen', exact: true });
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await open.press('Enter');
    await page.getByRole('row', { name: /Familie Sommer/ }).click();
    await expect(page.getByRole('button', { name: 'Kunde zuklappen', exact: true })).toBeVisible();
    // A file with two links stands under both records; a project's job has nothing to open.
    expect(await linkedRowNames(page)).toEqual([
      'Neubau',
      'Projektplan',
      'Rohbau',
      'Strangschema',
      'Wartung',
      'Familie Sommer',
      'Bericht',
      'Lea Roth',
    ]);
    await expect(page.getByRole('row', { name: /Rohbau/ }).getByRole('button')).toHaveCount(0);
    await page.getByRole('button', { name: 'Projekt zuklappen', exact: true }).click();
    await expect(page.getByRole('row', { name: /Projektplan/ })).toHaveCount(0);
    const jobLink = page.getByRole('link', { name: 'Zum Auftrag', exact: true });
    await expect(jobLink).toHaveAttribute('href', '/auftraege/A-Wartung');
    await expect(jobLink).toHaveAttribute('data-automatic-prefetch', 'false');
    // Records in view load nothing ahead; the pointer on a link does.
    expect(await page.evaluate(() => window.sidebarPrefetches)).toEqual([]);
    await jobLink.hover();
    expect(await page.evaluate(() => window.sidebarPrefetches)).toEqual(['/auftraege/A-Wartung']);
  });

  for (const width of [768, 1280, 1920]) {
    test(`at ${width} px a file opens by click and keyboard, and a long name keeps its menu in the page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openContractFixture(page, 'document-work-context', { stylesheet: true });
      // From 768 px the app's sidebar and the library's frame take this much of the width.
      await page.getByRole('main').evaluate((main) => {
        main.style.marginLeft = '264px';
      });
      await page.getByRole('row', { name: /Neubau/ }).click();
      const opened = page.getByLabel('Geöffnet');
      const longName = page.getByRole('row', { name: /Strangschema/ });
      await longName.click();
      await expect(opened).toHaveText(/^Strangschema/);
      await expect(longName.getByRole('button', { name: /^Dateiaktionen/ })).toBeInViewport({ ratio: 1 });
      await page.getByRole('button', { name: 'Projektplan.pdf', exact: true }).press('Enter');
      await expect(opened).toHaveText('Projektplan.pdf');
    });
  }

  test('on the phone a record opens in place from its row, and its file opens', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openContractFixture(page, 'document-work-context', { stylesheet: true });
    const project = page.getByRole('main').getByText('Neubau').filter({ visible: true });
    // Two lines of 24 px: names often differ at their end, but never push the list away.
    expect((await project.boundingBox())?.height).toBe(48);
    const toProject = await page.getByRole('link', { name: 'Zum Projekt', exact: true }).boundingBox();
    expect([toProject?.width, toProject?.height]).toEqual([44, 44]);
    await project.click();
    await expect(page.getByRole('button', { name: 'Projekt zuklappen', exact: true })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.getByRole('link', { name: 'Zum Auftrag', exact: true })).toHaveCount(2);
    await page.getByRole('link', { name: 'Projektplan.pdf', exact: true }).press('Enter');
    await expect(page.getByLabel('Geöffnet')).toHaveText('Projektplan.pdf');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  });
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

test('a failed record refresh keeps the document selection and blocks linking until retry', async ({
  page,
}) => {
  await openUploadDialog(page, { fixture: 'office-files' });
  await page.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorhandenes Dokument verknüpfen' });
  await dialog.getByRole('button', { name: /^Plan.pdf/ }).click();
  const selected = dialog.getByText('1 ausgewählt');
  await expect(selected).toBeVisible();
  await page.evaluate(() => window.uiContractFailFileContext());
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await expect(selected).toBeVisible();
  const attach = dialog.getByRole('button', { name: 'Verknüpfen', exact: true });
  await attach.click();
  await expect(retry).toBeFocused();
  expect(await page.evaluate(() => window.uiContractAttached)).toEqual([]);
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(selected).toBeVisible();
  await attach.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractAttached)).toEqual(['plan']);
});

test('a failed record refresh keeps a failed upload and sends it again only after the retry', async ({
  page,
}) => {
  let failHeldTransfer = (): void => {
    throw new Error('The upload has not started');
  };
  const puts = await openUploadDialog(page, {
    fixture: 'office-files',
    answer: (_fileName, attempt, route) =>
      attempt > 1
        ? route.fulfill({ status: 200, body: '' })
        : new Promise<void>((resolve) => {
            failHeldTransfer = () => {
              void route.fulfill({ status: 503, body: '' }).then(resolve);
            };
          }),
  });
  await page.getByTestId('document-upload-input').setInputFiles({
    name: 'Bericht.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('Bericht'),
  });
  const dialog = page.getByRole('dialog', { name: 'Dateien hochladen' });
  await expect(fileRow(page, 'Bericht.pdf')).toContainText('0 %');
  await page.evaluate(() => window.uiContractFailFileContext());
  failHeldTransfer();
  await expect(fileRow(page, 'Bericht.pdf')).toContainText('Der Speicher hat die Datei nicht angenommen.');
  const notice = dialog.getByText('Die Angaben konnten nicht aktualisiert werden');
  await expect(notice).toBeVisible();
  // The one step is the refresh: it sends nothing by itself.
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(notice).toHaveCount(0);
  await expect(fileRow(page, 'Bericht.pdf')).toContainText('Der Speicher hat die Datei nicht angenommen.');
  expect(puts.get('Bericht.pdf')).toBe(1);
  await retry.click();
  await expect(dialog).toHaveCount(0);
  expect(puts.get('Bericht.pdf')).toBe(2);
});

test('a failed record refresh keeps the new name and saves it only after the retry', async ({ page }) => {
  await openUploadDialog(page, { fixture: 'office-files', files: ['Angebot.pdf'] });
  await page.getByRole('button', { name: 'Dateiaktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Umbenennen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Datei umbenennen' });
  const name = dialog.getByRole('textbox', { name: 'Dateiname' });
  await name.fill('Angebot Bad.pdf');
  await page.evaluate(() => window.uiContractFailFileContext());
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await name.press('Enter');
  await expect(retry).toBeFocused();
  expect(await page.evaluate(() => window.uiContractRenamed)).toEqual([]);
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(name).toHaveValue('Angebot Bad.pdf');
  await dialog.getByRole('button', { name: 'Umbenennen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractRenamed)).toEqual(['Angebot Bad.pdf']);
});

test('a failed record refresh keeps the chosen links and saves them only after the retry', async ({
  page,
}) => {
  await openUploadDialog(page, { fixture: 'office-files', files: ['Angebot.pdf'] });
  await page.evaluate(() => {
    window.documentLinkWrites = [];
  });
  await page.getByRole('button', { name: 'Dateiaktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Verknüpfungen verwalten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Verknüpfungen verwalten' });
  const jobRead = () =>
    page.evaluate(() => window.optionContract.requests.findIndex((request) => request.kind === 'jobs'));
  await expect.poll(jobRead).toBeGreaterThanOrEqual(0);
  await page.evaluate(
    (index) => window.optionContract.resolve(index, [{ value: 'job-1', label: 'Heizung tauschen' }]),
    await jobRead(),
  );
  await dialog.getByRole('button', { name: /Heizung tauschen/ }).click();
  await page.evaluate(() => window.uiContractFailFileContext());
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(retry).toBeFocused();
  expect(await page.evaluate(() => window.documentLinkWrites)).toEqual([]);
  await retry.click();
  await expect(retry).toHaveCount(0);
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.documentLinkWrites.map((write) => write.addJobIds))).toEqual([
    ['job-1'],
  ]);
});

test('a failed record refresh keeps the delete question open and deletes only after the retry', async ({
  page,
}) => {
  await openUploadDialog(page, { fixture: 'office-files', files: ['Angebot.pdf'] });
  const files = page.getByRole('region', { name: 'Dokumente & Bilder' });
  const file = files.getByRole('button', { name: /^Angebot/, includeHidden: true });
  await page.getByRole('button', { name: 'Dateiaktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'In Papierkorb verschieben' }).click();
  const confirm = page.getByRole('button', { name: 'In Papierkorb verschieben' });
  await expect(confirm).toBeEnabled();
  await page.evaluate(() => window.uiContractFailFileContext());
  await expect(confirm).toBeDisabled();
  const retry = page.getByRole('alertdialog').getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractDeleted)).toEqual([]);
  await confirm.click();
  await expect(file).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractDeleted)).toEqual(['Angebot.pdf']);
});

test('a record counts a fresh upload while the server list is still empty', async ({ page }) => {
  await openUploadDialog(page, { fixture: 'office-files' });
  const files = page.getByRole('region', { name: 'Dokumente & Bilder' });
  await files.getByTestId('document-upload-input').setInputFiles({
    name: 'Bericht.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('Bericht'),
  });
  await expect(files.getByRole('button', { name: /^Bericht\.pdf/ })).toBeVisible();
  await expect(files.getByText('1', { exact: true })).toBeVisible();
});

test('a fresh upload that another person unlinks leaves the record with the next read', async ({ page }) => {
  await openUploadDialog(page, { fixture: 'office-files' });
  const files = page.getByRole('region', { name: 'Dokumente & Bilder' });
  await files.getByTestId('document-upload-input').setInputFiles({
    name: 'Bericht.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('Bericht'),
  });
  const file = files.getByRole('button', { name: /^Bericht\.pdf/ });
  await expect(file).toBeVisible();
  await page.evaluate(() => window.uiContractDeliverFile('Bericht.pdf', 'contract-document-1'));
  await expect(files.getByText('1', { exact: true })).toBeVisible();
  await page.evaluate(() => window.uiContractLoseFile('contract-document-1'));
  await expect(file).toHaveCount(0);
  await expect(files.getByText('0', { exact: true })).toBeVisible();
});

test('a file that another person unlinks during its batch stays away when the batch ends', async ({
  page,
}) => {
  const held = Promise.withResolvers<void>();
  await openUploadDialog(page, {
    fixture: 'office-files',
    answer: async (fileName, _attempt, route) => {
      if (fileName === 'Plan.pdf') await held.promise;
      await route.fulfill({ status: 200, body: '' });
    },
  });
  const files = page.getByRole('region', { name: 'Dokumente & Bilder' });
  await files.getByTestId('document-upload-input').setInputFiles(
    ['Bericht.pdf', 'Plan.pdf'].map((name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: Buffer.from(name),
    })),
  );
  await expect
    .poll(() => page.evaluate(() => window.uiContractDocumentUpload.registered))
    .toEqual(['Bericht.pdf']);
  await page.evaluate(() => window.uiContractDeliverFile('Bericht.pdf', 'contract-document-1'));
  await page.evaluate(() => window.uiContractLoseFile('contract-document-1'));
  held.resolve();
  await expect(files.getByRole('button', { name: /^Plan\.pdf/ })).toBeVisible();
  await expect(files.getByRole('button', { name: /^Bericht\.pdf/ })).toHaveCount(0);
  await expect(files.getByText('1', { exact: true })).toBeVisible();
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

test('deleting the only file beside grouped photos focuses the heading', async ({ page }) => {
  await openUploadDialog(page, { fixture: 'office-files', files: ['Plan.pdf', 'Bad.jpg', 'Keller.jpg'] });
  const region = page.getByRole('region', { name: 'Dokumente & Bilder' });
  await expect(region.getByRole('button', { name: /^2 Fotos/ })).toBeVisible();
  const row = region.locator('[data-slot="list-row"]').filter({ hasText: 'Plan.pdf' });
  await row.getByRole('button', { name: 'Dateiaktionen öffnen' }).press('Enter');
  await page.getByRole('menuitem', { name: 'In Papierkorb verschieben' }).press('Enter');
  await page.getByRole('button', { name: 'In Papierkorb verschieben' }).press('Enter');
  await expect(row).toHaveCount(0);
  await expect(region.getByRole('heading', { name: 'Dokumente & Bilder' })).toBeFocused();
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
