import { expect, test, type Page } from '@playwright/test';
import type { TurnEvent } from '@/components/ki/turn-client';
import { foundLine } from '@/lib/ai/tools/tool-lines';
import { KI_LIVE_PROTOCOL } from '@/lib/ai/live/events';
import type { AiQuestionRow, AiThreadWindow, AiTodoRow, AiToolRow } from '@/lib/ai/thread-types';
import { openContractFixture } from './open-fixture';

// The rows of the agent's work in a WerkFlow KI thread (werk-flow/werkflow-planning#533):
// a tool call shows while it runs, collapsed, and reads its input and result
// only once it is opened (brief non-negotiable 5); a question's answer is the
// person's next message; a to-do list ticks off in place. The fixture is the
// chat's own (tests/ui-contracts/ki-chat-boundaries.tsx).

const THREAD_A = '00000000-0000-4000-8000-0000000000c1';
const TOOL = 'Kunden und Einsatzorte';

const timeline = (page: Page) => page.getByRole('list', { name: 'Verlauf' });
/** A row of the agent's work with `label`; the running answer names its step too, and a card of checks holds rows. */
const workRow = (page: Page, label: string) =>
  timeline(page)
    .getByRole('listitem')
    .filter({ hasText: label })
    .filter({ hasNotText: 'WerkFlow KI' })
    .filter({ hasNotText: /\d+ Prüfungen/ });
const composer = (page: Page) => page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
const stopButton = (page: Page) =>
  page
    .getByRole('main')
    .locator('[data-pattern-region="composer"]')
    .getByRole('button', { name: 'Stopp', exact: true });
const detailReads = (page: Page) => page.evaluate(() => window.uiContractKiDetailReads.length);

/** Which item of the Verlauf holds the first entry with `text`; a turn's work counts as its answer's item. */
async function placeOf(page: Page, text: string): Promise<number> {
  const entries = await timeline(page).locator(':scope > li').allInnerTexts();
  return entries.findIndex((entry) => entry.includes(text));
}

/**
 * The turn's work stands inside its answer, under the speaker and above the text, as the ki-chat mockup's
 * `.m-a` draws it: `texts` in reading order within the item that holds the answer `text`.
 */
async function expectInAnswer(page: Page, answer: string, texts: readonly string[]): Promise<void> {
  const item = timeline(page).locator(':scope > li').filter({ hasText: answer });
  const read = await item.innerText();
  const places = [...texts, answer].map((text) => read.indexOf(text));
  expect(places, `${texts.join(', ')} inside the answer, above its text`).toEqual(
    places.toSorted((left, right) => left - right),
  );
  expect(places).not.toContain(-1);
}

async function emit(page: Page, event: TurnEvent): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  await page.evaluate((next) => window.uiContractKiTurn.emit?.(next), event);
}

const toolRow = (command: string, revision: 1 | 2, patch: Partial<AiToolRow> = {}): AiToolRow => ({
  key: `${command}:tool:1`,
  sequence: 3,
  role: 'tool',
  status: revision === 1 ? 'streaming' : 'complete',
  revision,
  label: TOOL,
  control: 'read',
  outcome: revision === 1 ? null : 'ok',
  doing: null,
  summary: null,
  source: null,
  hasDetail: revision === 2,
  approval: null,
  ...patch,
});

const question = (command: string): AiQuestionRow => ({
  key: `${command}:tool:1`,
  sequence: 3,
  role: 'question',
  status: 'complete',
  revision: 1,
  question: 'Welchen Kunden meinst du?',
  options: ['Müller Haustechnik', 'Müller Bau'],
});

const todo = (command: string, revision: number, firstDone: boolean): AiTodoRow => ({
  key: `${command}:plan`,
  sequence: 4,
  role: 'todo',
  status: 'complete',
  revision,
  steps: [
    { text: 'Kunden suchen', done: firstDone },
    { text: 'Antwort schreiben', done: false },
  ],
});

/**
 * Sends a message and saves it in a new chat; returns its command, which every key of the turn starts with.
 */
