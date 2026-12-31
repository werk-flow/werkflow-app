import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openQueue(page: Page) {
  await openContractFixture(page, 'time-approvals', { stylesheet: true });
  return page.getByRole('region', { name: 'Zeitkorrekturen prüfen' });
}

for (const [action, confirm, decision] of [
  ['Rückfrage', 'Rückfrage stellen', 'clarify'],
  ['Ablehnen', 'Ablehnen', 'reject'],
  ['Kommentar', 'Freigeben', 'approve'],
] as const) {
  test(`${action} asks for text before sending the reviewed revision and keeps it after a refusal`, async ({
    page,
  }) => {
    const queue = await openQueue(page);
    const button = queue.getByRole('button', { name: action, exact: true });
    await expect(button).toBeVisible();
    await expect(queue.getByRole('textbox')).toHaveCount(0);
    await button.click();
    const dialog = page.getByRole('dialog');
    const field = dialog.getByRole('textbox', { name: /Kommentar/ });
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('maxlength', '2000');
    const submit = dialog.getByRole('button', { name: confirm, exact: true });
    await submit.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.fill('  Die Baustelle war geschlossen.  ');
    await submit.click();
    await expectHeldWrite(page, 'review-time-correction');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      requestId: 'contract-correction',
      expectedRevision: 1,
      decision,
      comment: 'Die Baustelle war geschlossen.',
    });
    await expect(dialog).toHaveCount(0);
    await expect(button).toHaveCount(0);
    await answerHeldWrite(page, 'stale_revision');
    await button.click();
    await expect(field).toHaveValue('Die Baustelle war geschlossen.');
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  });
}

test('phone selection refuses both revisions together and restores both ticks on failure', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.correctionRead = 'pair';
  });
  const queue = await openQueue(page);
  const boxes = queue.getByRole('checkbox');
  const karla = queue.getByRole('checkbox', { name: 'Karla Kaiser auswählen' });
  const max = queue.getByRole('checkbox', { name: 'Max Muster auswählen' });
  await karla.check();
  await max.check();
  const bar = page.getByRole('toolbar', { name: 'Ausgewählte Zeitkorrekturen' });
  await expect(bar).toContainText('2 ausgewählt');
  await bar.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Auswahl ablehnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Auswahl ablehnen' });
  const field = dialog.getByRole('textbox', { name: /Kommentar für Auswahl/ });
  await expect(field).toHaveAttribute('maxlength', '4000');
  await dialog.getByRole('button', { name: 'Ablehnen', exact: true }).click();
  await expect(field).toBeFocused();
  await field.fill('Die Zeiten überschneiden sich.');
  await dialog.getByRole('button', { name: 'Ablehnen', exact: true }).click();
  await expectHeldWrite(page, 'review-time-corrections-batch');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    requests: [
      { requestId: 'contract-correction', expectedRevision: 1 },
      { requestId: 'second', expectedRevision: 2 },
    ],
    decision: 'reject',
    comment: 'Die Zeiten überschneiden sich.',
  });
  await expect(boxes).toHaveCount(0);
  await answerHeldWrite(page, 'stale_revision');
  await expect(karla).toBeChecked();
  await expect(max).toBeChecked();
  await bar.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Auswahl ablehnen' }).click();
  await expect(field).toHaveValue('Die Zeiten überschneiden sich.');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await bar.getByRole('button', { name: 'Auswahl aufheben' }).click();
  await expect(karla).not.toBeChecked();
  await expect(max).not.toBeChecked();
  await expect(bar).toHaveCount(0);
});

