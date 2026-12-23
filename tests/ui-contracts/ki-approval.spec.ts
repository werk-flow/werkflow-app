import { expect, test, type Page } from '@playwright/test';
import type { AiApprovalCard, AiToolRow } from '@/lib/ai/thread-types';
import { expectPrimaryActions } from '../audit/support/primary-actions';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A WerkFlow KI change card (werk-flow/werkflow-planning#536,
// werk-flow/werkflow-planning#862) waits below its turn's answer while the
// composer stays. Its button says what confirming does; „Ändern“ hands back to
// the composer, and a new message declines the card. A decision shows in its
// first frame: the button is busy and „Ändern“ waits, so no second decision
// can follow. A refused or broken-off decision keeps the card with its reason. The fixture is the chat's own
// (tests/ui-contracts/ki-chat-boundaries.tsx).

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
  doing: null,
  summary: null,
  source: null,
  hasDetail: false,
  approval: {
    id: '00000000-0000-4000-8000-0000000000e1',
    state,
    expiresAt,
    title: 'Neue Anfrage: Heizung fällt aus',
    fields: [
      { label: 'Beschreibung', value: 'Erste Zeile\n[Link](/kunden) **fett**' },
      { label: 'Telefon', value: '0711 12345', check: 'phone' },
    ],
    result: state === 'executed' ? { label: 'Anfrage', href: '/anfragen/1' } : null,
  },
});

async function openWaitingCard(page: Page, waiting = card('pending'), stylesheet = false): Promise<void> {
  await openContractFixture(page, 'ki-chat', { stylesheet });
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

const waiting = (page: Page) => page.getByRole('region', { name: 'Vorschlag: Anfrage anlegen' });
const confirm = (page: Page) => waiting(page).getByRole('button', { name: 'Anfrage anlegen', exact: true });
const edit = (page: Page) => waiting(page).getByRole('button', { name: 'Ändern', exact: true });
const composer = (page: Page) => page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });

test('the waiting card stands in the thread beside the composer, its values plain text with their lines', async ({
  page,
}) => {
  await openWaitingCard(page);
  await expect(
    page.getByRole('list', { name: 'Verlauf' }).getByRole('region', { name: 'Vorschlag: Anfrage anlegen' }),
  ).toBeVisible();
  await expect(composer(page)).toBeVisible();
  await expect(waiting(page).getByText('[Link](/kunden) **fett**')).toBeVisible();
  await expect(waiting(page).getByRole('link')).toHaveCount(0);
  await expect(waiting(page).getByText('noch nicht angelegt')).toBeVisible();
});

/** The role's line that WerkFlow KI can be wrong, wherever the width puts it. */
const DISCLAIMER = /^WerkFlow KI kann sich irren\./;
const disclaimer = (page: Page) => page.getByRole('main').getByText(DISCLAIMER).filter({ visible: true });
const composerRegion = (page: Page) => page.getByRole('main').locator('[data-pattern-region="composer"]');

test('the desktop shows the disclaimer under the composer; the phone after the last reply, clear of the clock', async ({
  page,
}) => {
  await openWaitingCard(page, card('pending'), true);
  await expect(composerRegion(page).getByText(DISCLAIMER)).toBeVisible();
  await expect(disclaimer(page)).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(composerRegion(page).getByText(DISCLAIMER)).toBeHidden();
  await expect(disclaimer(page)).toHaveCount(1);
  const thread = await page.getByRole('list', { name: 'Verlauf' }).boundingBox();
  const line = await disclaimer(page).boundingBox();
  expect(thread && line && line.y >= thread.y + thread.height).toBe(true);
  await expect(disclaimer(page).getByRole('button', { name: 'Hinweise' })).toBeVisible();
});

test('a typed message is the one filled action: the card confirms from an outline button meanwhile', async ({
  page,
}, testInfo) => {
  await openWaitingCard(page, card('pending'), true);
  await expectPrimaryActions(page, 'ki-approval:waiting', testInfo);
  await composer(page).fill('Lieber morgen');
  await expectPrimaryActions(page, 'ki-approval:drafting', testInfo);
  await expect(confirm(page)).toBeEnabled();
});

test('a change of the card that expired keeps its state beside the change that still waits', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-chat');
  const expired = { ...card('pending', '2000-01-01T00:00:00.000Z'), key: 'k:tool:2', sequence: 3 };
  if (expired.approval)
    expired.approval = { ...expired.approval, id: '00000000-0000-4000-8000-0000000000e3' };
  await page.evaluate(
    ([id, rows]) => {
      window.uiContractKiWindows[id] = { messages: [...rows], hasOlder: false };
    },
    [THREAD_A, [card('pending'), expired]] as const,
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  await expect(confirm(page)).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Verlauf' }).getByRole('region', { name: 'Änderung von WerkFlow KI' }),
  ).toContainText('Abgelaufen');
});

test('a phone number the tool marked shows its warning on the card', async ({ page }) => {
  await openWaitingCard(page);
  await expect(
    waiting(page)
      .getByRole('list', { name: 'Vor dem Bestätigen' })
      .getByText('Die Telefonnummer ist ungeprüft, bis du sie mit der Quelle verglichen hast.'),
  ).toBeVisible();
});

