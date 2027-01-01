import { expect, test, type Locator, type Page } from '@playwright/test';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { CONTRACT_SUPABASE_URL } from './supabase-contract-env';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import type { RecordedWorkBlock } from './time-approval-boundaries';

// The office deletes an employee's block: the confirmation stays open with its
// action busy until the answer, then both layers close, the banner confirms the
// deletion and the calendar reads again once.
test('a deletion closes the dialog with its banner once the server has confirmed it', async ({ page }) => {
  await openContractFixture(page, 'entry-details');
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Arbeitsblock löschen?', exact: true });
  const confirm = confirmation.getByRole('button', { name: 'Löschen', exact: true });
  await confirm.click();
  await expectHeldWrite(page, 'delete-entry-block');
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirmation.getByRole('button', { name: 'Abbrechen', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, null);
  await expect(confirmation).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Arbeitsblock wurde gelöscht.');
  await expect(page.getByLabel('Kalender neu gelesen', { exact: true })).toHaveText('1');
});

test('a refused deletion names the reason in the confirmation and says that nothing changed', async ({
  page,
}) => {
  await openContractFixture(page, 'entry-details');
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Arbeitsblock löschen?', exact: true });
  await confirmation.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete-entry-block');
  await answerHeldWrite(page, 'invalid_input');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Diese Änderung ist so nicht möglich. Öffne den Eintrag und prüfe Datum, Uhrzeit und Dauer. Es wurde nichts geändert.',
  );
  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toBeVisible();
});

/** How many lines the text of each date and time segment in the dialog takes, by its text. */
async function segmentLines(dialog: Locator): Promise<Array<[string | null, number]>> {
  return dialog.locator('[data-segment]').evaluateAll((segments) =>
    segments.map((segment) => {
      const text = document.createRange();
      text.selectNodeContents(segment);
      return [segment.textContent, new Set([...text.getClientRects()].map(({ top }) => top)).size];
    }),
  );
}

