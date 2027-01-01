import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

// Four digits need no 1,234 drawn rows, which take longer than a test may: that case mounts the heading
// with its count and two submissions. The others stand in the whole panel.
for (const { width, submissions, fixture = 'approvals', held = submissions } of [
  { width: 320, submissions: 1 },
  { width: 352, submissions: 123 },
  { width: 375, submissions: 1 },
  { width: 375, submissions: 2 },
  { width: 375, submissions: 123 },
  { width: 375, submissions: 1234, fixture: 'time-approval-count', held: 2 },
  { width: 1280, submissions: 2 },
]) {
  test(`the padded heading at ${width} px keeps its height and keyboard actions with ${submissions} pending`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((count) => {
      window.holdApprovalDownloads = [];
      window.submissionCount = count;
    }, submissions);
    await openContractFixture(page, fixture, {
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
        const counter = heading.nextElementSibling;
        const notes = row.nextElementSibling;
        const action = row.lastElementChild?.firstElementChild;
        if (!counter || !notes || !action) throw new Error('Missing count, explanation or action');
        const { top, bottom, height } = row.getBoundingClientRect();
        const titleBox = heading.getBoundingClientRect();
        const actionBox = action.getBoundingClientRect();
        return {
          height,
          titleOffset: titleBox.top - top,
          countGap: counter.getBoundingClientRect().left - titleBox.right,
          below: notes.getBoundingClientRect().top - bottom,
          actionWidth: actionBox.width,
          actionHeight: actionBox.height,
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
    }, held);
    const panel = main.getByTestId('pending-approvals-panel');
    await expect(panel).toHaveAttribute('data-loaded', 'true');
    const refresh = panel.getByRole('button', { name: 'Anträge aktualisieren' });
    const bulk = panel.getByRole('button', { name: 'Alle genehmigen' });
    await expect(refresh).toBeEnabled();
    await expect(panel.getByText(String(submissions), { exact: true })).toBeVisible();
    expect(await measure()).toEqual(loading);
    expect(loading.overflow).toBe(0);
    expect(loading.countGap).toBe(10);
    expect(loading.below).toBe(10);
    const phone = width < 768;
    expect(loading.actionHeight).toBe(phone ? 44 : 30);
    const target = await refresh.boundingBox();
    expect(target?.height).toBe(phone ? 44 : 36);
    expect(target?.width).toBe(phone ? 44 : 36);
    if (width >= 375) expect(loading.height).toBe(target?.height);
    if (submissions === 1) {
      await expect(bulk).toHaveCount(0);
      await refresh.focus();
    } else {
      await expect(bulk).toHaveCSS('font-size', phone ? '14px' : '13px');
      await expect(bulk).toHaveCSS('padding-inline-start', '10px');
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