test('„Ändern“ hands back to the composer with its draft', async ({ page }) => {
  await openWaitingCard(page);
  await composer(page).fill('Bitte erst morgen');
  await edit(page).click();
  await expect(composer(page)).toBeFocused();
  await expect(composer(page)).toHaveValue('Bitte erst morgen');
});

test('a new message takes the buttons off the card in its first frame, and the card reads „Abgelehnt“', async ({
  page,
}) => {
  await openWaitingCard(page);
  await composer(page).fill('Lieber morgen');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Anfrage anlegen', exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  await page.evaluate((row) => {
    window.uiContractKiTurn.emit?.({
      type: 'started',
      userItem: { id: 'item-3', sequence: 3 },
      assistantItem: { id: 'item-4', sequence: 4 },
    });
    window.uiContractKiTurn.emit?.({ type: 'row', row });
  }, card('denied'));
  await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Abgelehnt')).toBeVisible();
});

/** A goods receipt waiting after 60 long messages, so scrolling to the top takes it out of the render. */
const RECEIPT: AiToolRow = {
  key: 'k:tool:1',
  sequence: 61,
  role: 'tool',
  status: 'complete',
  revision: 2,
  label: 'Wareneingang vorschlagen',
  control: 'confirm',
  outcome: 'ok',
  doing: null,
  summary: null,
  source: null,
  hasDetail: false,
  approval: {
    id: '00000000-0000-4000-8000-0000000000e2',
    state: 'pending',
    expiresAt: '2099-01-01T00:00:00.000Z',
    title: 'Wareneingang von Musterhandel',
    fields: [{ label: 'Bestellung', value: 'BES-2026-014' }],
    kind: 'goods_receipt',
    receipt: {
      lines: [
        {
          orderLineId: 'line-1',
          label: 'Heizkörperventil',
          quantity: 10,
          unit: 'basis',
          orderUnit: null,
          baseUnit: 'Stück',
          open: 10,
          marks: [],
        },
      ],
      notes: [],
    },
    result: null,
  },
};

for (const [kind, labels] of [
  ['request', ['Kurzbeschreibung', 'Dringlichkeit']],
  ['memory', ['Entfällt', 'Neu']],
  ['goods_receipt', ['Bestellung', 'In das Lager', 'Lieferschein']],
] as const) {
  test(`the ${kind} proposal keeps its longest labels intact and leaves room for values at 375 px`, async ({
    page,
  }) => {
    const row = kind === 'goods_receipt' ? RECEIPT : card('pending');
    if (!row.approval) throw new Error('Missing proposal');
    await openWaitingCard(
      page,
      {
        ...row,
        approval: {
          ...row.approval,
          ...(kind === 'memory' ? { kind } : {}),
          fields: labels.map((label) => ({ label, value: 'Wärmepumpe im Technikraum prüfen' })),
        },
      },
      true,
    );
    await page.setViewportSize({ width: 375, height: 812 });
    const list = page.getByRole('list', { name: 'Verlauf' }).locator('dl');
    await expect(list.locator('dt')).toHaveText([...labels]);
    for (const term of await list.locator('dt').all()) {
      expect(
        await term.evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects().length === 1;
        }),
      ).toBe(true);
    }
    const values = list.locator('dd');
    await expect(values).toHaveCount(labels.length);
    for (const value of await values.all())
      expect((await value.boundingBox())?.width).toBeGreaterThanOrEqual(150);
    expect(await list.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
}

test('a corrected receipt quantity stays when the card scrolls out of view and back, and goes with the decision', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  await page.evaluate(
    ([id, receipt]) => {
      const paragraph = 'Prüf den Anlagendruck am Wärmeerzeuger und entlüfte die Heizkörper im Obergeschoss.';
      const history = Array.from({ length: 60 }, (_, index) => ({
        key: `h${index}:${index % 2 === 0 ? 'user' : 'assistant'}`,
        sequence: index + 1,
        role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
        status: 'complete' as const,
        text: index % 2 === 0 ? `Frage ${index}` : [paragraph, paragraph, paragraph].join('\n\n'),
        failure: null,
      }));
      window.uiContractKiWindows[id] = { messages: [...history, receipt], hasOlder: false };
    },
    [THREAD_A, RECEIPT] as const,
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  const receipt = page.getByRole('region', { name: 'Vorschlag: Wareneingang buchen' });
  const quantity = receipt.getByRole('textbox', { name: 'Menge von Heizkörperventil' });
  await quantity.fill('3');
  const body = page.getByRole('main').locator('[data-page-body]');
  await body.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(receipt).toHaveCount(0);
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(quantity).toHaveValue('3');
  await receipt.getByRole('button', { name: 'Wareneingang buchen', exact: true }).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toMatchObject({
    corrections: {
      [RECEIPT.approval?.id ?? '']: [{ bestellpositionId: 'line-1', einheit: 'basis', menge: 3 }],
    },
  });
});

test('a decision shows in its first frame, locks „Ändern“, and lands as the decided card', async ({
  page,
}) => {
  await openWaitingCard(page);
  await page.evaluate((row) => {
    window.uiContractKiDecided = { approve: [row] };
  }, card('executed'));
  await confirm(page).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await expect(confirm(page)).toHaveAttribute('aria-busy', 'true');
  await expect(edit(page)).toBeDisabled();
  await answerHeldWrite(page, null);
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
});

test('a decision that breaks off keeps the card with its reason and both buttons', async ({ page }) => {
  await openWaitingCard(page);
  await confirm(page).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await answerHeldWrite(page, 'throw');
  await expect(waiting(page).getByText('Deine Entscheidung konnte nicht gespeichert werden.')).toBeVisible();
  await expect(edit(page)).toBeEnabled();
  await expect(confirm(page)).toBeEnabled();
});

test('a decision on its way keeps its card when the card expires, and its failure stays in view', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-03T10:00:00.000Z') });
  await openWaitingCard(page, card('pending', '2026-12-03T10:00:30.000Z'));
  const approve = confirm(page);
  await approve.click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await page.clock.fastForward('02:00');
  await expect(approve).toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'throw');
  // Settled and expired, the card stops waiting and shows as expired; the failure stands above the composer.
  await expect(page.getByRole('button', { name: 'Anfrage anlegen', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: 'Verlauf' }).getByText('Abgelaufen, nichts angelegt'),
  ).toBeVisible();
  await expect(composer(page)).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Deine Entscheidung konnte nicht gespeichert werden.' }),
  ).toBeVisible();
});