for (const [device, width] of [
  ['a phone', 375],
  ['a desktop', 1280],
] as const) {
  test(`the edit form on ${device} keeps the digits of every date and time on one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'entry-details', { stylesheet: true, extraCss: appFonts() });
    // 08:00 to 16:00 in Berlin with a break from 12:00 to 12:30.
    await page.evaluate(() => {
      window.uiContractWorkBlock = {
        clock_in: '2026-10-01T06:00:00.000Z',
        break_start: '2026-10-01T10:00:00.000Z',
        break_end: '2026-10-01T10:30:00.000Z',
        clock_out: '2026-10-01T14:00:00.000Z',
      };
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
    await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    const times = ['Arbeitsbeginn', 'Pausenbeginn', 'Pausenende', 'Arbeitsende'];
    // The block's day, then the hour and minute of its start, both ends of its break and its end.
    const digits = ['01', '10', '2026', '08', '00', '12', '00', '12', '30', '16', '00'];
    const oneLineEach = digits.map((text) => [text, 1]);
    await expect.poll(() => segmentLines(dialog)).toEqual(oneLineEach);

    for (const name of times) {
      const field = dialog.getByRole('group', { name, exact: true });
      const { inner, content } = await field.evaluate((element) => ({
        inner: element.clientWidth,
        content: element.scrollWidth,
      }));
      expect(content, `the digits of „${name}“ stay inside their field`).toBeLessThanOrEqual(inner);
    }

    // Also in a field that is far too narrow, the digits stay together.
    for (const field of await dialog.getByRole('group').all())
      await field.evaluate((element) => element.style.setProperty('width', '3rem'));
    expect(await segmentLines(dialog)).toEqual(oneLineEach);
  });
}

// A break without an end of its own: over with the work once the person clocked out, still running before.
for (const { state, end, clockOut, shown } of [
  {
    state: 'clocked out of',
    end: 'Bis Arbeitsende',
    clockOut: '2026-10-01T10:45:00.000Z',
    shown: ['45 Min.', '4 Std.'],
  },
  { state: 'still running', end: 'Noch in Pause', clockOut: undefined, shown: ['30 Min.', '4 Std.'] },
])
  test(`a break ${state} says „${end}“ and counts in its card as in the working time`, async ({ page }) => {
    await page.clock.setFixedTime(
      new Date(clockOut ? '2026-10-02T10:00:00.000Z' : '2026-10-01T10:30:00.000Z'),
    );
    await openContractFixture(page, 'entry-details');
    // From 08:00 in Berlin, with a break from 12:00.
    await page.evaluate((clock_out) => {
      window.uiContractWorkBlock = {
        clock_in: '2026-10-01T06:00:00.000Z',
        break_start: '2026-10-01T10:00:00.000Z',
        ...(clock_out ? { clock_out } : {}),
      };
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    }, clockOut);
    await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
    const expectShown = async () => {
      await expect(dialog.getByText(end, { exact: true })).toBeVisible();
      for (const duration of shown) await expect(dialog.getByText(duration, { exact: true })).toBeVisible();
    };
    await expectShown();
    await expect(dialog.getByText('Neu', { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    await expectShown();
  });

// 08:00 to 16:00 in Berlin.
const SHIFT: RecordedWorkBlock = {
  clock_in: '2026-10-01T06:00:00.000Z',
  clock_out: '2026-10-01T14:00:00.000Z',
};

async function openDetails(page: Page, block: RecordedWorkBlock): Promise<Locator> {
  await openContractFixture(page, 'entry-details', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate((recorded) => {
    window.uiContractApprovalHolder = {
      employeeRecordId: 'contract-office-record',
      userId: 'contract-office',
      isLastingHolder: true,
      source: { kind: 'role_default', configurationId: null, role: 'buero' },
    };
    window.uiContractWorkBlock = recorded;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, block);
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  return page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
}

/** The pages a link opens. The answer holds no document, so the browser stays on the contract page. */
async function openedPages(page: Page): Promise<string[]> {
  const opened: string[] = [];
  await page.route('**/mitarbeiter/**', async (route) => {
    opened.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 204 });
  });
  return opened;
}

test('the person and the job are links that show their whole name and close the dialog', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const title =
    'Heizungstausch mit hydraulischem Abgleich und Demontage der alten Ölanlage im Mehrfamilienhaus';
  await page.route(`${CONTRACT_SUPABASE_URL}/rest/v1/jobs*`, (route) =>
    route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        // The browser asks for the client's own headers first.
        'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
      },
      json: { title, description: null, job_number: 'A-1042', projects: { project_number: 'P-7' } },
    }),
  );
  const dialog = await openDetails(page, { ...SHIFT, employeeName: 'Alex Test', jobId: 'contract-job' });
  const job = dialog.getByRole('link', { name: title });
  await expect(job).toHaveAttribute('href', '/auftraege/projekt/P-7/A-1042');
  expect(await job.evaluate((link) => link.scrollWidth - link.clientWidth)).toBeLessThanOrEqual(0);
  const person = dialog.getByRole('link', { name: 'Alex Test' });
  await expect(person).toHaveAttribute('href', '/mitarbeiter/contract-worker');
  for (const link of [job, person]) {
    const ink = () => link.evaluate((element) => getComputedStyle(element).color);
    await link.hover();
    const before = await ink();
    await page.mouse.down();
    await expect.poll(ink, { message: 'a pressed name answers with its press colour' }).not.toBe(before);
    // Released beside the link, the press opens nothing.
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
  const opened = await openedPages(page);
  await person.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => opened).toEqual(['/mitarbeiter/contract-worker']);
});

test('an employee reads their own name without a link to the office page', async ({ page }) => {
  const dialog = await openDetails(page, { ...SHIFT, employeeName: 'Alex Test', own: true });
  await expect(dialog.getByText('Alex Test', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveCount(0);
});

test('while a decision waits for its answer, nothing leaves the dialog or starts another change', async ({
  page,
}) => {
  const dialog = await openDetails(page, { ...SHIFT, employeeName: 'Alex Test', pending: true });
  const addBreak = dialog.getByRole('button', { name: 'Pause hinzufügen', exact: true });
  await expect(addBreak).toBeEnabled();
  await dialog.getByRole('button', { name: 'Genehmigen', exact: true }).click();
  await expectHeldWrite(page, 'review-entries');
  await expect(addBreak).toBeDisabled();
  const opened = await openedPages(page);
  await dialog.getByRole('link', { name: 'Alex Test' }).click();
  await answerHeldWrite(page, 'validation_failed');
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(opened).toEqual([]);
  await expect(addBreak).toBeEnabled();
});

// werk-flow/werkflow-planning#1531. The dialog keeps the block it opened with, so it closes: the calendar then
// shows the current times, and the block opens with them.
for (const [action, confirmed] of [
  ['Genehmigen', 'Eintrag wurde genehmigt.'],
  ['Ablehnen', 'Eintrag wurde abgelehnt.'],
] as const) {
  test(`„${action}“ in the details never covers a block that changed since they opened`, async ({ page }) => {
    const pending: RecordedWorkBlock = { ...SHIFT, pending: true };
    const dialog = await openDetails(page, pending);
    const changed = {
      ...pending,
      clock_out: '2026-10-01T13:00:00.000Z',
      version: '2026-10-02T08:00:00.000001+00:00',
    };
    await page.evaluate((block) => {
      window.uiContractWorkBlock = block;
    }, changed);
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await expectHeldWrite(page, 'review-entries');
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveText(
      'Dieser Eintrag wurde gerade von jemand anderem geändert. Die Ansicht wird aktualisiert; versuche es dann noch einmal. Es wurde nichts geändert.',
    );
    await expect(page.getByLabel('Kalender neu gelesen', { exact: true })).toHaveText('1');

    await page.evaluate((event) => window.dispatchEvent(new Event(event)), ROUTE_REFRESH_EVENT);
    await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
    await expect(dialog).toHaveAccessibleDescription('Arbeitszeit: 7 Std.');
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await expectHeldWrite(page, 'review-entries', 'review-entries');
    await answerHeldWrite(page, null);
    await expect(page.getByRole('alert')).toContainText(confirmed);
  });
}

test('the focus goes on to the next control when the pressed button leaves the dialog', async ({ page }) => {
  const dialog = await openDetails(page, SHIFT);
  const day = dialog.getByRole('group', { name: 'Datum des Arbeitsblocks', exact: true });
  const edit = dialog.getByRole('button', { name: 'Bearbeiten', exact: true });
  const addBreak = dialog.getByRole('button', { name: 'Pause hinzufügen', exact: true });
  await edit.press('Enter');
  await expect(day).toBeFocused();
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).press('Enter');
  await expect(edit).toBeFocused();
  await addBreak.press('Enter');
  await expect(day).toBeFocused();
  await dialog.getByRole('button', { name: 'Entfernen', exact: true }).press('Enter');
  await expect(addBreak).toBeFocused();
  await addBreak.press('Enter');
  await expect(day).toBeFocused();
});

test('a refused save keeps the typed times, and the next change takes the reason back', async ({ page }) => {
  const dialog = await openDetails(page, SHIFT);
  await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const end = dialog.getByRole('group', { name: 'Arbeitsende', exact: true });
  await end.focus();
  await page.keyboard.press('ArrowUp');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-entry-block');
  await answerHeldWrite(page, 'validation_failed');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(end).toHaveText('17:00');
  await end.focus();
  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('two breaks add up under „Pausenzeit gesamt“, one break needs no total', async ({ page }) => {
  const oneBreak = {
    ...SHIFT,
    break_start: '2026-10-01T08:00:00.000Z',
    break_end: '2026-10-01T08:15:00.000Z',
  };
  const dialog = await openDetails(page, {
    ...oneBreak,
    laterBreak: { start: '2026-10-01T10:00:00.000Z', end: '2026-10-01T10:30:00.000Z' },
  });
  const total = dialog.getByRole('term').filter({ hasText: /^Pausenzeit gesamt$/ });
  await expect(total).toBeVisible();
  await expect(dialog.getByText('45 Min.', { exact: true })).toBeVisible();
  await page.evaluate((recorded) => {
    window.uiContractWorkBlock = recorded;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, oneBreak);
  await expect(dialog.getByText('15 Min.', { exact: true })).toBeVisible();
  await expect(total).toHaveCount(0);
});

test('one line stands between two breaks, also while they are edited', async ({ page }) => {
  const dialog = await openDetails(page, {
    ...SHIFT,
    break_start: '2026-10-01T08:00:00.000Z',
    break_end: '2026-10-01T08:15:00.000Z',
    laterBreak: { start: '2026-10-01T10:00:00.000Z', end: '2026-10-01T10:30:00.000Z' },
  });
  await dialog.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const endOfFirst = dialog.getByRole('group', { name: 'Pausenende', exact: true });
  const startOfSecond = dialog.getByRole('group', { name: 'Pausenbeginn 2', exact: true });
  const from = await endOfFirst.boundingBox();
  const to = await startOfSecond.boundingBox();
  if (!from || !to) throw new Error('Two breaks need their times.');
  const lines = await dialog.locator('*').evaluateAll(
    (elements, { top, bottom }) =>
      elements.flatMap((element) => {
        const { borderTopWidth, borderBottomWidth } = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return [
          ...(parseFloat(borderTopWidth) > 0 ? [box.top] : []),
          ...(parseFloat(borderBottomWidth) > 0 ? [box.bottom] : []),
        ].filter((line) => line > top && line < bottom && box.width > 200);
      }).length,
    { top: from.y + from.height, bottom: to.y },
  );
  expect(lines).toBe(1);
});

for (const width of [320, 375, 1280])
  test(`a submitted block at ${width} px offers its decisions beside „Bearbeiten“ without clipping`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    const dialog = await openDetails(page, { ...SHIFT, pending: true });
    await expect(dialog.getByRole('button', { name: 'Genehmigen', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Löschen', exact: true })).toHaveCount(0);
    const boxes = await Promise.all(
      ['Ablehnen', 'Genehmigen', 'Bearbeiten'].map(async (name) => {
        const button = dialog.getByRole('button', { name, exact: true });
        expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth), name).toBeLessThanOrEqual(0);
        const box = await button.boundingBox();
        if (!box) throw new Error(`No button „${name}“.`);
        return box;
      }),
    );
    const [reject, approve, edit] = boxes;
    expect(approve?.y).toBe(reject?.y);
    // A phone gives the odd button its own full row.
    if (width === 1280) expect(edit?.y).toBe(reject?.y);
    else expect(edit?.width).toBeGreaterThan((reject?.width ?? 0) * 1.9);
  });

test('a block of a closed month says why it stands and offers no change', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractClosedPeriods = [{ startDate: '2026-10-01', endDate: '2026-10-31' }];
  });
  const dialog = await openDetails(page, { ...SHIFT, pending: true });
  await expect(dialog.getByText(SHARED_FAILURE_MESSAGES.period_closed, { exact: true })).toBeVisible();
  // Only the closing cross is left.
  await expect(dialog.getByRole('button')).toHaveAccessibleName('Schließen');
});
