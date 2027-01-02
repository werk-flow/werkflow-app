import { expect, test, type Page } from '@playwright/test';
import { REVIEW_FAILURES } from '@/components/settings/ki-organization-memory-copy';
import { ORGANIZATION_MEMORY_LINK } from '@/components/settings/settings-card-texts';
import { ORGANIZATION_MEMORY_PATH } from '@/lib/ai/memory/note';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openKnowledge(page: Page) {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date('2026-12-28T08:00:00Z'));
  await page.addInitScript((path) => {
    window.sidebarFitRole = 'buero';
    window.sidebarSettings = 'section';
    if (location.pathname === '/ui-contracts') history.replaceState(null, '', path);
  }, ORGANIZATION_MEMORY_PATH);
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading: ORGANIZATION_MEMORY_LINK,
    extraCss: appFonts(),
  });
  await page.evaluate(() => document.fonts.ready);
}

const note = (page: Page) => page.getByRole('textbox', { name: 'Über den Betrieb', exact: true });
const save = (page: Page) =>
  page
    .getByRole('form', { name: 'Über den Betrieb', exact: true })
    .getByRole('button', { name: 'Speichern', exact: true });

test('the knowledge page and the organization lead to each other, and a failed membership read offers its retry', async ({
  page,
}) => {
  await openKnowledge(page);
  const main = page.getByRole('main');
  const title = main.getByRole('heading', { level: 1 });
  await main.getByRole('link', { name: 'Zurück zu Organisation', exact: true }).click();
  await expect(title).toHaveText('Organisation');
  await page.evaluate(() => window.sidebarSettingsLoaded?.());
  await main.getByRole('link', { name: ORGANIZATION_MEMORY_LINK, exact: true }).click();
  await expect(title).toHaveText(ORGANIZATION_MEMORY_LINK);
  await page.evaluate(() => {
    window.sidebarSettingsFailed = true;
    window.sidebarSettingsLoaded?.();
  });
  await expect(main.getByRole('textbox')).toHaveCount(0);
  await expect(title).toHaveText(ORGANIZATION_MEMORY_LINK);
  await expect(main.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeEnabled();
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
  await expect(rules.getByText('Entfällt: Notfälle zuerst einplanen.', { exact: true })).toBeVisible();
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

test('two changes to one document each wait for their own decision', async ({ page }) => {
  await openKnowledge(page);
  await page.evaluate(() => {
    const read = window.knowledgeRead;
    window.knowledgeRead = {
      ...read,
      proposals: [
        ...read.proposals,
        {
          id: 'three',
          document: 'regeln',
          alt: 'Preise vor dem Versand prüfen.',
          neu: 'Preise zu zweit prüfen.',
          expiresAt: '2027-01-07T15:00:00Z',
        },
      ],
    };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const rules = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Übernehmen', exact: true }), hasText: 'Regeln' });
  await expect(rules).toHaveCount(2);
  await expect(rules.getByText('Entfällt: Notfälle zuerst einplanen.', { exact: true })).toBeVisible();
  const second = rules.filter({ hasText: 'Preise zu zweit prüfen.' });
  await expect(second.getByText('Entfällt: Preise vor dem Versand prüfen.', { exact: true })).toBeVisible();
  await expect(second.getByText('Neu: Preise zu zweit prüfen.', { exact: true })).toBeVisible();
  await second.getByRole('button', { name: 'Ablehnen', exact: true }).click();
  await expectHeldWrite(page, 'review-proposal');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input))).toEqual([
    { organizationId: 'org-a', proposalId: 'three', approve: false },
  ]);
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
