import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'approvals');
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
    note: 'Hinweis: Alles ist gespeichert. Ob ein abgeschlossener Monat betroffen ist, konnte nicht geprüft werden. Falls ja, bleibt er unverändert, bis ein Admin ihn wieder öffnet.',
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

test('the preview names what remains and only the office can open the first day in the calendar', async ({
  page,
}) => {
  const link = page.getByRole('link', { name: 'Im Kalender ansehen' });
  await expect(link).toHaveAttribute('href', '/kalender?date=2026-11-02');
  await expect(
    page.getByRole('region', { name: 'Urlaubsanträge' }).getByText('4 Tage Resturlaub danach'),
  ).toBeVisible();
  await openContractFixture(page, 'approvals-earlier-role');
  await expect(
    page.getByRole('region', { name: 'Urlaubsanträge' }).getByText('4 Tage Resturlaub danach'),
  ).toBeVisible();
  await expect(link).toHaveCount(0);
});

test('rejecting needs a reason and a refusal preserves it for correction', async ({ page }) => {
  await page.getByRole('button', { name: 'Urlaubsantrag von Bruno Beispiel ablehnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Urlaubsantrag ablehnen' });
  const field = dialog.getByRole('textbox', { name: 'Grund' });
  const reject = dialog.getByRole('button', { name: 'Ablehnen' });
  await reject.click();
  await expect(field).toBeFocused();
  await expect(dialog.getByText('Bitte gib einen Grund an.')).toBeVisible();
  await field.fill('Bitte wähle eine andere Woche.');
  await reject.click();
  await expect(field).toBeDisabled();
  await page.evaluate(() => window.uiContractApprovals.answer?.('update_failed'));
  await expect(dialog.getByRole('alert')).toContainText('Die Entscheidung konnte nicht gespeichert werden.');
  await expect(field).toHaveValue('Bitte wähle eine andere Woche.');
  await reject.click();
  await expect(field).toBeDisabled();
  await page.evaluate(() => window.uiContractApprovals.answer?.(null));
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('main').getByText('Keine offenen Urlaubsanträge.')).toBeVisible();
});

test('a failed first read keeps its heading, and retry restores the decisions', async ({ page }) => {
  await page.addInitScript(() => {
    window.failVacationRead = true;
  });
  await openContractFixture(page, 'approvals');
  const section = page.getByRole('region', { name: 'Urlaubsanträge' });
  await expect(section.getByRole('heading')).toBeVisible();
  await expect(section.getByRole('alert')).toContainText('Die Urlaubsanträge konnten nicht geladen werden');
  await page.evaluate(() => {
    window.failVacationRead = false;
    const item = window.uiContractApprovals.pending[0];
    if (!item?.balance) throw new Error('Missing fixture balance');
    item.balance.remainingDays = 4.5;
  });
  await section.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(section.getByText('Der Antrag überschreitet den Resturlaub um 0,5 Tage.')).toBeVisible();
  await expect(section.getByRole('button', { name: approveName })).toBeEnabled();
});

test('after a failed refresh the returned request stays visible but inert until retry', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Urlaubsanträge' });
  const approve = section.getByRole('button', { name: approveName });
  await approve.click();
  await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
  await page.evaluate(() => {
    window.failVacationRead = true;
    window.uiContractApprovals.answer?.('update_failed');
  });
  const retry = section.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  const locked = section.locator('[data-stale] [inert]');
  await expect(locked.getByText('Bruno Beispiel')).toBeVisible();
  await expect(locked.getByRole('button', { name: approveName })).toBeVisible();
  await page.evaluate(() => {
    window.failVacationRead = false;
  });
  await retry.click();
  await expect(locked).toHaveCount(0);
  await expect(approve).toBeEnabled();
});

test('corrections load and approved leave holds its place while the lazy sections download', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.holdApprovalDownloads = [];
  });
  await openContractFixture(page, 'approvals', { stylesheet: true });
  await expect(page.getByRole('main').getByText('Baustelle früher verlassen')).toBeVisible();
  expect(await page.evaluate(() => window.holdApprovalDownloads?.length)).toBe(2);
  const main = page.getByRole('main');
  await expect(main.getByText('Zeiteinträge', { exact: true })).toBeVisible();
  await expect(main.getByText('Alle genehmigen', { exact: true })).toBeAttached();
  await expect(
    main.getByRole('region', { name: 'Urlaubsanträge' }).locator('[data-slot="list-row"][data-skeleton]'),
  ).toHaveCount(3);
  await expect(page.getByRole('button', { name: approveName })).toHaveCount(0);
  const approved = page.getByRole('region', { name: 'Genehmigter Urlaub' });
  const placeholders = approved.locator('[data-slot="list-row"][data-skeleton]');
  await expect(placeholders.filter({ visible: true })).toHaveCount(3);
  await page.evaluate(() => {
    const item = window.uiContractApprovals.pending[0];
    if (!item) throw new Error('Missing fixture request');
    window.uiContractApprovals.approved = [
      {
        ...item,
        personName: 'Mira Muster',
        request: { ...item.request, id: 'approved', status: 'approved' },
      },
    ];
    for (const release of window.holdApprovalDownloads ?? []) release();
  });
  await expect(page.getByRole('button', { name: approveName })).toBeEnabled();
  await expect(
    approved.getByRole('button', { name: 'Genehmigten Urlaub von Mira Muster stornieren' }),
  ).toBeEnabled();
  await expect(placeholders).toHaveCount(0);
});

test('both reason dialogs keep Abbrechen in view on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openContractFixture(page, 'approvals', { stylesheet: true });
  const approve = page.getByRole('button', { name: approveName });
  for (const decision of ['ablehnen', 'stornieren']) {
    if (decision === 'stornieren') {
      await approve.click();
      await expect.poll(() => page.evaluate(() => window.uiContractApprovals.answer !== null)).toBe(true);
      await page.evaluate(() => window.uiContractApprovals.answer?.(null));
    }
    await page.getByRole('button', { name: new RegExp('Bruno Beispiel ' + decision) }).click();
    const dialog = page.getByRole('dialog');
    const cancel = dialog.getByRole('button', { name: 'Abbrechen' });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await cancel.click();
    await expect(dialog).toHaveCount(0);
  }
});
