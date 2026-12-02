import { expect, test, type Page } from '@playwright/test';
import type { AiApprovalCard, AiToolRow } from '@/lib/ai/thread-types';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A WerkFlow KI change card (werk-flow/werkflow-planning#536) stands in for the
// composer while it waits. A decision shows in its first frame: the chosen
// button is busy and the other one waits, so no second decision can follow.
// A refused or broken-off decision keeps the card with its reason. The
// fixture is the chat's own (tests/ui-contracts/ki-chat-boundaries.tsx).

const THREAD_A = '00000000-0000-4000-8000-0000000000c1';

const card = (state: AiApprovalCard['state']): AiToolRow => ({
  key: 'k:tool:1',
  sequence: 2,
  role: 'tool',
  status: 'complete',
  revision: state === 'pending' ? 2 : 3,
  label: 'Anfrage anlegen',
  control: 'confirm',
  outcome: 'ok',
  hasDetail: false,
  approval: {
    id: '00000000-0000-4000-8000-0000000000e1',
    state,
    expiresAt: '2099-01-01T00:00:00.000Z',
    title: 'Neue Anfrage: Heizung fällt aus',
    fields: [{ label: 'Beschreibung', value: 'Erste Zeile\n[Link](/kunden) **fett**' }],
    result: state === 'executed' ? { label: 'Anfrage', href: '/anfragen/1' } : null,
  },
});

async function openWaitingCard(page: Page): Promise<void> {
  await openContractFixture(page, 'ki-chat');
  await page.evaluate(
    ([id, row]) => {
      window.uiContractKiWindows[id] = { messages: [row], hasOlder: false };
    },
    [THREAD_A, card('pending')] as const,
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
}

const waiting = (page: Page) => page.getByRole('region', { name: 'Änderung von WerkFlow KI' });

test('the waiting card replaces the composer and shows its values as plain text with their lines', async ({
  page,
}) => {
  await openWaitingCard(page);
  await expect(waiting(page)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeHidden();
  await expect(waiting(page).getByText('[Link](/kunden) **fett**')).toBeVisible();
  await expect(waiting(page).getByRole('link')).toHaveCount(0);
});

test('a decision shows in its first frame, locks the other button, and lands as the decided card', async ({
  page,
}) => {
  await openWaitingCard(page);
  await page.evaluate((row) => {
    window.uiContractKiDecided = { approve: [row] };
  }, card('executed'));
  await waiting(page).getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await expect(waiting(page).getByRole('button', { name: 'Bestätigen', exact: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await expect(waiting(page).getByRole('button', { name: 'Ablehnen', exact: true })).toBeDisabled();
  await answerHeldWrite(page, null);
  await expect(page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
});

test('a decision that breaks off keeps the card with its reason and both buttons', async ({ page }) => {
  await openWaitingCard(page);
  await waiting(page).getByRole('button', { name: 'Ablehnen', exact: true }).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await answerHeldWrite(page, 'throw');
  await expect(waiting(page).getByText('Deine Entscheidung konnte nicht gespeichert werden.')).toBeVisible();
  await expect(waiting(page).getByRole('button', { name: 'Ablehnen', exact: true })).toBeEnabled();
  await expect(waiting(page).getByRole('button', { name: 'Bestätigen', exact: true })).toBeEnabled();
});
