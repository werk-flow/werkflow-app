import { expect, test, type Page } from '@playwright/test';
import type { TurnEvent } from '@/components/ki/turn-client';
import type { AiThreadSummary } from '@/lib/ai/thread-types';
import type { KiStarter } from '@/lib/ui/ki-starters';
import { textInDom } from '../golden/support/steps/shared';
import { kiComposer } from '../golden/support/steps/ki';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI start (werk-flow/werkflow-planning#862): the phone lists the four newest chats with
// „Alle N“ and a history button that show every one.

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
  await history.click();
  await expect(recentLinks(page)).toHaveCount(8);
  await expect(recent(page)).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 812 });
  await expect(page.getByRole('button', { name: 'Alle Chats' })).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Chats' }).getByRole('link')).toHaveCount(8);
});

test("an open chat's phone header offers „Neuer Chat“, which opens the start", async ({ page }) => {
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
  await expect(newChat).toBeVisible();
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

test('the phone start offers the first three questions of the company and leaves out the fourth', async ({
  page,
}) => {
  await openWithStarters(page, 375);
  const shown = starters(page).getByRole('button').filter({ visible: true });
  await expect(shown).toHaveText([
    /^Welche Aufträge haben noch keinen/,
    /^Fasse die Anfrage/,
    /^Welche Aufträge sind geparkt/,
  ]);
  await expect(starters(page).getByRole('button', { name: /^Was ist bei Familie Berger/ })).toBeHidden();
});

test('sending a suggested question clears the empty message error', async ({ page }) => {
  await openWithStarters(page, 375);
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const warning = textInDom(page, 'Schreib zuerst eine Nachricht.');
  await expect(warning).toBeVisible();
  await starters(page)
    .getByRole('button', { name: /^Welche Aufträge haben noch keinen/ })
    .click();
  await expect(starters(page)).toHaveCount(0);
  await expect(warning).toHaveCount(0);
  await expect(composer(page)).not.toHaveAttribute('aria-invalid', 'true');
});

test('a tapped question sends the Anfrage by its number, never its customer, and leaves the draft', async ({
  page,
}) => {
  await openWithStarters(page, 1280);
  await expect(starters(page).getByRole('button', { name: /^Was ist bei Familie Berger/ })).toBeVisible();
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

test('while the page loads, the composer takes no text', async ({ page }) => {
  // 10:00 in Berlin.
  await page.clock.install({ time: new Date('2026-12-16T09:00:00.000Z') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'ki-loading', { stylesheet: true });
  const main = page.getByRole('main');
  // The composer stands in its place, but takes nothing the page's own composer would lose.
  const field = main.locator('textarea');
  expect(await field.evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
  await expect(kiComposer(page), 'a journey types only into the live composer').toHaveCount(0);
});
