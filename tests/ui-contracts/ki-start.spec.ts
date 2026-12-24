import { expect, test, type Locator, type Page } from '@playwright/test';
import type { TurnEvent } from '@/components/ki/turn-client';
import type { AiThreadSummary } from '@/lib/ai/thread-types';
import type { KiStarter } from '@/lib/ui/ki-starters';
import { KI_DISCLAIMER, KI_LEAD } from '@/lib/ui/ki-notes';
import { kiComposer } from '../golden/support/steps/ki';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI start (werk-flow/werkflow-planning#862): the greeting goes by the Berlin hour and the
// person's first name, the phone lists the four newest chats with „Alle N“ and a history button that show
// every one, and the desktop's composer names what the chat prepares.

const chat = (n: number, updatedAt: string): AiThreadSummary => ({
  id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  title: `Chat ${n}`,
  createdAt: updatedAt,
  updatedAt,
  preview: `Zeile ${n}`,
  waiting: [],
});
/** Eight chats of this morning, newest first. */
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
  chat(n, new Date(Date.UTC(2026, 11, 16, 9 - n)).toISOString()),
);

async function openStart(page: Page, width: number, threads?: AiThreadSummary[]): Promise<void> {
  // 10:00 in Berlin.
  await page.clock.install({ time: new Date('2026-12-16T09:00:00.000Z') });
  await page.setViewportSize({ width, height: 812 });
  if (threads)
    await page.addInitScript((listed) => {
      window.uiContractKiListedThreads = listed;
    }, threads);
  await openContractFixture(page, 'ki-chat', {
    stylesheet: true,
    // What the app shell leaves free on a phone's first line for its search and report (app-shell.tsx).
    extraCss: '@media (width < 48rem) { main { --shell-actions: 5rem; } }',
  });
}

/** The phone start's „Letzte Chats“ and its chat links. */
const recent = (page: Page) => page.getByRole('region', { name: 'Letzte Chats' });
const recentLinks = (page: Page) => recent(page).getByRole('navigation', { name: 'Chats' }).getByRole('link');
const composer = (page: Page) => page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });

async function emit(page: Page, event: TurnEvent): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  await page.evaluate((next) => window.uiContractKiTurn.emit?.(next), event);
}

test('the start greets the person by name and the Berlin hour, and the greeting follows the clock', async ({
  page,
}) => {
  await openStart(page, 1280);
  const greeting = page.getByRole('heading', { level: 2, name: /^Guten / });
  await expect(greeting).toHaveText('Guten Morgen, Tobias.');
  // 11:00 in Berlin: the next minute's tick greets the day.
  await page.clock.fastForward('01:00:00');
  await expect(greeting).toHaveText('Guten Tag, Tobias.');
});

test('the phone start lists the four newest chats, and „Alle 8“ shows every one and goes to them', async ({
  page,
}) => {
  await openStart(page, 375, EIGHT);
  await expect(recentLinks(page)).toHaveText([/^Chat 1/, /^Chat 2/, /^Chat 3/, /^Chat 4/]);
  await recent(page).getByRole('button', { name: 'Alle 8' }).click();
  await expect(recentLinks(page)).toHaveCount(8);
  await expect(recent(page).getByRole('button', { name: /^Alle / })).toHaveCount(0);
  await expect(recent(page)).toBeFocused();
});

test("the phone header's history button shows every chat; the desktop keeps its column instead", async ({
  page,
}) => {
  await openStart(page, 375, EIGHT);
  const history = page.getByRole('button', { name: 'Alle Chats' });
  await expect(history.locator('svg')).toHaveCSS('width', '22px');
  await history.click();
  await expect(recentLinks(page)).toHaveCount(8);
  await expect(recent(page)).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 812 });
  await expect(page.getByRole('button', { name: 'Alle Chats' })).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Chats' }).getByRole('link')).toHaveCount(8);
});

