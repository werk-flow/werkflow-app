import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const { width, submissions } of [
  { width: 320, submissions: 1 },
  { width: 352, submissions: 123 },
  { width: 375, submissions: 1 },
  { width: 375, submissions: 2 },
  { width: 375, submissions: 123 },
  { width: 375, submissions: 1234 },
]) {
  test(`the padded heading at ${width} px keeps its height and keyboard actions with ${submissions} pending`, async ({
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
    const measure = () =>
      title.evaluate((heading) => {
        const row = heading.parentElement;
        if (!row) throw new Error('Missing submission heading');
        const { top, height } = row.getBoundingClientRect();
        return {
          height,
          titleOffset: heading.getBoundingClientRect().top - top,
          overflow: row.scrollWidth - row.clientWidth,
        };
      });
    const loading = await measure();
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
    expect(await measure()).toEqual(loading);
    expect(loading.overflow).toBe(0);
    const target = await refresh.boundingBox();
    expect(target?.height).toBe(44);
    expect(target?.width).toBe(44);
    if (width === 375) expect(loading.height).toBe(target?.height);
    if (submissions === 1) {
      await expect(bulk).toHaveCount(0);
      await refresh.focus();
    } else {
      await bulk.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('alertdialog', { name: 'Alle Zeiteinträge genehmigen?', exact: true });
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(bulk).toBeFocused();
      await page.keyboard.press('Tab');
    }
    await expect(refresh).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.uiContractTimeApprovals.sessionReads)).toBe(2);
  });
}