async function sendMessage(
  page: Page,
  text: string,
  { stylesheet = false }: { stylesheet?: boolean } = {},
): Promise<string> {
  await openContractFixture(page, 'ki-chat', { stylesheet });
  await composer(page).fill(text);
  await composer(page).press('Enter');
  await emit(page, {
    type: 'started',
    userItem: { id: 'u', sequence: 1 },
    assistantItem: { id: 'a', sequence: 2 },
  });
  const [call] = await page.evaluate(() => window.uiContractKiTurn.calls);
  return call?.commandId ?? '';
}

test("a running read waits on its answer's line, then shows as its row, collapsed, and reads its result only once opened", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractKiToolDetails = {};
  });
  const command = await sendMessage(page, 'Welche Kunden heißen Müller?');
  await emit(page, { type: 'row', row: toolRow(command, 1) });
  const row = workRow(page, TOOL);
  // The answer names the read once. The composer stops it.
  const busy = timeline(page).locator('[aria-busy="true"]');
  await expect(busy.getByRole('status')).toHaveText(`${TOOL} …`);
  await expect(busy).toHaveCount(1);
  await expect(busy.getByRole('button', { name: 'Stopp' })).toHaveCount(0);
  await expect(stopButton(page)).toBeEnabled();
  await expect(row).toHaveCount(0);

  await page.evaluate((key) => {
    window.uiContractKiToolDetails[key] = {
      input: { suche: 'Müller' },
      result: {
        kunden: [
          {
            kundeId: '34000000-0000-4000-8000-000000000001',
            name: { source: 'record_text', text: 'Müller Haustechnik' },
            kundennummer: { source: 'record_text', text: 'K-1001' },
            link: '/kunden/34000000-0000-4000-8000-000000000001',
          },
        ],
        gesamt: 3,
      },
    };
  }, `${command}:tool:1`);
  await emit(page, { type: 'row', row: toolRow(command, 2) });
  await emit(page, { type: 'text', delta: 'Ich habe drei Kunden gefunden.' });
  const opener = row.getByRole('button', { name: TOOL });
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  await expect(row).not.toContainText('läuft …');
  // The row stands inside the answer it led to, under its speaker and above its text.
  await expect(timeline(page).getByText('Ich habe drei Kunden gefunden.', { exact: true })).toBeVisible();
  await expectInAnswer(page, 'Ich habe drei Kunden gefunden.', ['WerkFlow KI', TOOL]);
  expect(await detailReads(page), 'a collapsed row reads no result').toBe(0);

  await opener.click();
  await expect(opener).toHaveAttribute('aria-expanded', 'true');
  await expect(row.getByText('suche: Müller', { exact: true })).toBeVisible();
  await expect(row.getByText('Müller Haustechnik · K-1001', { exact: true })).toBeVisible();
  await expect(row.getByRole('link', { name: 'Öffnen' })).toHaveAttribute(
    'href',
    '/kunden/34000000-0000-4000-8000-000000000001',
  );
  await expect(row.getByText('3 Treffer insgesamt', { exact: true })).toBeVisible();
  expect(await detailReads(page)).toBe(1);
  await opener.click();
  await expect(row.getByText('suche: Müller', { exact: true })).toHaveCount(0);
  await opener.press('Enter');
  await expect(opener).toHaveAttribute('aria-expanded', 'true');
});

test('a single search result keeps the query beside the count', async ({ page }) => {
  const command = await sendMessage(page, 'Welche Kunden heißen Müller?', { stylesheet: true });
  const result = foundLine(1, 'Kunde', 'Kunden', { suche: 'Müller' });
  await emit(page, { type: 'row', row: toolRow(command, 2, result) });
  await emit(page, { type: 'text', delta: 'Einer.' });
  await emit(page, { type: 'end', status: 'complete' });
  const name = '1 Kunde gefunden · nach „Müller“ gesucht';
  const line = timeline(page).getByRole('button', { name, exact: true }).getByText(name, { exact: true });
  await expect(line).toBeInViewport({ ratio: 1 });
  expect(await line.evaluate((text) => text.checkVisibility({ opacityProperty: true }))).toBe(true);
});

