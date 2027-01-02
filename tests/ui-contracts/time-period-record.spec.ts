import { discardDialogEdits } from './dialog-actions';
import { appFonts } from './app-fonts';
import { expect, test } from '@playwright/test';
import { getClosePeriodFailureMessage, getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import { nextStepPanel, answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
const settings = { stylesheet: true, extraCss: 'main{height:850px}' };
test('preparing the open month again shows only the new server calculation', async ({ page }) => {
  await openContractFixture(page, 'period-record', settings);
  const main = page.getByRole('main');
  const results = main.getByRole('region', { name: 'Monatswerte', exact: true });
  const button = main.getByRole('button', { name: 'Periode vorbereiten', exact: true });
  await expect(results).toContainText('161:00 Std.');
  await button.click();
  await expectHeldWrite(page, 'prepare-period');
  await expect(button).toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({ month: '2026-11' });
  await expect(results).not.toContainText('162:00 Std.');
  await answerHeldWrite(page, null);
  await expect(results).toContainText('162:00 Std.');
  await expect(results).not.toContainText('161:00 Std.');
});
test('a blocked close sends nothing and a phone keeps both finding actions in one row', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'period-record', settings);
  const main = page.getByRole('main');
  const close = main.getByRole('button', { name: 'Monat abschließen', exact: true });
  const top = () => close.evaluate((node) => Math.round(node.getBoundingClientRect().top));
  const position = await top();
  await close.click();
  await expect(main.getByRole('alert')).toContainText('Ein blockierender Hinweis');
  // Measure the layout after the button's press transform has returned to rest.
  await close.evaluate(async (button) => {
    await Promise.all(button.getAnimations().map((animation) => animation.finished));
  });
  expect(await top(), 'The blocker turns into an alert in place').toEqual(position);
  const entries = main.getByRole('article', { name: 'Zeit ohne Zuordnung', exact: true });
  await expect(entries.getByText(/· Arbeit ·/)).toHaveCount(3);
  const showAll = entries.getByRole('button', { name: 'Alle anzeigen', exact: true });
  const lastEntry = entries.getByText(/^Di\., 03\.11\.2026 ·/);
  const duration = lastEntry.getByText('1 Std. 15 Min.', { exact: true });
  expect(await duration.evaluate((node) => node.getClientRects().length)).toBe(1);
  const lastBox = await lastEntry.boundingBox();
  const toggleBox = await showAll.boundingBox();
  if (!lastBox || !toggleBox) throw new Error('Missing entry or toggle');
  expect(toggleBox.y - lastBox.y - lastBox.height).toBe(8);
  await showAll.click();
  await expect(entries.getByText(/· Arbeit ·/)).toHaveCount(4);
  const approve = entries.getByRole('button', { name: 'Freigeben', exact: true });
  const reject = entries.getByRole('button', { name: 'Ablehnen', exact: true });
  const first = await approve.boundingBox();
  const second = await reject.boundingBox();
  if (!first || !second) throw new Error('Missing decision');
  expect(first.height).toBeGreaterThanOrEqual(44);
  expect(second.y).toBe(first.y);
  expect(Math.abs(first.width - second.width)).toBeLessThan(1);
  const reason = entries.getByRole('textbox', { name: 'Begründung', exact: true });
  await reason.fill('');
  await reason.press('Tab');
  await expect(approve).toBeFocused();
  await expect(reason).toHaveAccessibleDescription('Gib eine Begründung an.');
  await reason.fill('Geprüft im Büro');
  await expect(reason).not.toHaveAttribute('aria-invalid', 'true');
  await approve.click();
  await expectHeldWrite(page, 'decide-finding');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    periodId: 'saved',
    findingId: 'approve',
    decision: 'approved',
    reason: 'Geprüft im Büro',
  });
  await answerHeldWrite(page, 'decision_failed');
  await expect(entries).toContainText(getTimeAccountFailureMessage('decideFinding', 'decision_failed'));
  await expect(reason).toHaveValue('Geprüft im Büro');
});
for (const role of ['admin', 'office', 'approver'] as const) {
  test(`closed period actions follow the role of ${role}`, async ({ page }) => {
    await openContractFixture(page, `period-record-${role}`, settings);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'November 2026', exact: true })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Monat abschließen', exact: true })).toHaveCount(0);
    await expect(main.getByText('Periodenabschluss', { exact: true })).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Periode vorbereiten', exact: true })).toHaveCount(0);
    if (role === 'approver') {
      await expect(main).toContainText('Für diesen Monat sind keine Werte gespeichert.');
      await expect(main).not.toContainText('Bereite die Periode neu vor.');
    }
    await expect(
      main.getByRole('button', { name: 'Deterministisches ZIP erzeugen', exact: true }),
    ).toHaveCount(role === 'approver' ? 0 : 1);
    if (role === 'admin') {
      await expect(main.getByRole('region', { name: 'Lohnexport', exact: true })).toHaveCount(0);
      await expect(
        nextStepPanel(page).getByRole('button', { name: 'Deterministisches ZIP erzeugen', exact: true }),
      ).toBeVisible();
    }
    const more = main.getByRole('button', { name: 'Weitere Aktionen', exact: true });
    if (role !== 'admin') {
      await expect(more).toHaveCount(0);
      return;
    }
    await more.click();
    await page.getByRole('menuitem', { name: 'Wieder öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Periode wieder öffnen', exact: true });
    const reason = dialog.getByRole('textbox', { name: 'Begründung', exact: true });
    await reason.fill('');
    await reason.press('Tab');
    await expect(reason).not.toBeFocused();
    await expect(reason).toHaveAccessibleDescription(
      getTimeAccountFailureMessage('reopen', 'reason_required'),
    );
    await reason.fill('Korrektur für November');
    await dialog.getByRole('button', { name: 'Wieder öffnen', exact: true }).click();
    await expectHeldWrite(page, 'reopen-period');
    await answerHeldWrite(page, 'reopen_failed');
    await expect(dialog).toContainText(getTimeAccountFailureMessage('reopen', 'reopen_failed'));
    await expect(reason).toHaveValue('Korrektur für November');
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    await expect(dialog.getByRole('button', { name: 'Wieder öffnen', exact: true })).toBeDisabled();
    await expect(reason).toHaveValue('Korrektur für November');
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    await expect(dialog.getByRole('button', { name: 'Wieder öffnen', exact: true })).toBeEnabled();
    await expect(reason).toHaveValue('Korrektur für November');
    await discardDialogEdits(page);
    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
  });
}

