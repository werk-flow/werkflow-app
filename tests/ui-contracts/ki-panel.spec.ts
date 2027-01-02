import { expect, test } from '@playwright/test';
import type { AiToolRow } from '@/lib/ai/thread-types';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI panel of a job page (werk-flow/werkflow-planning#540) is the
// chat of `/ki`, here for an employee (tests/ui-contracts/ki-chat-boundaries.tsx).

/** The thread the fixture's panel kept: reopened, the panel reads it again. */
const PANEL_THREAD = '00000000-0000-4000-8000-0000000000d1';

const proposedNote: AiToolRow = {
  key: 'k:tool:1',
  sequence: 2,
  role: 'tool',
  status: 'complete',
  revision: 2,
  label: 'Merken',
  control: 'confirm',
  outcome: 'ok',
  doing: null,
  summary: null,
  source: null,
  hasDetail: false,
  approval: {
    id: '00000000-0000-4000-8000-0000000000e1',
    state: 'pending',
    expiresAt: '2099-01-01T00:00:00.000Z',
    kind: 'memory',
    title: 'Was WerkFlow KI sich merkt',
    fields: [
      { label: 'Entfällt', value: 'Ausführliche Antworten, bitte.', change: 'removed' },
      { label: 'Neu', value: 'Kurze Antworten, bitte.', change: 'added' },
    ],
    result: null,
  },
};

for (const width of [375, 1280]) {
  test(`a note proposed to an employee waits in the reopened panel with both its buttons at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'ki-panel', { stylesheet: true });
    await page.evaluate(
      ([id, row]) => {
        window.uiContractKiWindows[id] = { messages: [row], hasOlder: false };
      },
      [PANEL_THREAD, proposedNote] as const,
    );
    await page.getByRole('button', { name: 'Panel öffnen', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
    const card = panel.getByRole('region', { name: 'Vorschlag: Merken' });
    await expect(card.getByText('Kurze Antworten, bitte.')).toBeVisible();
    await expect(card.getByText('Entfällt', { exact: true })).toBeVisible();
    await expect(card.getByText('Ausführliche Antworten, bitte.')).toBeVisible();
    await expect(card.getByText('noch nicht gemerkt')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Merken', exact: true })).toBeEnabled();
    await card.getByRole('button', { name: 'Ändern', exact: true }).click();
    const input = panel.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
    await expect(input).toBeFocused();
    await expect(input).toBeInViewport({ ratio: 1 });
    expect(await input.evaluate((field) => field.checkVisibility({ opacityProperty: true }))).toBe(true);
    await page.keyboard.type('Nur Stichpunkte.');
    await expect(input).toHaveValue('Nur Stichpunkte.');
  });
}

test('the job sheet hides its task while someone types', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'ki-panel', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractKiReadsFail = 'not_found';
  });
  await page.getByRole('button', { name: 'Panel öffnen' }).click();
  const panel = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
  await expect(panel.locator('[data-pattern-region="header"]')).toContainText(
    'Deine Fragen beziehen sich auf diesen Auftrag.',
  );
  const task = panel.locator('[data-pattern-region="conversation"]').getByRole('button', {
    name: 'Fasse diesen Auftrag zusammen.',
  });
  await expect(task).toBeVisible();
  const input = panel
    .locator('[data-pattern-region="composer"]')
    .getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
  const attach = panel.getByRole('button', { name: 'Anhängen', exact: true });
  for (const [name, capture, pdf] of [
    ['Datei anhängen', null, true],
    ['Foto aufnehmen', 'environment', false],
  ] as const) {
    await attach.click();
    const item = page.getByRole('menuitem', { name, exact: true });
    await expect(item).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await item.click();
    const picker = await chooser;
    expect(await picker.element().getAttribute('capture')).toBe(capture);
    const accepted = (await picker.element().getAttribute('accept'))?.split(',') ?? [];
    expect(accepted.includes('application/pdf'), `${name} offers a PDF`).toBe(pdf);
    await picker.setFiles([]);
  }
  await input.fill('Wo ist die Baustelle?');
  await expect(task).toHaveCount(0);
  await input.clear();
  await expect(task).toBeVisible();
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toEqual([]);

  // The job's first message has no saved thread yet when the employee presses Stopp.
  await input.fill('Was ist noch offen?');
  await panel.getByRole('button', { name: 'Senden', exact: true }).click();
  await input.fill('Und morgen?');
  const stop = panel.getByRole('button', { name: 'Stopp', exact: true });
  await stop.click();
  await expect(stop).toHaveAttribute('aria-busy', 'true');
  await expect(input).toHaveValue('Und morgen?');
});
