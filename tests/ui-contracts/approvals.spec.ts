import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle, openContractFixture } from './open-fixture';

// An approval card leaves with the click. Until the server answers, nothing
// claims success: the confirmation appears only after the accepted write, and
// a refusal brings the card back with the reason.
test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  const fixtureUrl = 'http://localhost/ui-contracts';
  await page.route(fixtureUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(fixtureUrl);
  await page.evaluate(() => {
    window.uiContractFixture = 'approvals';
  });
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Komponentenverträge' })).toBeVisible();
});

const approveName = 'Urlaubsantrag von Bruno Beispiel genehmigen';
const confirmation = 'Der Urlaubsantrag von Bruno Beispiel wurde genehmigt.';

test('a refused approval brings the card back with the reason and never confirms', async ({ page }) => {
  const approve = page.getByRole('button', { name: approveName, exact: true });
  await approve.click();
  await expect(approve).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.evaluate(() => window.uiContractApprovals.answer?.('not_responsible'));
  await expect(approve).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveText(
    'Du bist für diese Urlaubsfreigabe nicht mehr verantwortlich. Die Ansicht wurde aktualisiert.',
  );
  expect(await page.evaluate(() => window.uiContractApprovals.decisions)).toBe(0);
});

test('the success banner appears only after the server accepted the approval', async ({ page }) => {
  const approve = page.getByRole('button', { name: approveName, exact: true });
  await approve.click();
  await expect(approve).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.evaluate(() => window.uiContractApprovals.answer?.(null));
  await expect(page.getByRole('alert')).toContainText(confirmation);
  await expect(approve).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractApprovals.decisions)).toBe(1);

  // The office sees the visits the approved vacation takes the person away from, until it closes them.
  const affected = page.getByRole('region', { name: 'Betroffene Termine' });
  await expect(affected.getByRole('listitem')).toHaveText([/Einsatz gesendet/, /Einsatz nicht gesendet/]);
  await page.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(affected).toHaveCount(0);
});

const OFFICE_NOTE_CASES = [
  {
    closedMonths: ['2026-06-01'],
    note: 'Hinweis: Der Juni 2026 ist bereits abgeschlossen. Zeitkonto und Lohnexport bleiben für diesen Monat unverändert, bis ein Admin ihn wieder öffnet.',
  },
  {
    closedMonths: ['2025-12-01', '2026-01-01'],
    note: 'Hinweis: Dezember 2025 und Januar 2026 sind bereits abgeschlossen. Zeitkonto und Lohnexport bleiben für diese Monate unverändert, bis ein Admin sie wieder öffnet.',
  },
  {
    closedMonths: null,
    note: 'Hinweis: Alles ist gespeichert. Nur ob ein abgeschlossener Monat betroffen ist, konnte nicht geprüft werden. Falls ja, bleibt er unverändert, bis ein Admin ihn wieder öffnet.',
  },
  { closedMonths: [], note: null },
  // The approver may not learn of closed months: the field is absent.
  { closedMonths: undefined, note: null },
];

for (const { closedMonths, note } of OFFICE_NOTE_CASES) {
  test(`closed months ${JSON.stringify(closedMonths)} after an approval and its cancellation ${note ? 'stay named until closed' : 'say nothing'}`, async ({
    page,
  }) => {
    await page.evaluate((months) => {
      if (months === undefined) delete window.uiContractApprovals.closedMonths;
      else window.uiContractApprovals.closedMonths = months;
    }, closedMonths);
    await page.getByRole('button', { name: approveName, exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
    await page.evaluate(() => window.uiContractApprovals.answer?.(null));
    await expect(page.getByRole('main').getByText('Urlaub von Bruno Beispiel genehmigt')).toBeVisible();
    const notes = page.getByRole('status').filter({ hasText: 'Hinweis' });
    await expect(notes).toHaveText(note ? [note] : []);

    await page.getByRole('button', { name: 'Genehmigten Urlaub von Bruno Beispiel stornieren' }).click();
    const dialog = page.getByRole('dialog', { name: 'Genehmigten Urlaub stornieren' });
    await dialog.getByRole('textbox', { name: 'Grund' }).fill('Falscher Zeitraum');
    await dialog.getByRole('button', { name: 'Stornieren' }).click();
    await expect(dialog).toHaveCount(0);
    // The approval's visits left with it; only a closed month keeps the cancellation in sight.
    await expect(page.getByRole('main').getByText('Urlaub von Bruno Beispiel genehmigt')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('Urlaub von Bruno Beispiel storniert')).toHaveCount(
      note ? 1 : 0,
    );
    await expect(notes).toHaveText(note ? [note] : []);
    if (note) await page.getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(notes).toHaveCount(0);
    expect(await page.evaluate(() => window.uiContractApprovals.decisions)).toBe(2);
  });
}

test('an approver who became Büro since the page opened still reads the closed month', async ({ page }) => {
  await openContractFixture(page, 'approvals-earlier-role');
  await page.evaluate(() => {
    window.uiContractApprovals.closedMonths = ['2026-06-01'];
  });
  await page.getByRole('button', { name: approveName, exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
  await page.evaluate(() => window.uiContractApprovals.answer?.(null));
  await expect(page.getByRole('status').filter({ hasText: 'Hinweis' })).toHaveText(
    /Der Juni 2026 ist bereits abgeschlossen/,
  );
});

test('an approver without office work reads nothing about closed months or visits', async ({ page }) => {
  await openContractFixture(page, 'approvals-earlier-role');
  await page.evaluate(() => {
    delete window.uiContractApprovals.closedMonths;
  });
  await page.getByRole('button', { name: approveName, exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
  await page.evaluate(() => window.uiContractApprovals.answer?.(null));
  await expect(page.getByRole('alert')).toContainText(confirmation);
  await expect(page.getByRole('main').getByText('Urlaub von Bruno Beispiel genehmigt')).toHaveCount(0);
});