test('a failed refresh after another decision keeps the open question until retry', async ({ page }) => {
  await page.addInitScript(() => {
    window.correctionRead = 'pair';
  });
  const queue = await openQueue(page);
  const first = queue.getByRole('listitem').filter({ hasText: 'Karla Kaiser' });
  await first.getByRole('button', { name: 'Freigeben' }).click();
  await expectHeldWrite(page, 'review-time-correction');
  await queue.getByRole('button', { name: 'Rückfrage' }).click();
  const dialog = page.getByRole('dialog');
  const field = dialog.getByRole('textbox', { name: /Kommentar/ });
  const submit = dialog.getByRole('button', { name: 'Rückfrage stellen' });
  await field.fill('War es am Freitag?');
  await page.evaluate(() => {
    window.correctionRead = 'fail';
  });
  await answerHeldWrite(page, null);
  await expect(submit).toBeDisabled();
  await page.evaluate(() => {
    window.correctionRead = 'pair';
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(field).toHaveValue('War es am Freitag?');
  await expect(submit).toBeEnabled();
});

test('a replacement revision needs a new selection after a refused batch', async ({ page }) => {
  const queue = await openQueue(page);
  const checkbox = queue.getByRole('checkbox', { name: 'Karla Kaiser auswählen' });
  await checkbox.check();
  const bar = page.getByRole('toolbar', { name: 'Ausgewählte Zeitkorrekturen' });
  await bar.getByRole('button', { name: 'Auswahl freigeben' }).click();
  await expectHeldWrite(page, 'review-time-corrections-batch');
  await page.evaluate(() => {
    const state = window.uiContractTimeApprovals;
    state.corrections = state.corrections.map((request) => ({ ...request, currentRevision: 2 }));
  });
  await answerHeldWrite(page, 'stale_revision');
  await expect(queue).toContainText('Version 2');
  await expect(checkbox).not.toBeChecked();
  await expect(bar).toHaveCount(0);
});

test('the first read retries and a failed refresh locks the returned row until retry', async ({ page }) => {
  await page.addInitScript(() => {
    window.correctionRead = 'fail';
  });
  const queue = await openQueue(page);
  const retry = queue.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => {
    delete window.correctionRead;
  });
  await retry.click();
  const approve = queue.getByRole('button', { name: 'Freigeben', exact: true });
  await approve.click();
  await expectHeldWrite(page, 'review-time-correction');
  await page.evaluate(() => {
    window.correctionRead = 'fail';
  });
  await answerHeldWrite(page, 'stale_revision');
  await expect(queue.locator('[inert]')).toContainText('Baustelle früher verlassen');
  await approve.focus();
  await expect(approve).not.toBeFocused();
  await page.evaluate(() => {
    delete window.correctionRead;
  });
  await retry.click();
  await expect(queue.locator('[inert]')).toHaveCount(0);
  await approve.focus();
  await expect(approve).toBeFocused();
  await expect(approve).toBeEnabled();
});

test('the requester answers the question in history and keeps the answer when resubmission fails', async ({
  page,
}) => {
  await openContractFixture(page, 'correction-history', { stylesheet: true });
  const history = page.getByRole('region', { name: 'Zeitkorrekturen' });
  await expect(history.getByText('Um wie viel Uhr?', { exact: false })).toBeVisible();
  await expect(history.getByRole('navigation', { name: 'Zeitkorrekturen' })).toHaveCount(0);
  await expect(history.getByRole('checkbox')).toHaveCount(0);
  await expect(history.getByRole('button', { name: 'Freigeben' })).toHaveCount(0);
  const answer = history.getByRole('textbox', { name: 'Antwort' });
  await answer.fill('Um 14 Uhr.');
  const send = history.getByRole('button', { name: 'Erneut einreichen' });
  await send.click();
  await expectHeldWrite(page, 'resubmit-time-correction');
  await expect(send).toBeDisabled();
  await expect(history.getByRole('button', { name: 'Zurückziehen' })).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    requestId: 'contract-correction',
    expectedRevision: 1,
    reason: 'Um 14 Uhr.',
  });
  await answerHeldWrite(page, 'stale_revision');
  await expect(send).toBeEnabled();
  await expect(answer).toHaveValue('Um 14 Uhr.');
});

// Corrections stack above the entries. Keep the actual loading section for measurement
// after the fixture's immediate response, so both frames use the same fonts and width.
test('a correction question leaves the history below it in place', async ({ page }) => {
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      const pending = document.querySelector('main section:has([data-skeleton])');
      if (!pending) return;
      observer.disconnect();
      const copy = pending.cloneNode(true);
      if (copy instanceof HTMLElement) {
        copy.inert = true;
        pending.after(copy);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await openContractFixture(page, 'correction-history', {
    stylesheet: true,
    extraCss: appFonts() + 'main { padding-inline: 1rem; }',
  });
  const main = page.getByRole('main');
  await expect(main.getByRole('textbox', { name: 'Antwort' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const placeholders = main.locator('section[inert] [data-skeleton]:visible');
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(placeholders).toHaveCount(3);
    const loading = main.locator('section[inert] [aria-busy=true]');
    expect(await loading.evaluate((node) => node.scrollHeight - node.clientHeight), `${width} px`).toBe(0);
    for (const employee of [false, true]) {
      const movement = await main.evaluate((node, fieldWorker) => {
        node.toggleAttribute('data-field-worker', fieldWorker);
        const pending = node.querySelector('section[inert]');
        const ready = node.querySelector('section:not([inert])');
        if (!pending || !ready) throw new Error('Expected both frames of the correction history');
        return ready.getBoundingClientRect().height - pending.getBoundingClientRect().height;
      }, employee);
      // The office's first result already moves down 4 px as its count arrives.
      expect.soft(Math.abs(movement), `${width} px, employee: ${employee}`).toBeLessThanOrEqual(4);
    }
  }
  // The side column also draws the answer field and actions on each row.
  await main.evaluate((node) => node.classList.add('@container/detail'));
  await expect(placeholders).toHaveCount(3);
  await expect(placeholders).toContainText(Array(3).fill('Erneut einreichen'));
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(placeholders).toHaveCount(3);
});
