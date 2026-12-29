import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const { width, submissions } of [
  { width: 320, submissions: 1 },
  { width: 352, submissions: 123 },
]) {
  test(`the padded phone heading keeps its height and keyboard actions with ${submissions} pending`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      window.holdApprovalDownloads = [];
    });
    await openContractFixture(page, 'approvals', {
      stylesheet: true,
      extraCss: `${appFonts()} main { padding-inline: 1rem; }`,
    });
    const main = page.getByRole('main');
    const title = main.getByText('Zeiteinträge', { exact: true });
    await expect(title).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const height = () => title.evaluate((heading) => heading.parentElement?.getBoundingClientRect().height);
    const loading = await height();
    await page.evaluate((count) => {
      const state = window.uiContractTimeApprovals;
      const first = state.sessions[0];
      if (!first) throw new Error('Missing fixture submission');
      state.changeRequests = [];
      state.sessions = Array.from({ length: count }, (_, index) => ({
        ...first,
        id: `session-${index}`,
        entryIds: [`entry-${index}`],
      }));
      for (const release of window.holdApprovalDownloads ?? []) release();
    }, submissions);
    const panel = main.getByTestId('pending-approvals-panel');
    const refresh = panel.getByRole('button', { name: 'Anträge aktualisieren' });
    const bulk = panel.getByRole('button', { name: 'Alle genehmigen' });
    await expect(refresh).toBeEnabled();
    await expect(panel.getByText(String(submissions), { exact: true })).toBeVisible();
    expect(await height()).toBe(loading);
    if (submissions === 1) {
      await expect(bulk).toHaveCount(0);
      await refresh.focus();
    } else {
      await bulk.focus();
      await page.keyboard.press('Tab');
    }
    await expect(refresh).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(2);
  });
}
