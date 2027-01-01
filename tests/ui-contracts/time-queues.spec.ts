import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const leave of ['pending', 'empty', 'failed']) {
  test(`an empty submission list waits for leave and corrections (leave ${leave})`, async ({ page }) => {
    await page.addInitScript(() => {
      window.holdApprovalDownloads = [];
      window.correctionRead = 'fail';
    });
    await openContractFixture(page, 'approvals', { stylesheet: true });
    const main = page.getByRole('main');
    const empty = main.getByText('Keine ausstehenden Anträge', { exact: true });
    const corrections = main.getByRole('region', { name: 'Zeitkorrekturen prüfen' });
    await expect(corrections.getByRole('alert')).toBeVisible();
    await page.evaluate((leave) => {
      const state = window.uiContractTimeApprovals;
      state.sessions = [];
      state.changeRequests = [];
      state.corrections = [];
      delete window.correctionRead;
      window.failVacationRead = leave === 'failed';
      if (leave !== 'pending') window.uiContractApprovals.pending = [];
      for (const resolve of window.holdApprovalDownloads ?? []) resolve();
    }, leave);
    await expect(main.getByTestId('pending-approvals-panel')).toHaveAttribute('data-loaded', 'true');
    await expect(empty).toHaveCount(0);
    await corrections.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(corrections).toHaveCount(0);
    if (leave === 'pending') {
      await expect(
        main.getByRole('button', { name: 'Urlaubsantrag von Bruno Beispiel genehmigen' }),
      ).toBeVisible();
      await expect(empty).toHaveCount(0);
      await main.getByRole('button', { name: 'Anträge aktualisieren', exact: true }).click();
      await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(2);
      await expect(empty).toHaveCount(0);
      return;
    }
    if (leave === 'failed') {
      const retry = main.getByRole('button', { name: 'Erneut versuchen' });
      await expect(retry).toBeVisible();
      await expect(empty).toHaveCount(0);
      await page.evaluate(() => {
        window.failVacationRead = false;
      });
      await retry.click();
    }
    await expect(empty).toBeVisible();
    expect(await page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(1);
  });
}

test('a submission and a paired deletion show the year and explain what approval confirms', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.holdApprovalDownloads = [];
  });
  await openContractFixture(page, 'approvals', { stylesheet: true });
  const main = page.getByRole('main');
  await expect(main.getByText('Zeiteinträge', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const { sessions, changeRequests } = window.uiContractTimeApprovals;
    const change = changeRequests[0];
    const end = sessions[0]?.clockOut;
    if (!change || !end) throw new Error('Missing fixture entries');
    changeRequests[0] = { ...change, changeType: 'delete', pairedEntry: end, pairedEntryId: end.id };
    for (const release of window.holdApprovalDownloads ?? []) release();
  });
  const panel = main.getByTestId('pending-approvals-panel');
  await expect(panel.getByText(/^Do\., 01\.10\.2026 ·/)).toHaveCount(2);
  await expect(panel.getByText(/„Genehmigen“.*die Löschung/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Alle genehmigen' })).toHaveCount(0);
});

for (const width of [375, 1280])
  test(`the submission header and explanation reserve the loaded height at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.holdApprovalDownloads = [];
    });
    await openContractFixture(page, 'approvals', { stylesheet: true, extraCss: appFonts() });
    const main = page.getByRole('main');
    const heading = main.getByText('Zeiteinträge', { exact: true });
    await expect(heading).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    function offset() {
      return heading.evaluate((title) => {
        const row = Array.from(title.closest('main')?.getElementsByTagName('li') ?? []).find(
          (item) => title.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING,
        );
        if (!row) throw new Error('Missing submission row');
        return row.getBoundingClientRect().top - title.getBoundingClientRect().top;
      });
    }
    const loading = await offset();
    await page.evaluate(() => {
      const state = window.uiContractTimeApprovals;
      const first = state.sessions[0];
      if (!first) throw new Error('Missing fixture submission');
      state.sessions.push({ ...first, id: 'second', entryIds: ['second-in'] });
      for (const release of window.holdApprovalDownloads ?? []) release();
    });
    const bulk = main.getByRole('button', { name: 'Alle genehmigen', exact: true });
    await expect(bulk).toBeEnabled();
    expect(Math.abs((await offset()) - loading)).toBeLessThanOrEqual(8);
    // Two sessions and the change request.
    await expect(main.getByTestId('pending-approvals-panel').getByText('3', { exact: true })).toBeVisible();
    // „Alle genehmigen“ includes the second session of the same person and day, so it must stand in the list.
    const second = main.getByTestId('pending-session-second');
    for (const name of ['Bearbeiten', 'Ablehnen', 'Genehmigen'])
      await expect(second.getByRole('button', { name, exact: true })).toBeEnabled();
    await bulk.press('Enter');
    const confirmation = page.getByRole('alertdialog', {
      name: 'Alle Zeiteinträge genehmigen?',
      exact: true,
    });
    await expect(confirmation).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(bulk).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(main.getByRole('button', { name: 'Anträge aktualisieren', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(2);
  });
