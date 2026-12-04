import { expect, test } from '@playwright/test';
import type { AiToolRow } from '@/lib/ai/thread-types';
import { PANEL_THREAD } from './ki-panel-thread';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI panel of a job page (werk-flow/werkflow-planning#540) is the
// chat of `/ki`: a change WerkFlow KI proposed in its thread waits on the
// same card, in place of the panel's composer (werk-flow/werkflow-planning#536).

const proposedAnfrage: AiToolRow = {
  key: 'k:tool:1',
  sequence: 2,
  role: 'tool',
  status: 'complete',
  revision: 2,
  label: 'Anfrage anlegen',
  control: 'confirm',
  outcome: 'ok',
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

test('a change proposed in the panel waits on its card in place of the composer', async ({ page }) => {
  await openContractFixture(page, 'ki-panel');
  await page.evaluate(
    ([id, row]) => {
      window.uiContractKiWindows[id] = { messages: [row], hasOlder: false };
    },
    [PANEL_THREAD, proposedAnfrage] as const,
  );
  await page.getByRole('button', { name: 'Panel öffnen', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'WerkFlow KI', exact: true });
  const card = panel.getByRole('region', { name: 'Änderung von WerkFlow KI' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Heizung im Keller fällt aus')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Bestätigen', exact: true })).toBeEnabled();
  await expect(panel.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeHidden();
});