test('four chats or fewer need no „Alle N“', async ({ page }) => {
  await openStart(page, 375);
  await expect(recentLinks(page)).toHaveCount(2);
  await expect(recent(page).getByRole('button', { name: /^Alle / })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Alle Chats' })).toBeVisible();
});

test('a new chat counts toward „Alle N“ and leads the four newest', async ({ page }) => {
  await openStart(page, 375, EIGHT);
  await composer(page).fill('Welche Aufträge sind offen?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'item-1', sequence: 1 },
    assistantItem: { id: 'item-2', sequence: 2 },
  });
  await page.getByRole('button', { name: 'Alle Chats' }).click();
  await expect(recent(page).getByRole('button', { name: 'Alle 9' })).toBeVisible();
  await expect(recentLinks(page)).toHaveText([
    /^Welche Aufträge sind offen\?/,
    /^Chat 1/,
    /^Chat 2/,
    /^Chat 3/,
  ]);
});

test("an open chat's phone header ends with „Neuer Chat“, which opens the start, and its title stops before it", async ({
  page,
}) => {
  const long = {
    ...chat(1, new Date(Date.UTC(2026, 11, 16, 8)).toISOString()),
    title: 'Auslastung im nächsten Monat und Luft für einen Heizungstausch',
  };
  await openStart(page, 375, [long, ...EIGHT.slice(1)]);
  const opened = recentLinks(page).filter({ hasText: long.title });
  await opened.click();
  const header = page.getByRole('main').locator('header[data-pattern-region="header"]');
  await expect(header).toContainText(long.title);
  const newChat = page.getByRole('button', { name: 'Neuer Chat', exact: true });
  await expect(newChat.locator('svg')).toHaveCSS('width', '22px');
  await expect(page.getByRole('button', { name: 'Alle Chats' }).locator('svg')).toHaveCSS('width', '22px');
  await expect(newChat).toBeVisible();
  const [title, button] = await Promise.all([
    header.getByRole('heading').boundingBox(),
    newChat.boundingBox(),
  ]);
  expect(title && button && title.x + title.width, 'the title stops before „Neuer Chat“').toBeLessThanOrEqual(
    button?.x ?? 0,
  );
  await newChat.click();
  await expect(page.getByRole('heading', { level: 2, name: /^Guten / })).toBeVisible();
  await expect(newChat).toHaveCount(0);
});

/** Opens Chat 9, older than the eight the list loaded, by its address, with more messages than its window holds. */
async function openOlderByAddress(page: Page, width: number): Promise<void> {
  const older = chat(9, '2026-12-01T09:00:00.000Z');
  await page.addInitScript((opened) => {
    window.uiContractKiThreadTotal = 9;
    window.uiContractKiOpenThreadId = opened.id;
    window.uiContractKiOpenThread = { id: opened.id, title: opened.title, createdAt: opened.createdAt };
    window.uiContractKiWindows = { [opened.id]: { messages: [], hasOlder: true } };
  }, older);
  await openStart(page, width, EIGHT);
  await composer(page).fill('Und wie geht es weiter?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'item-1', sequence: 1 },
    assistantItem: { id: 'item-2', sequence: 2 },
  });
}

test('a reply to an older chat its address opened keeps its title and leaves „Alle N“ as it was', async ({
  page,
}) => {
  await openOlderByAddress(page, 375);
  await page.getByRole('button', { name: 'Alle Chats' }).click();
  await expect(recent(page).getByRole('button', { name: 'Alle 9' })).toBeVisible();
  await expect(recentLinks(page)).toHaveText([/^Chat 9/, /^Chat 1/, /^Chat 2/, /^Chat 3/]);
});

test('the desktop header of an older chat its address opened names it and its start after a reply', async ({
  page,
}) => {
  await openOlderByAddress(page, 1280);
  // Its window does not reach its first message, so only the page's read of the chat knows its start.
  await expect(page.getByRole('main').locator('header[data-pattern-region="header"]')).toHaveText(
    'Chat 901.12., 10:00',
  );
});

