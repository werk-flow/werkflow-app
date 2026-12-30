import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test('phone history leaves the entries heading above the dock and shows the full disclosure outline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.correctionHistory = { total: 4 };
  });
  await openContractFixture(page, 'entry-history-employee', {
    stylesheet: true,
    extraCss: appFonts() + 'main { padding-inline: 1rem; }',
  });
  const corrections = page.getByRole('region', { name: 'Zeitkorrekturen', exact: true });
  const list = corrections.getByRole('region', { name: 'Korrekturliste' });
  const more = list.getByRole('button', { name: 'Alle anzeigen', exact: true });
  const heading = page.getByRole('heading', { name: 'Zeiteinträge', exact: true });
  await expect(more).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  // At 375 × 812 the employee shell leaves y 165–633 between the history tabs and the clock dock.
  const top = await corrections.evaluate((node) => node.getBoundingClientRect().top);
  const bottom = await heading.evaluate((node) => node.getBoundingClientRect().bottom);
  expect.soft(bottom - top).toBeLessThanOrEqual(633 - 165);

  await list.focus();
  await page.keyboard.press('Tab');
  const answer = list.getByTestId('time-correction-contract-correction').getByRole('textbox');
  await expect(answer).toBeFocused();
  await expect(answer).toBeInViewport({ ratio: 1 });

  const third = list.getByTestId('time-correction-history-3');
  await third.getByRole('button', { name: 'Erneut einreichen' }).press('Tab');
  await expect(more).toBeFocused();
  const outlineBottom = await more.evaluate((button) => {
    const style = getComputedStyle(button);
    return (
      button.getBoundingClientRect().bottom + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)
    );
  });
  expect(outlineBottom).toBeLessThanOrEqual(
    await list.evaluate((node) => node.getBoundingClientRect().bottom),
  );
  await more.press('Enter');
  await page.keyboard.press('Tab');
  const fourth = list.getByTestId('time-correction-history-4');
  const draft = fourth.getByRole('textbox', { name: 'Antwort' });
  await expect(draft).toBeFocused();
  await draft.fill('Ich habe die fehlenden Zeiten mit dem Büro abgeglichen. '.repeat(12));
  expect(await draft.evaluate((node) => node.clientHeight)).toBeGreaterThan(
    await list.evaluate((node) => node.clientHeight),
  );
  for (const name of ['Zurückziehen', 'Erneut einreichen']) {
    await page.keyboard.press('Tab');
    const action = fourth.getByRole('button', { name, exact: true });
    await expect(action).toBeFocused();
    await expect(action).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
});

for (const width of [375, 1280, 1920]) {
  test(`office history at ${width} px shows complete review actions and tabs through both rows to entries`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() => {
      window.correctionHistory = { total: 2, submitted: 'office' };
    });
    const desktop = width >= 1280;
    await openContractFixture(page, 'entry-history-buero', {
      stylesheet: true,
      extraCss:
        appFonts() + (desktop ? 'main { padding-inline: 280px 42px; }' : 'main { padding-inline: 1rem; }'),
    });
    const list = page.getByRole('region', { name: 'Korrekturliste' });
    await list.focus();
    await page.evaluate(() => document.fonts.ready);
    for (const row of ['history-1', 'history-2']) {
      const fitsAtRest = desktop && row === 'history-1';
      for (const name of ['Kommentar', 'Rückfrage', 'Ablehnen', 'Freigeben']) {
        const action = list.getByTestId(`time-correction-${row}`).getByRole('button', { name, exact: true });
        if (fitsAtRest) await expect(action).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Tab');
        await expect(action).toBeFocused();
        await expect(action).toBeInViewport({ ratio: 1 });
        if (fitsAtRest) {
          expect(await list.evaluate((pane) => pane.scrollTop), name).toBe(0);
          const clearance = await list.evaluate((pane) => {
            const button = document.activeElement;
            if (!button) throw new Error('Missing focused action');
            const style = getComputedStyle(button);
            const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
            const rect = button.getBoundingClientRect();
            const edge = pane.getBoundingClientRect();
            return Math.min(edge.bottom - rect.bottom, edge.right - rect.right) - ring;
          });
          expect(clearance, name).toBeGreaterThanOrEqual(0);
        }
      }
    }
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Zeit nachtragen', exact: true })).toBeFocused();
  });
}

for (const width of [375, 768]) {
  test(`history at ${width} px shows the question at rest and on Tab and the entire draft on return`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.addInitScript(() => {
      window.correctionHistory = { total: 1 };
    });
    await openContractFixture(page, 'entry-history-employee', {
      stylesheet: true,
      extraCss: appFonts() + 'main { padding-inline: 1rem; }',
    });
    const list = page.getByRole('region', { name: 'Korrekturliste' });
    const question = list.getByText('Um wie viel Uhr?', { exact: false });
    const answer = list.getByRole('textbox', { name: 'Antwort' });
    await expect(answer).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    await expect(list.getByText('Baustelle früher verlassen', { exact: false })).toBeInViewport({ ratio: 1 });
    await expect(question).toBeInViewport({ ratio: 1 });
    await expect(answer).toHaveAccessibleDescription(/Um wie viel Uhr\?/);
    await list.focus();
    await page.keyboard.press('Tab');
    await expect(answer).toBeFocused();
    await expect(question).toBeInViewport({ ratio: 1 });
    await expect(answer).toBeInViewport({ ratio: 1 });

    const draft = 'Um acht.\nIch war noch im Lager.\nDann kam die Lieferung.\nDanach ging es weiter.';
    await answer.fill(draft);
    for (const name of ['Zurückziehen', 'Erneut einreichen']) {
      await page.keyboard.press('Tab');
      await expect(list.getByRole('button', { name, exact: true })).toBeFocused();
    }
    await page.keyboard.press('Tab');
    if (width === 375) await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
    for (let step = 0; step < 3; step++) await page.keyboard.press('Shift+Tab');
    await expect(answer).toBeFocused();
    await expect(answer).toHaveValue(draft);
    await expect(answer).toBeInViewport({ ratio: 1 });
  });
}