test('a decision that fails after a newer card arrived keeps its failure in view above the composer', async ({
  page,
}) => {
  await openWaitingCard(page);
  await confirm(page).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await composer(page).fill('Und noch eine Anfrage');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  const earlier = card('pending');
  const newer: AiToolRow = {
    ...earlier,
    key: 'm:tool:1',
    sequence: 5,
    approval: earlier.approval && { ...earlier.approval, id: '00000000-0000-4000-8000-0000000000e3' },
  };
  await page.evaluate((row) => {
    window.uiContractKiTurn.emit?.({
      type: 'started',
      userItem: { id: 'item-3', sequence: 3 },
      assistantItem: { id: 'item-4', sequence: 4 },
    });
    window.uiContractKiTurn.emit?.({ type: 'row', row });
    window.uiContractKiTurn.emit?.({ type: 'end', status: 'complete' });
    window.uiContractKiTurn.resolve?.({ kind: 'answered' });
  }, newer);
  await answerHeldWrite(page, 'throw');
  await expect(confirm(page)).toBeEnabled();
  await expect(waiting(page).getByText('Deine Entscheidung konnte nicht gespeichert werden.')).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Deine Entscheidung konnte nicht gespeichert werden.' }),
  ).toBeVisible();
});

test('a refusal that carries the card shows the card as it reads now and the reason', async ({ page }) => {
  await openWaitingCard(page);
  await page.evaluate((row) => {
    window.uiContractKiDecided = { approve: [row] };
  }, card('executed'));
  await confirm(page).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  await answerHeldWrite(page, 'card_changed');
  await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Die Karte hat sich geändert. Prüf sie noch einmal.' }),
  ).toBeVisible();
  await expect(composer(page)).toBeVisible();
});

test('a decision on its way stays with its own chat: another chat shows no card, and back it is still busy', async ({
  page,
}) => {
  await openWaitingCard(page);
  await page.evaluate((row) => {
    window.uiContractKiDecided = { approve: [row] };
  }, card('executed'));
  await confirm(page).click();
  await expectHeldWrite(page, 'decide-ki-changes');
  const chats = page.getByRole('complementary', { name: 'Chats' });
  await chats.getByRole('link', { name: 'Entlüften' }).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Anfrage anlegen', exact: true })).toHaveCount(0);
  await chats.getByRole('link', { name: 'Material für die Heizung' }).click();
  await expect(confirm(page)).toHaveAttribute('aria-busy', 'true');
  await expect(edit(page)).toBeDisabled();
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
          createdAt: '2026-11-26T09:00:00.000Z',
          updatedAt: '2026-11-26T09:00:00.000Z',
          preview: null,
          waiting: waits.map((key) => ({ key, expiresAt: '2099-01-01T00:00:00.000Z' })),
        },
        {
          id: b,
          title: 'Entlüften',
          createdAt: '2026-11-25T09:00:00.000Z',
          updatedAt: '2026-11-25T09:00:00.000Z',
          preview: null,
          waiting: [],
        },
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
  await confirm(page).click();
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
  await confirm(page).click();
  await answerHeldWrite(page, null);
  const row = chatRow(page, 'Material für die Heizung');
  await expect(row).not.toHaveAccessibleDescription(/Wartet auf dich/);
  const message = composer(page);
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
  await expect(composer(page)).toBeVisible();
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
    const approve = confirm(page);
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
    await expect(edit(page)).toBeDisabled();
    await settle(other);
    await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
    await chats.getByRole('link', { name: first }).click();
    await expect(page.getByRole('list', { name: 'Verlauf' }).getByText('Angelegt')).toBeVisible();
  });
}