for (const width of [375, 1280]) {
  test(`the month keeps its header, next step and groups in place at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const regions = page
      .getByRole('main')
      .locator(
        '[data-pattern-region="header"], [data-pattern-region="next"], #findings, #results, #facts, #export',
      );
    const measure = () =>
      regions.evaluateAll((nodes) =>
        Object.fromEntries(
          nodes.map((node) => {
            const { top, height } = node.getBoundingClientRect();
            return [node.id || node.getAttribute('data-pattern-region') || '', { top, height }] as const;
          }),
        ),
      );
    await openContractFixture(page, 'period-record-loading', {
      ...settings,
      extraCss: appFonts() + settings.extraCss,
    });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const loading = await measure();
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    await expect(page.getByRole('heading', { name: 'Prüfhinweise', exact: true })).toBeVisible();
    const ready = await measure();
    if (width >= 768) {
      const group = page.getByRole('article', { name: 'Zeit ohne Zuordnung', exact: true });
      await expect(group.getByRole('button', { name: 'Ablehnen' })).toBeEnabled();
    }
    for (const key of ['header', 'next', 'findings', 'results', 'facts', 'export']) {
      const after = ready[key];
      const before = loading[key];
      if (!before || !after) throw new Error('Missing ' + key);
      expect(Math.abs(after.top - before.top), JSON.stringify({ key, loading, ready })).toBeLessThanOrEqual(
        8,
      );
      if (key !== 'results')
        expect(
          Math.abs(after.height - before.height),
          JSON.stringify({ key, loading, ready }),
        ).toBeLessThanOrEqual(8);
    }
  });
}

test('the outdated notice keeps the gutter of the record and the place of the phone search and report', async ({
  page,
}) => {
  await openContractFixture(page, 'period-record-admin', {
    ...settings,
    // The app shell's own value for the phone (components/sidebar/app-shell.tsx).
    extraCss: settings.extraCss + '@media (width < 48rem) { main { --shell-actions: 5rem; } }',
  });
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'November 2026', exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
  const notice = main.getByRole('status').filter({ hasText: 'eventuell nicht mehr aktuell' });
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const region = await main.locator('[data-stale]').boundingBox();
    const box = await notice.boundingBox();
    const heading = await main
      .getByRole('heading', { name: 'November 2026', exact: true, includeHidden: true })
      .boundingBox();
    const step = await nextStepPanel(page).boundingBox();
    if (!region || !box || !heading || !step) throw new Error('Missing notice or record');
    expect(box.x, `left edge at ${width}`).toBe(heading.x);
    expect(box.y, `space above at ${width}`).toBeGreaterThan(region.y);
    const right = box.x + box.width;
    // The phone's two 44 px buttons stand 4 px from the edge.
    if (width < 768) expect(right, 'clear of the buttons').toBeLessThanOrEqual(region.x + region.width - 92);
    else expect(right, `right edge at ${width}`).toBe(step.x + step.width);
  }
});

test('the close remains pending until the server answers and names a running clock on refusal', async ({
  page,
}) => {
  await openContractFixture(page, 'period-record-ready', settings);
  await expect(page.getByRole('main')).toContainText('Bereite die Periode neu vor.');
  const panel = nextStepPanel(page);
  const button = panel.getByRole('button', { name: 'Monat abschließen', exact: true });
  await button.click();
  await expectHeldWrite(page, 'close-period');
  await expect(button).toBeDisabled();
  await answerHeldWrite(page, 'period_open_sessions');
  await expect(panel.getByRole('alert')).toHaveText(
    getClosePeriodFailureMessage({
      success: false,
      error: 'period_open_sessions',
      employeeNames: ['Anna Beispiel'],
    }),
  );
  await expect(button).toBeEnabled();
});

test('the newest ready payroll file and its version keep their own failures', async ({ page }) => {
  await openContractFixture(page, 'period-record-office', settings);
  const panel = nextStepPanel(page);
  const files = page.getByRole('region', { name: 'Lohnexport', exact: true });
  await expect(files).toContainText('01.12.2026');
  await panel.getByRole('button', { name: 'ZIP herunterladen', exact: true }).click();
  await expectHeldWrite(page, 'download');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({ exportId: 'payroll' });
  await answerHeldWrite(page, 'download_failed');
  await expect(panel).toContainText(getTimeAccountFailureMessage('downloadExport', 'download_failed'));
  await expect(files.getByRole('alert')).toHaveCount(0);
  await files.getByRole('button', { name: 'ZIP herunterladen', exact: true }).click();
  await expectHeldWrite(page, 'download', 'download');
  await answerHeldWrite(page, 'download_failed');
  await expect(files.getByRole('alert')).toHaveText(
    getTimeAccountFailureMessage('downloadExport', 'download_failed'),
  );
});

test('a re-closed month offers generation and retains the previous ready ZIP only in history', async ({
  page,
}) => {
  await openContractFixture(page, 'period-record-reclosed', settings);
  const step = nextStepPanel(page);
  await expect(
    step.getByRole('button', { name: 'Deterministisches ZIP erzeugen', exact: true }),
  ).toBeVisible();
  await expect(step.getByRole('button', { name: 'ZIP herunterladen', exact: true })).toHaveCount(0);
  const history = page.getByRole('region', { name: 'Lohnexport', exact: true });
  await expect(history.getByRole('button', { name: 'ZIP herunterladen', exact: true })).toBeVisible();
});

for (const role of ['office', 'approver'] as const) {
  test(`an open month separates office preparation and delegated closing for ${role}`, async ({ page }) => {
    await openContractFixture(page, `period-record-open-${role}`, settings);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'November 2026', exact: true })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Periode vorbereiten', exact: true })).toHaveCount(
      role === 'office' ? 1 : 0,
    );
    const close = main.getByRole('button', { name: 'Monat abschließen', exact: true });
    await expect(close).toHaveCount(role === 'office' ? 0 : 1);
    if (role === 'approver') {
      await close.click();
      await expect(main.getByRole('alert')).toContainText('Ein blockierender Hinweis');
      expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
    }
  });
}
