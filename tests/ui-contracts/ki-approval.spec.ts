import { expect, test, type Page } from '@playwright/test';
import type { AiApprovalCard, AiToolRow } from '@/lib/ai/thread-types';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A WerkFlow KI change card (werk-flow/werkflow-planning#536) stands in for the
// composer while it waits. A decision shows in its first frame: the chosen
// button is busy and the other one waits, so no second decision can follow.
// A refused or broken-off decision keeps the card with its reason. The
// fixture is the chat's own (tests/ui-contracts/ki-chat-boundaries.tsx).

const THREAD_A = '00000000-0000-4000-8000-0000000000c1';
const THREAD_B = '00000000-0000-4000-8000-0000000000c2';

const card = (state: AiApprovalCard['state'], expiresAt = '2099-01-01T00:00:00.000Z'): AiToolRow => ({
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
    expiresAt,
    title: 'Neue Anfrage: Heizung fällt aus',
    fields: [{ label: 'Beschreibung', value: 'Erste Zeile\n[Link](/kunden) **fett**' }],
    result: state === 'executed' ? { label: 'Anfrage', href: '/anfragen/1' } : null,
  },
});

async function openWaitingCard(page: Page, waiting = card('pending')): Promise<void> {
  await openContractFixture(page, 'ki-chat');
  await page.evaluate(
    ([id, row]) => {
      window.uiContractKiWindows[id] = { messages: [row], hasOlder: false };
    },
    [THREAD_A, waiting] as const,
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

test('a decision on its way keeps its card when the card expires, and its failure stays in view', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-03T10:00:00.000Z') });
  await openWaitingCard(page, card('pending', '2026-12-03T10:00:30.000Z'));
  const approve = waiting(page).getByRole('button', { name: 'Bestätigen', exact: true });
  await approve.click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await page.clock.fastForward('02:00');
  await expect(approve).toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'throw');
  // Settled and expired, the waiting card leaves (the thread keeps its expired row); the composer comes
  // back with the failure above it.
  await expect(page.getByRole('button', { name: 'Bestätigen', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: 'Verlauf' }).getByText('Abgelaufen, nichts angelegt'),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Deine Entscheidung konnte nicht gespeichert werden.' }),
  ).toBeVisible();
});

test('a refusal that carries the card shows the card as it reads now and the reason', async ({ page }) => {
  await openWaitingCard(page);
  await page.evaluate((row) => {
    window.uiContractKiDecided = { approve: [row] };
  }, card('executed'));
  await waiting(page).getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await answerHeldWrite(page, 'card_changed');
  await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Die Karte hat sich geändert. Prüf sie noch einmal.' }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeVisible();
});

