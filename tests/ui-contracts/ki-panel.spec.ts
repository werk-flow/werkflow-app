import { expect, test } from '@playwright/test';
import type { AiToolRow } from '@/lib/ai/thread-types';
import { KI_PANEL_LAYOUT } from '@/lib/testing/drift/ki-layouts';
import { inactiveKiSuggestions } from '@/lib/testing/drift/ki-suggestions';
import { switchScheme } from '@/lib/testing/scheme';
import { PANEL_THREAD } from './ki-panel-thread';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI panel of a job page (werk-flow/werkflow-planning#540) is the
// chat of `/ki`: a change WerkFlow KI proposed in its thread waits on the
// same card below its answer, beside the panel's composer
// (werk-flow/werkflow-planning#536, werk-flow/werkflow-planning#862).

const proposedAnfrage: AiToolRow = {
  key: 'k:tool:1',
  sequence: 2,
  role: 'tool',
  status: 'complete',
  revision: 2,
  label: 'Anfrage anlegen',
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
    title: 'Neue Anfrage: Heizung fällt aus',
    fields: [{ label: 'Beschreibung', value: 'Heizung im Keller fällt aus' }],
    result: null,
  },
};

test('the panel stops its answer from the composer and keeps the next draft', async ({ page }) => {
  await openContractFixture(page, 'ki-panel');
  await page.getByRole('button', { name: 'Panel öffnen' }).click();
  const panel = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
  const composer = panel.locator('[data-pattern-region="composer"]');
  const field = composer.getByRole('textbox');
  await field.fill('Was ist noch offen?');
  await composer.getByRole('button', { name: 'Senden', exact: true }).click();
  await field.fill('Und morgen?');
  const stop = composer.getByRole('button', { name: 'Stopp', exact: true });
  await stop.click();
  await expect(stop).toHaveAttribute('aria-busy', 'true');
  await expect(field).toHaveValue('Und morgen?');
});

test('a change proposed in the panel waits on its card beside the composer', async ({ page }) => {
  await openContractFixture(page, 'ki-panel');
  await page.evaluate(
    ([id, row]) => {
      window.uiContractKiWindows[id] = { messages: [row], hasOlder: false };
    },
    [PANEL_THREAD, proposedAnfrage] as const,
  );
  await page.getByRole('button', { name: 'Panel öffnen', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
  const card = panel.getByRole('region', { name: 'Vorschlag: Anfrage anlegen' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Heizung im Keller fällt aus')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Anfrage anlegen', exact: true })).toBeEnabled();
  await expect(panel.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeVisible();
});

for (const width of [375, 1280] as const) {
  test(`at ${width} px the job sheet keeps the task with its context and the draft at the bottom`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'ki-panel', { stylesheet: true });
    await page.evaluate(() => {
      window.uiContractKiReadsFail = 'not_found';
    });
    await page.getByRole('button', { name: 'Panel öffnen' }).click();
    const sheet = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
    await expect(sheet).toHaveCSS('width', width === 375 ? '375px' : '512px');
    await expect(sheet).toHaveCSS('border-left-width', width === 375 ? '0px' : '1px');
    const close = sheet.getByRole('button', { name: 'Schließen', exact: true });
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'none');
    await expect(close).toHaveCSS('opacity', '1');
    const layout = KI_PANEL_LAYOUT;
    const panel = sheet.locator(`[data-pattern="${layout.pattern}"]`);
    await expect
      .poll(() =>
        panel
          .locator('[data-pattern-region]')
          .evaluateAll((regions) => regions.map((region) => region.getAttribute('data-pattern-region'))),
      )
      .toEqual(layout[width].rows);
    await expect(panel.locator('[data-pattern-region="header"]')).toContainText(
      'Deine Fragen beziehen sich auf diesen Auftrag.',
    );
    const task = panel.locator('[data-pattern-region="conversation"]').getByRole('button', {
      name: 'Fasse diesen Auftrag zusammen.',
    });
    await expect(task).toBeInViewport();
    expect(await inactiveKiSuggestions(page)).toEqual([]);
    const greeting = panel.getByRole('heading', { name: /^Guten (Morgen|Tag|Abend), Tobias\.$/ });
    await expect(greeting).toHaveCSS('font-size', '24px');
    await expect(greeting).toHaveCSS('line-height', '26.4px');
    const composer = panel.locator('[data-pattern-region="composer"]');
    // The phone's light capture follows the dark desktop view. Check the settled token in both schemes.
    if (width === 375) {
      for (const colorScheme of ['dark', 'light'] as const) {
        await switchScheme(page, colorScheme);
        const foreground = await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement('span'));
          probe.style.color = 'var(--foreground)';
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        });
        await expect(task.getByText('Fasse diesen Auftrag zusammen.')).toHaveCSS('color', foreground);
        // The phone's one attach button, which offers a file or a photo.
        const icon = composer.getByRole('button', { name: 'Anhängen', exact: true }).locator('svg');
        await expect(icon).toHaveCSS('stroke', foreground);
      }
    }
    await expect
      .poll(() => composer.evaluate((region) => region.getBoundingClientRect().bottom))
      .toBe(await sheet.evaluate((dialog) => dialog.getBoundingClientRect().bottom));
    const input = composer.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
    await input.fill('Wo ist die Baustelle?');
    await expect(task).toHaveCount(0);
    await input.clear();
    await expect(task).toBeVisible();
    expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toEqual([]);
  });
}