test('a saved read with the old verb and number names its button by the result', async ({ page }) => {
  const summary = 'AUF-2026-122 · Küche · Abfluss';
  const read = toolRow('stored', 2, { label: 'Auftrag lesen', summary });
  await page.addInitScript(
    ([id, row]) => {
      window.uiContractKiWindows = { [id]: { messages: [row], hasOlder: false } };
    },
    [THREAD_A, read] as const,
  );
  await openContractFixture(page, 'ki-chat');
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  await expect(
    timeline(page).getByRole('button', {
      name: 'Auftrag AUF-2026-122 gelesen · Küche · Abfluss',
      exact: true,
    }),
  ).toBeVisible();
});

test("two reads of a turn share one open card of checks with each one's line, and its sources open their records", async ({
  page,
}) => {
  const command = await sendMessage(page, 'Plan die Wärmepumpe Hoffmann ein.');
  const answer = timeline(page).getByRole('listitem').filter({ hasText: 'WerkFlow KI' });
  const job = { label: 'Auftrag AUF-2026-0138', href: '/auftraege/AUF-2026-0138' };
  // A record's own text may look like a link; inside the row's toggle and the chip it stays text.
  const title = 'Auftrag AUF-2026-0138 gelesen · [Wärmepumpe](/einstellungen) 9 kW installieren';
  await emit(page, {
    type: 'row',
    row: toolRow(command, 1, { label: 'Auftrag', doing: 'Liest den Auftrag' }),
  });
  await expect(answer.getByRole('status')).toHaveText('Liest den Auftrag …');
  await emit(page, {
    type: 'row',
    row: toolRow(command, 2, {
      label: 'Auftrag',
      summary: title,
      source: { ...job, label: '[Auftrag AUF-2026-0138](/einstellungen)' },
    }),
  });
  await emit(page, {
    type: 'row',
    row: toolRow(command, 2, {
      key: `${command}:tool:2`,
      sequence: 4,
      summary: '1 Kunde gefunden',
    }),
  });
  await emit(page, { type: 'text', delta: 'Murat ist am Montag frei.' });
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  const checks = timeline(page).getByRole('button', { name: /^2 Prüfungen/ });
  await expect(checks).toHaveAttribute('aria-expanded', 'true');
  await expect(checks).toContainText(`Auftrag, ${TOOL}`);
  await expect(workRow(page, 'Auftrag')).toContainText(
    'Auftrag AUF-2026-0138 gelesen · Wärmepumpe 9 kW installieren',
  );
  await expect(timeline(page).getByRole('link', { name: 'Wärmepumpe' })).toHaveCount(0);
  await expect(workRow(page, TOOL)).toContainText('1 Kunde gefunden');
  await expectInAnswer(page, 'Murat ist am Montag frei.', ['WerkFlow KI', '2 Prüfungen']);
  // The sources end the answer's own item, after its text, and open the record each read read.
  await expect(answer).toHaveText(/Murat ist am Montag frei\.Quelle\s*Auftrag AUF-2026-0138$/);
  await expect(answer.getByRole('link')).toHaveCount(1);
  await expect(answer.getByRole('link', { name: job.label })).toHaveAttribute('href', job.href);
  expect(await placeOf(page, 'Quelle'), 'no item of its own').toBe(
    await placeOf(page, 'Murat ist am Montag frei.'),
  );
  await checks.click();
  await expect(checks).toHaveAttribute('aria-expanded', 'false');
  await expect(timeline(page).getByText('1 Kunde gefunden', { exact: true })).toHaveCount(0);
});