test("the desktop start's composer names what the chat prepares, an open chat asks for an answer, and the phone's start for a question", async ({
  page,
}) => {
  await openStart(page, 1280);
  await expect(composer(page)).toHaveAttribute(
    'placeholder',
    'Frag etwas oder beschreib, was ich vorbereiten soll …',
  );
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Entlüften', exact: true })
    .click();
  await expect(composer(page)).toHaveAttribute('placeholder', 'Antworten …');
  await page.getByRole('button', { name: 'Neuer Chat' }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(composer(page)).toHaveAttribute('placeholder', 'Frag etwas …');
});

/** The four questions from the office's own work, as the server reads them. */
const STARTERS: KiStarter[] = [
  { kind: 'ohne_termin', count: 6 },
  {
    kind: 'anfrage',
    number: 'ANF-2026-0042',
    customer: 'Erika Musterfrau',
    receivedAt: '2026-12-16T07:14:00.000Z',
  },
  { kind: 'geparkt', count: 1 },
  { kind: 'kunde', customer: 'Familie Berger', count: 2, number: 'AUF-2026-012' },
];
const starters = (page: Page) => page.getByRole('region', { name: 'Aus deinem Betrieb' });

async function openWithStarters(page: Page, width: number, given: KiStarter[] = STARTERS): Promise<void> {
  await page.addInitScript((listed) => {
    window.uiContractKiStarters = listed;
  }, given);
  await openStart(page, width);
}

test("the desktop start offers questions from the office's own work in two columns", async ({ page }) => {
  await openWithStarters(page, 1280);
  await expect(starters(page).getByRole('button')).toHaveText([
    'Welche Aufträge haben noch keinen Termin?6 Aufträge',
    'Fasse die Anfrage von Erika Musterfrau zusammenheute, 08:14',
    'Welche Aufträge sind geparkt?1 Auftrag',
    'Was ist bei Familie Berger offen?2 Aufträge',
  ]);
  // Two columns: the second card sits beside the first.
  const [first, second] = await Promise.all(
    [/^Welche Aufträge haben noch keinen/, /^Fasse die Anfrage/].map((name) =>
      starters(page).getByRole('button', { name }).boundingBox(),
    ),
  );
  expect(second?.y).toBe(first?.y);
});

for (const threads of [EIGHT, EIGHT.slice(0, 3)])
  test(`the phone start separates „Letzte Chats“ from three questions with ${threads.length} chats`, async ({
    page,
  }) => {
    await page.addInitScript((listed) => {
      window.uiContractKiStarters = listed;
    }, STARTERS);
    await openStart(page, 375, threads);
    const cards = starters(page).getByRole('button');
    for (const name of [
      /^Welche Aufträge haben noch keinen/,
      /^Fasse die Anfrage/,
      /^Welche Aufträge sind geparkt/,
    ])
      await expect(starters(page).getByRole('button', { name })).toBeInViewport();
    await expect(starters(page).getByRole('button', { name: /^Was ist bei Familie Berger/ })).toBeHidden();
    await expect(cards.filter({ visible: true })).toHaveCount(3);
    // „Letzte Chats“ starts above the composer, so the phone shows that the chats are there.
    // A new chat's phone start leaves the disclaimer out: under the composer it would meet the clock button.
    await expect(
      page
        .getByRole('main')
        .getByText(/^WerkFlow KI kann sich irren\./)
        .filter({ visible: true }),
    ).toHaveCount(0);
    const heading = await recent(page).getByRole('heading', { name: 'Letzte Chats' }).boundingBox();
    const last = await starters(page)
      .getByRole('button', { name: /^Welche Aufträge sind geparkt/ })
      .boundingBox();
    if (!heading || !last) throw new Error('Missing recent chats heading or last question');
    expect(Math.abs(heading.y + heading.height / 2 - last.y - last.height - 41)).toBeLessThanOrEqual(2);
    if (threads.length === 8) {
      const all = recent(page).getByRole('button', { name: 'Alle 8' });
      const right = await all.evaluate((button) => {
        const text = document.createRange();
        text.selectNodeContents(button);
        return text.getBoundingClientRect().right;
      });
      expect(right).toBeCloseTo(last.x + last.width, 0);
      expect((await all.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    const input = await composer(page).boundingBox();
    expect(input && heading.y + heading.height <= input.y).toBe(true);
  });

test('a tapped question sends the Anfrage by its number, never its customer, and leaves the draft', async ({
  page,
}) => {
  await openWithStarters(page, 1280);
  await composer(page).fill('Noch nicht fertig');
  await starters(page)
    .getByRole('button', { name: /^Fasse die Anfrage von Erika Musterfrau/ })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.uiContractKiTurn.calls.map((call) => call.text)))
    .toEqual(['Fasse die Anfrage ANF-2026-0042 zusammen']);
  await expect(starters(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Neuer Chat' }).click();
  await expect(composer(page)).toHaveValue('Noch nicht fertig');
});

test('without a question from its own work the start shows no section for them', async ({ page }) => {
  await openWithStarters(page, 1280, []);
  await expect(page.getByRole('heading', { level: 2, name: /^Guten / })).toBeVisible();
  await expect(starters(page)).toHaveCount(0);
});

test('a failed read keeps the questions that loaded and says one is missing, with a retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractKiStartersFailed = true;
  });
  await openWithStarters(page, 1280, STARTERS.slice(0, 1));
  await expect(
    starters(page).getByRole('button', { name: /^Welche Aufträge haben noch keinen/ }),
  ).toBeVisible();
  await expect(starters(page)).toContainText('Nicht alle Fragen aus deinem Betrieb konnten geladen werden');
  await expect(starters(page).getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
});

test('when every read failed the start still says so', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractKiStartersFailed = true;
  });
  await openWithStarters(page, 1280, []);
  await expect(starters(page).getByRole('button')).toHaveText(['Erneut versuchen']);
});

