import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';

test.beforeEach(async ({ page }, testInfo) => {
  assertWorkspaceTestLock();
  const bundle = process.env.WERKFLOW_UI_CONTRACT_BUNDLE;
  if (!bundle) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(`http://localhost/ui-contracts${testInfo.title.includes('ordinary') ? '?ordinary=1' : ''}`);
  await page.evaluate(() => {
    window.uiContractFixture = 'document-links';
    window.documentLinkWrites = [];
  });
  await page.addScriptTag({ path: bundle });
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('The component stylesheet is missing.');
  await page.addStyleTag({ path: css });
  await page.evaluate(() =>
    document.documentElement.classList.toggle('dark', matchMedia('(prefers-color-scheme: dark)').matches),
  );
  if (!testInfo.title.includes('ordinary')) {
    await expect(page.getByRole('dialog')).toBeVisible();
    // Settle any picker opened by the base source when capturing the regression before its fix.
    await page.evaluate(() =>
      window.optionContract.requests.forEach((_, index) => window.optionContract.resolve(index, [])),
    );
  }
});

for (const width of [375, 1280]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`${width} ${colorScheme}`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme });
      test('a filed offer original offers no new link target and keeps its customer link removable', async ({
        page,
      }, testInfo) => {
        const dialog = page.getByRole('dialog', { name: 'Verknüpfungen verwalten' });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Aufträge', exact: true })).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: 'Projekte', exact: true })).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: 'Mitarbeiter', exact: true })).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: 'Anlagen', exact: true })).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => window.optionContract.requests)).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('document-links.png') });
        await dialog.getByRole('button', { name: /Hausverwaltung Lindenhof/ }).click();
        await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
        await expect
          .poll(() => page.evaluate(() => window.documentLinkWrites))
          .toEqual([
            {
              documentId: 'offer-original',
              addJobIds: [],
              addProjectIds: [],
              addClientIds: [],
              addEmployeeIds: [],
              addEquipmentIds: [],
              removeLinkIds: ['existing-client-link'],
            },
          ]);
      });
    });
  }
}

test('an ordinary document keeps every target and retries a failed target read', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Verknüpfungen verwalten' });
  for (const name of ['Aufträge', 'Projekte', 'Kunden', 'Mitarbeiter', 'Anlagen']) {
    await expect(dialog.getByRole('button', { name: new RegExp(`^${name}(?: [0-9]+)?$`) })).toBeVisible();
  }
  await expect
    .poll(() =>
      page.evaluate(() => window.optionContract.requests.filter((request) => request.kind === 'jobs').length),
    )
    .toBe(1);
  await page.evaluate(() =>
    window.optionContract.fail(
      window.optionContract.requests.findIndex((request) => request.kind === 'jobs'),
    ),
  );
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => window.optionContract.requests.filter((request) => request.kind === 'jobs').length),
    )
    .toBe(2);
  await page.evaluate(() =>
    window.optionContract.resolve(
      window.optionContract.requests.findLastIndex((request) => request.kind === 'jobs'),
      [{ value: 'job-1', label: 'Heizung tauschen' }],
    ),
  );
  await dialog.getByRole('button', { name: /Heizung tauschen/ }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.documentLinkWrites[0]?.addJobIds)).toEqual(['job-1']);
});