// A second read folds the first into the card of checks once it is done (a running one waits on the answer's line).
test('a second read folds the first into the card of checks, and keyboard focus moves to its new opener', async ({
  page,
}) => {
  const command = await sendMessage(page, 'Plan die Wärmepumpe Hoffmann ein.');
  await emit(page, { type: 'row', row: toolRow(command, 2, { label: 'Auftrag' }) });
  await workRow(page, 'Auftrag').getByRole('button').focus();
  await emit(page, { type: 'row', row: toolRow(command, 2, { key: `${command}:tool:2`, sequence: 4 }) });
  await expect(timeline(page).getByRole('button', { name: /^2 Prüfungen/ })).toBeVisible();
  await expect(workRow(page, 'Auftrag').getByRole('button')).toBeFocused();
});

test('a second read folds the first into the card of checks and leaves focus outside the row where it is', async ({
  page,
}) => {
  const command = await sendMessage(page, 'Plan die Wärmepumpe Hoffmann ein.');
  await emit(page, { type: 'row', row: toolRow(command, 2, { label: 'Auftrag' }) });
  await workRow(page, 'Auftrag').getByRole('button').focus();
  await composer(page).focus();
  await emit(page, { type: 'row', row: toolRow(command, 2, { key: `${command}:tool:2`, sequence: 4 }) });
  await expect(timeline(page).getByRole('button', { name: /^2 Prüfungen/ })).toBeVisible();
  await expect(composer(page)).toBeFocused();
});

test('each check shows its state and its result', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const command = await sendMessage(page, 'Was kostet der Pufferspeicher?', { stylesheet: true });
  const checks = [
    ['Aufträge', 'ok', '1 Auftrag gefunden', 'done'],
    ['Preise', 'refused', 'Nicht erlaubt', 'problem'],
    ['Artikel', 'failed', 'Fehlgeschlagen', 'problem'],
    ['Angebot', 'not_run', 'Nicht ausgeführt', 'waiting'],
  ] as const;
  for (const [index, [label, outcome, result]] of checks.entries()) {
    await emit(page, {
      type: 'row',
      row: toolRow(command, 2, {
        key: `${command}:tool:${index + 1}`,
        sequence: index + 3,
        label,
        outcome,
        status: outcome === 'ok' ? 'complete' : 'failed',
        summary: outcome === 'ok' ? result : null,
      }),
    });
  }
  const header = timeline(page).getByRole('button', { name: /^4 Prüfungen/ });
  await expect(header).toHaveAttribute('aria-expanded', 'true');
  for (const [label, , result, family] of checks) {
    const opener = workRow(page, label).getByRole('button');
    await expect(opener.locator(`[data-slot="marker-disc"].glyph-${family}`)).toBeVisible();
    await expect(opener.getByText(result, { exact: true })).toBeVisible();
  }
});

test('a question waits for one tap, which sends the answer as the next message and marks it', async ({
  page,
}) => {
  const command = await sendMessage(page, 'Was steht bei Müller an?');
  await emit(page, { type: 'row', row: question(command) });
  const options = timeline(page).getByRole('group', { name: 'Antworten' });
  // While the turn that asked still runs, nothing can be answered yet.
  await expect(options.getByRole('button', { name: 'Müller Bau' })).toBeDisabled();
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(options.getByRole('button', { name: 'Müller Bau' })).toBeEnabled();

  await options.getByRole('button', { name: 'Müller Bau' }).click();
  // The answer shows as the person's message in the first frame, and the turn is a new command.
  await expect(
    timeline(page)
      .getByRole('listitem')
      .filter({ hasText: /^Müller Bau$/ }),
  ).toBeVisible();
  const calls = await page.evaluate(() => window.uiContractKiTurn.calls);
  expect(calls.map((call) => call.text)).toEqual(['Was steht bei Müller an?', 'Müller Bau']);
  expect(calls[1]?.threadId).toBe(calls[0]?.threadId);
  expect(calls[1]?.commandId).not.toBe(calls[0]?.commandId);
  await emit(page, {
    type: 'started',
    userItem: { id: 'u2', sequence: 4 },
    assistantItem: { id: 'a2', sequence: 5 },
  });
  await expect(options.getByRole('button', { name: 'Müller Bau' })).toHaveAttribute('aria-pressed', 'true');
  await expect(options.getByRole('button', { name: 'Müller Haustechnik' })).toBeDisabled();
});