test('a decision on its way stays with its own chat: another chat shows no card, and back it is still busy', async ({
  page,
}) => {
  await openWaitingCard(page);
  await page.evaluate((row) => {
    window.uiContractKiDecided = { approve: [row] };
  }, card('executed'));
  await waiting(page).getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  const chats = page.getByRole('complementary', { name: 'Chats' });
  await chats.getByRole('link', { name: 'Entlüften' }).click();
  await expect(page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bestätigen', exact: true })).toHaveCount(0);
  await chats.getByRole('link', { name: 'Material für die Heizung' }).click();
  await expect(waiting(page).getByRole('button', { name: 'Bestätigen', exact: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await expect(waiting(page).getByRole('button', { name: 'Ablehnen', exact: true })).toBeDisabled();
  await answerHeldWrite(page, null);
  await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
});

/** The two chats of the fixture, with the changes the list's read found waiting in the first. */
async function listChats(page: Page, firstWaiting: readonly string[]): Promise<void> {
  await page.addInitScript(
    ([a, b, waits]) => {
      window.uiContractKiListedThreads = [
        {
          id: a,
          title: 'Material für die Heizung',
          updatedAt: '2026-11-26T09:00:00.000Z',
          preview: null,
          waiting: waits.map((key) => ({ key, expiresAt: '2099-01-01T00:00:00.000Z' })),
        },
        { id: b, title: 'Entlüften', updatedAt: '2026-11-25T09:00:00.000Z', preview: null, waiting: [] },
      ];
    },
    [THREAD_A, THREAD_B, firstWaiting] as const,
  );
}

const chatRow = (page: Page, title: string) =>
  page.getByRole('complementary', { name: 'Chats' }).getByRole('link', { name: title });

test('a decided card clears its chat’s „Wartet auf dich“ in the list, also once another chat is open', async ({
  page,
}) => {
  await listChats(page, ['k:tool:1']);
  await openWaitingCard(page);
  const row = chatRow(page, 'Material für die Heizung');
  await expect(row).toHaveAccessibleDescription(/Wartet auf dich/);
  await page.evaluate((decided) => {
    window.uiContractKiDecided = { approve: [decided] };
  }, card('executed'));
  await waiting(page).getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await answerHeldWrite(page, null);
  await expect(row).not.toHaveAccessibleDescription(/Wartet auf dich/);
  await chatRow(page, 'Entlüften').click();
  await expect(chatRow(page, 'Entlüften')).toHaveAttribute('aria-current', 'page');
  await expect(row).not.toHaveAccessibleDescription(/Wartet auf dich/);
  // Opened again, the chat reads anew; a read that fails keeps what its rows last showed.
  await page.evaluate(() => {
    window.uiContractKiReadsFail = 'background_read_failed';
  });
  await row.click();
  await expect(row).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Der Chat konnte nicht geladen werden' }),
  ).toBeVisible();
  await expect(row).not.toHaveAccessibleDescription(/Wartet auf dich/);
});

test('a decided card’s chat shows no „Wartet auf dich“ while its next message runs', async ({ page }) => {
  await listChats(page, ['k:tool:1']);
  await openWaitingCard(page);
  await page.evaluate((decided) => {
    window.uiContractKiDecided = { approve: [decided] };
  }, card('executed'));
  await waiting(page).getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await answerHeldWrite(page, null);
  const row = chatRow(page, 'Material für die Heizung');
  await expect(row).not.toHaveAccessibleDescription(/Wartet auf dich/);
  const message = page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
  await message.fill('Danke, und jetzt?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  await page.evaluate(() =>
    window.uiContractKiTurn.emit?.({
      type: 'started',
      userItem: { id: 'item-3', sequence: 3 },
      assistantItem: { id: 'item-4', sequence: 4 },
    }),
  );
  // The turn runs and its line is the new question; the decided change still waits no more.
  await expect(row).toHaveAccessibleDescription(/Danke, und jetzt\?/);
  await expect(row).not.toHaveAccessibleDescription(/Wartet auf dich/);
});

test('a card the list did not know shows its chat’s „Wartet auf dich“ once read, also once another chat is open', async ({
  page,
}) => {
  await listChats(page, []);
  await openWaitingCard(page);
  const row = chatRow(page, 'Material für die Heizung');
  await expect(waiting(page)).toBeVisible();
  await expect(row).toHaveAccessibleDescription(/Wartet auf dich/);
  await chatRow(page, 'Entlüften').click();
  await expect(chatRow(page, 'Entlüften')).toHaveAttribute('aria-current', 'page');
  await expect(row).toHaveAccessibleDescription(/Wartet auf dich/);
});

test('a waiting change older than the read rows keeps its chat’s „Wartet auf dich“', async ({ page }) => {
  // The list's read found an older change waiting; the rows the chat reads hold only a decided one.
  await listChats(page, ['alt:tool:1']);
  await openWaitingCard(page, card('executed'));
  await expect(page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' })).toBeVisible();
  await expect(chatRow(page, 'Material für die Heizung')).toHaveAccessibleDescription(/Wartet auf dich/);
});

for (const first of ['Material für die Heizung', 'Entlüften'] as const) {
  test(`two chats decide at once, and the one in „${first}“ settling first leaves the other busy`, async ({
    page,
  }) => {
    const threads = { 'Material für die Heizung': THREAD_A, Entlüften: THREAD_B } as const;
    await openContractFixture(page, 'ki-chat');
    await page.evaluate(
      ([ids, row, decided]) => {
        for (const id of ids) window.uiContractKiWindows[id] = { messages: [row], hasOlder: false };
        window.uiContractKiDecided = { approve: [decided] };
      },
      [[THREAD_A, THREAD_B], card('pending'), card('executed')] as const,
    );
    const chats = page.getByRole('complementary', { name: 'Chats' });
    const approve = waiting(page).getByRole('button', { name: 'Bestätigen', exact: true });
    for (const title of ['Material für die Heizung', 'Entlüften'] as const) {
      await chats.getByRole('link', { name: title }).click();
      await approve.click();
      await expect(approve).toHaveAttribute('aria-busy', 'true');
    }
    const settle = (title: keyof typeof threads) =>
      page.evaluate((id) => window.uiContractKiHeld[id]?.(null), threads[title]);
    const other = first === 'Entlüften' ? 'Material für die Heizung' : 'Entlüften';
    await settle(first);
    await chats.getByRole('link', { name: other }).click();
    await expect(approve).toHaveAttribute('aria-busy', 'true');
    await expect(waiting(page).getByRole('button', { name: 'Ablehnen', exact: true })).toBeDisabled();
    await settle(other);
    await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
    await chats.getByRole('link', { name: first }).click();
    await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
  });
}