test('while the page loads, the start draws all that needs no read and holds places only for the chats and questions', async ({
  page,
}) => {
  // 10:00 in Berlin.
  await page.clock.install({ time: new Date('2026-12-16T09:00:00.000Z') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'ki-loading', { stylesheet: true });
  const main = page.getByRole('main');
  const chats = main.getByRole('complementary', { name: 'Chats' });
  await expect(chats.getByRole('link', { name: 'Neuer Chat' })).toHaveAttribute('href', '/ki');
  await expect(chats.getByRole('button', { name: 'Chats durchsuchen' })).toBeVisible();
  await expect(chats.locator('[data-slot="skeleton"]').filter({ visible: true })).not.toHaveCount(0);
  await expect(
    main.getByRole('link', { name: 'Was WerkFlow KI sich merkt' }).filter({ visible: true }),
  ).toHaveAttribute('href', '/ki/gedaechtnis');
  await expect(main.getByRole('heading', { level: 2, name: 'Guten Morgen, Tobias.' })).toBeVisible();
  await expect(main.getByText(KI_LEAD, { exact: true })).toBeVisible();
  const questions = main.getByRole('region', { name: 'Aus deinem Betrieb' });
  await expect(questions.locator('[data-slot="skeleton"]').filter({ visible: true })).not.toHaveCount(0);
  await expect(main.getByText(KI_DISCLAIMER.buero)).toBeVisible();
  // The composer stands in its place, but takes nothing the page's own composer would lose.
  const field = main.locator('textarea');
  await expect(field).toHaveAttribute('placeholder', 'Frag etwas oder beschreib, was ich vorbereiten soll …');
  expect(await field.evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
  await expect(kiComposer(page), 'a journey types only into the live composer').toHaveCount(0);
  // Nothing else of the conversation waits: its visible placeholders are the questions' only.
  const visibleSkeletons = (scope: Locator) =>
    scope.locator('[data-slot="skeleton"]').filter({ visible: true }).count();
  const conversation = main.locator('[data-pattern-region="conversation"]');
  await expect
    .poll(async () => (await visibleSkeletons(conversation)) - (await visibleSkeletons(questions)), {
      message: 'placeholders in the conversation outside the questions',
    })
    .toBe(0);
});