test('a question about two customers keeps both records to open and „Kopieren“ for its answer', async ({
  page,
}) => {
  const command = await sendMessage(page, 'Was steht bei Müller an?');
  const customers = [
    { label: 'Kunde Müller Haustechnik', href: '/kunden/K-1001' },
    { label: 'Kunde Müller Bau', href: '/kunden/K-1002' },
  ];
  for (const [index, source] of customers.entries())
    await emit(page, {
      type: 'row',
      row: toolRow(command, 2, { key: `${command}:tool:${index + 1}`, sequence: index + 3, source }),
    });
  await emit(page, { type: 'text', delta: 'Es gibt zwei Müller.' });
  await emit(page, { type: 'row', row: { ...question(command), key: `${command}:tool:3`, sequence: 5 } });
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  for (const { label, href } of customers)
    await expect(timeline(page).getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'href',
      href,
    );
  await expect(timeline(page).getByRole('button', { name: 'Kopieren', exact: true })).toBeVisible();
});

test('a to-do list ticks off in place, and a saved thread opens with its rows', async ({ page }) => {
  const command = await sendMessage(page, 'Prüf die Kunden.');
  await emit(page, { type: 'row', row: todo(command, 1, false) });
  const plan = timeline(page).getByRole('list', { name: 'Plan' });
  await expect(plan.getByRole('listitem')).toHaveText(['Kunden suchen, offen', 'Antwort schreiben, offen']);
  // A live copy of the list arrives too: the higher revision stays, an older one changes nothing.
  await emit(page, { type: 'row', row: todo(command, 2, true) });
  await expect(plan.getByRole('listitem')).toHaveText([
    'Kunden suchen, erledigt',
    'Antwort schreiben, offen',
  ]);
  await expect.poll(() => page.evaluate(() => window.uiContractKiLive.emit !== null)).toBe(true);
  await page.evaluate((live) => window.uiContractKiLive.emit?.(live), {
    v: KI_LIVE_PROTOCOL,
    type: 'row' as const,
    command,
    row: todo(command, 1, false),
  });
  await expect(plan.getByRole('listitem')).toHaveText([
    'Kunden suchen, erledigt',
    'Antwort schreiben, offen',
  ]);
  await expect(plan).toHaveCount(1);
  const marker = (step: string) =>
    plan.getByRole('listitem').filter({ hasText: step }).locator('[data-slot="marker-disc"]');
  await expect(marker('Kunden suchen')).toHaveClass(/\bglyph-done\b/);
  await expect(marker('Antwort schreiben')).toHaveClass(/\bglyph-open\b/);
  const toggle = timeline(page).getByRole('button', { name: 'Plan', exact: true });
  await toggle.click();
  await expect(plan).toHaveCount(0);
  await toggle.click();
  await expect(plan).toBeVisible();

  const saved: AiThreadWindow = {
    messages: [
      {
        key: 's:user',
        sequence: 1,
        role: 'user',
        status: 'complete',
        text: 'Wer ist Müller?',
        failure: null,
      },
      { ...toolRow('s', 2), sequence: 2 },
      {
        key: 's:assistant',
        sequence: 3,
        role: 'assistant',
        status: 'complete',
        text: 'Zwei Kunden.',
        failure: null,
      },
    ],
    hasOlder: false,
  };
  await page.evaluate(
    ([id, value]) => {
      window.uiContractKiWindows[id] = value;
    },
    [THREAD_A, saved] as const,
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  await expect(timeline(page).getByRole('button', { name: TOOL })).toHaveAttribute('aria-expanded', 'false');
  await expectInAnswer(page, 'Zwei Kunden.', ['WerkFlow KI', TOOL]);
  expect(await placeOf(page, 'Wer ist Müller?')).toBeLessThan(await placeOf(page, TOOL));
  expect(await detailReads(page), 'a thread opens without its rows’ results').toBe(0);
});

test('a refused tap leaves the typed draft alone, shows why, and a second tap sends the same command', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-chat');
  const saved: AiThreadWindow = {
    messages: [
      { key: 'q:user', sequence: 1, role: 'user', status: 'complete', text: 'Was steht an?', failure: null },
      { key: 'q:assistant', sequence: 2, role: 'assistant', status: 'complete', text: '', failure: null },
      question('q'),
    ],
    hasOlder: false,
  };
  await page.evaluate(
    ([id, value]) => {
      window.uiContractKiWindows[id] = value;
    },
    [THREAD_A, saved] as const,
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  await composer(page).fill('Meine eigene Notiz');
  const options = timeline(page).getByRole('group', { name: 'Antworten' });
  await options.getByRole('button', { name: 'Müller Bau' }).click();
  const refusal = 'Eine andere Antwort wird gerade noch geschrieben. Warte, bis sie fertig ist.';
  await page.evaluate((message) => window.uiContractKiTurn.resolve?.({ kind: 'refused', message }), refusal);
  await expect(page.getByRole('main').getByText(refusal, { exact: true })).toBeVisible();
  await expect(composer(page)).toHaveValue('Meine eigene Notiz');
  await options.getByRole('button', { name: 'Müller Bau' }).click();
  const calls = await page.evaluate(() => window.uiContractKiTurn.calls);
  expect(calls.map((call) => call.text)).toEqual(['Müller Bau', 'Müller Bau']);
  expect(calls[1]?.commandId, 'the second tap is the same command').toBe(calls[0]?.commandId);
  await expect(composer(page)).toHaveValue('Meine eigene Notiz');
});

test('a saved thread says why a read was refused or broke off, and offers no second send after a draft', async ({
  page,
}) => {
  await openContractFixture(page, 'ki-chat');
  const saved: AiThreadWindow = {
    messages: [
      { key: 'r:user', sequence: 1, role: 'user', status: 'complete', text: 'Zeig es mir.', failure: null },
      { ...toolRow('r', 2, { outcome: 'refused', status: 'failed', hasDetail: false }), sequence: 2 },
      {
        key: 'r:assistant',
        sequence: 3,
        role: 'assistant',
        status: 'complete',
        text: 'Das darfst du nicht sehen.',
        failure: null,
      },
      { key: 'd:user', sequence: 4, role: 'user', status: 'complete', text: 'Leg es an.', failure: null },
      { ...toolRow('d', 2, { label: 'Anfrage vorbereiten', control: 'draft' }), sequence: 5 },
      { ...toolRow('d', 2, { key: 'd:tool:2', label: 'Anfragen' }), sequence: 6 },
      { ...toolRow('d', 1, { key: 'd:tool:3', label: 'Aufträge' }), sequence: 7 },
      {
        key: 'd:assistant',
        sequence: 8,
        role: 'assistant',
        status: 'failed',
        text: '',
        failure: 'Die Verbindung zu WerkFlow KI ist abgebrochen.',
      },
    ],
    hasOlder: false,
  };
  await page.evaluate(
    ([id, value]) => {
      window.uiContractKiWindows[id] = value;
    },
    [THREAD_A, saved] as const,
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  const refused = workRow(page, TOOL);
  await expect(refused.getByText('Nicht erlaubt', { exact: true })).toBeVisible();
  await expect(refused.getByRole('button')).toHaveCount(0);

  const stalled = workRow(page, 'Aufträge');
  await expect(stalled.getByText('Abgebrochen', { exact: true })).toBeVisible();
  await expect(stalled.locator('[data-slot="marker-disc"].glyph-waiting')).toHaveCount(1);
  await expect(timeline(page).locator('[aria-busy="true"]')).toHaveCount(0);

  await expect(
    timeline(page).getByRole('status').filter({ hasText: 'Die Antwort konnte nicht fertig werden' }),
  ).toContainText('Deine Frage ist gespeichert. Was schon angelegt wurde, siehst du oben.');
  // Sent again, the question would make its draft twice.
  await expect(timeline(page).getByRole('button', { name: 'Erneut senden' })).toHaveCount(0);
});
