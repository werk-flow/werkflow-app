import { expect, test, type Page } from '@playwright/test';
import { REVIEW_FAILURES } from '@/components/settings/ki-organization-memory-copy';
import { ORGANIZATION_MEMORY_LINK } from '@/components/settings/settings-card-texts';
import { ORGANIZATION_MEMORY_PATH } from '@/lib/ai/memory/note';
import { filledPrimaryActions } from '@/lib/testing/primary-actions';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { readSkeletonGeometry, startSkeletonGeometry } from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openKnowledge(page: Page, width = 375, parent = false) {
  await page.setViewportSize({ width, height: 812 });
  await page.clock.setFixedTime(new Date('2026-12-28T08:00:00Z'));
  await page.addInitScript(
    (path) => {
      window.sidebarFitRole = 'buero';
      window.sidebarSettings = 'section';
      if (location.pathname === '/ui-contracts') history.replaceState(null, '', path);
    },
    parent ? '/einstellungen/organisation' : ORGANIZATION_MEMORY_PATH,
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading: parent ? 'Allgemeine Angaben' : ORGANIZATION_MEMORY_LINK,
    extraCss: appFonts(),
  });
  await page.evaluate(() => document.fonts.ready);
}

const note = (page: Page) => page.getByRole('textbox', { name: 'Über den Betrieb', exact: true });
const save = (page: Page) =>
  page
    .getByRole('form', { name: 'Über den Betrieb', exact: true })
    .getByRole('button', { name: 'Speichern', exact: true });

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the organization knowledge loading frame holds both editors and the proposal rows at ${width} px`, async ({
    page,
  }) => {
    await openKnowledge(page, width, true);
    await page.getByRole('link', { name: ORGANIZATION_MEMORY_LINK, exact: true }).click();
    await expect(page.getByRole('heading', { name: ORGANIZATION_MEMORY_LINK, exact: true })).toBeVisible();
    await startSkeletonGeometry(page);
    const loading = await readSkeletonGeometry(page);
    expect(Object.keys(loading.skeletons).length).toBeGreaterThan(0);
    await page.evaluate(() => window.sidebarSettingsLoaded?.());
    await expect(note(page)).toBeEditable();
    const ready = await readSkeletonGeometry(page);
    expect(frameBreaches(loading, ready)).toEqual([]);
    expect((await page.evaluate(filledPrimaryActions, null))[0]?.actions).toEqual([]);
    await page.getByRole('link', { name: 'Zurück zu Organisation', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Organisation', exact: true })).toBeVisible();
  });
}

test('a failed membership read keeps the knowledge heading, scope and way back without editors', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.sidebarSettingsFailed = true;
  });
  await openKnowledge(page);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toHaveText(ORGANIZATION_MEMORY_LINK);
  await expect(main.getByText('Gilt für Musterbetrieb Haustechnik GmbH', { exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Zurück zu Organisation', exact: true })).toHaveAttribute(
    'href',
    '/einstellungen/organisation',
  );
  await expect(main.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeEnabled();
  await expect(main.getByRole('textbox')).toHaveCount(0);
});

test('a refused approval stays at its proposal, leaving the other decision and the draft intact', async ({
  page,
}) => {
  await openKnowledge(page);
  await note(page).fill('Unser Entwurf');
  const rows = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Übernehmen', exact: true }) });
  const business = rows.filter({ hasText: 'Über den Betrieb' });
  const rules = rows.filter({ hasText: 'Regeln' });
  const accept = business.getByRole('button', { name: 'Übernehmen', exact: true });
  const decline = business.getByRole('button', { name: 'Ablehnen', exact: true });
  await accept.click();
  await expectHeldWrite(page, 'review-proposal');
  await expect(accept).toHaveAttribute('aria-busy', 'true');
  await expect(decline).toBeDisabled();
  await expect(rules.getByRole('button', { name: 'Ablehnen', exact: true })).toBeEnabled();
  await answerHeldWrite(page, 'ai_disabled');
  await expect(business.getByRole('alert')).toHaveText(REVIEW_FAILURES.ai_disabled);
  await expect(rules.getByRole('alert')).toHaveCount(0);
  await decline.click();
  await expectHeldWrite(page, 'review-proposal', 'review-proposal');
  await answerHeldWrite(page, null);
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole('alert')).toHaveCount(0);
  await expect(note(page)).toHaveValue('Unser Entwurf');
});

test('a refusal stays visible if a refresh removed its pending proposal', async ({ page }) => {
  await openKnowledge(page);
  const main = page.getByRole('main');
  const business = main.getByRole('listitem').filter({ hasText: 'Über den Betrieb' });
  await business.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expectHeldWrite(page, 'review-proposal');
  await page.evaluate(() => {
    const read = window.knowledgeRead;
    window.knowledgeRead = {
      ...read,
      proposals: read.proposals.filter((item) => item.document !== 'betrieb'),
    };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(business).toHaveCount(0);
  await answerHeldWrite(page, 'proposal_gone');
  await expect(main.getByRole('alert')).toHaveText(REVIEW_FAILURES.proposal_gone);
  await expect(main.getByRole('listitem').getByRole('alert')).toHaveCount(0);
});

test('a save validates the byte cap and keeps later edits through a failed refresh', async ({ page }) => {
  await openKnowledge(page);
  const business = note(page);
  await business.fill('ä'.repeat(1001));
  await save(page).click();
  await expect(business).toBeFocused();
  await expect(business).toHaveAttribute('aria-invalid', 'true');
  await business.fill('Kundendienst');
  await save(page).click();
  await expectHeldWrite(page, 'save-document');
  await expect(save(page)).toHaveAttribute('aria-busy', 'true');
  await business.fill('Kundendienst und Wartung');
  await answerHeldWrite(page, null);
  await expect(save(page)).toBeEnabled();
  await expect(business).toHaveValue('Kundendienst und Wartung');
  await page.evaluate(() => {
    window.failKnowledgeRead = true;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeVisible();
  await expect(business).toHaveValue('Kundendienst und Wartung');
  await business.focus();
  await expect(business).not.toBeFocused();
  await page.evaluate(() => {
    window.failKnowledgeRead = false;
  });
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(business).toHaveValue('Kundendienst und Wartung');
  await business.focus();
  await expect(business).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input))).toEqual([
    { organizationId: 'org-a', document: 'betrieb', expectedVersion: 0, content: 'Kundendienst' },
  ]);
});

test('restoring a version keeps both drafts until the saved text is requested', async ({ page }) => {
  await openKnowledge(page);
  const business = note(page);
  const rules = page.getByRole('textbox', { name: 'Regeln', exact: true });
  await business.fill('Kundendienst und Wartung');
  await rules.fill('Meine Regeln');
  await page.getByRole('button', { name: 'Zurückholen', exact: true }).click();
  await expectHeldWrite(page, 'save-document');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input))).toEqual([
    { organizationId: 'org-a', document: 'regeln', expectedVersion: 2, restoreVersion: 1 },
  ]);
  await answerHeldWrite(page, null);
  await expect(rules).toHaveValue('Meine Regeln');
  await page.getByRole('button', { name: 'Gespeicherte Fassung laden', exact: true }).click();
  await expect(rules).toHaveValue('Notfälle zuerst einplanen.');
  await expect(business).toHaveValue('Kundendienst und Wartung');
});
