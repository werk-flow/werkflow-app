import { expect, test, type Page } from '@playwright/test';
import type { TurnEvent } from '@/components/ki/turn-client';
import type { AiThreadSummary } from '@/lib/ai/thread-types';
import { openContractFixture } from './open-fixture';

// The WerkFlow KI start (werk-flow/werkflow-planning#862): the greeting goes by the Berlin hour and the
// person's first name, the phone lists the four newest chats with „Alle N“ and a history button that show
// every one, and the desktop's composer names what the chat prepares.

const chat = (n: number, updatedAt: string): AiThreadSummary => ({
  id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  title: `Chat ${n}`,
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
  await page.getByRole('button', { name: 'Alle Chats' }).click();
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

test('a reply to an older chat the list has not loaded leaves „Alle N“ as it was', async ({ page }) => {
  const older = chat(9, '2026-12-01T09:00:00.000Z');
  await page.addInitScript((id) => {
    window.uiContractKiThreadTotal = 9;
    window.uiContractKiOpenThreadId = id;
    window.uiContractKiWindows = { [id]: { messages: [], hasOlder: false } };
  }, older.id);
  await openStart(page, 375, EIGHT);
  await composer(page).fill('Und wie geht es weiter?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'item-1', sequence: 1 },
    assistantItem: { id: 'item-2', sequence: 2 },
  });
  await page.getByRole('button', { name: 'Alle Chats' }).click();
  await expect(recent(page).getByRole('button', { name: 'Alle 9' })).toBeVisible();
  await expect(recentLinks(page)).toHaveText([/^Und wie geht es weiter\?/, /^Chat 1/, /^Chat 2/, /^Chat 3/]);
});

test("the desktop start's composer names what the chat prepares; a chat and the phone ask for a question", async ({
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
  await expect(composer(page)).toHaveAttribute('placeholder', 'Frag etwas …');
  await page.getByRole('button', { name: 'Neuer Chat' }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(composer(page)).toHaveAttribute('placeholder', 'Frag etwas …');
});
