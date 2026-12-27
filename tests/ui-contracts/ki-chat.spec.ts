import { expect, test, type Locator, type Page } from '@playwright/test';
import type { TurnEvent } from '@/components/ki/turn-client';
import { KI_LIVE_PROTOCOL, type KiLiveEvent } from '@/lib/ai/live/events';
import type { AiThreadWindow } from '@/lib/ai/thread-types';
import { settleTransitions } from '@/lib/testing/scheme';
import { openContractFixture } from './open-fixture';
import { expectNewWarningUnconfirmed } from './calendar-views-support';
import { recordRenders } from './render-recorder';

// The WerkFlow KI chat (werk-flow/werkflow-planning#530, brief non-negotiables
// 3, 8 and 10): the message shows in the first frame, only the block still being
// written renders while the answer streams, and the composer keeps each
// thread's draft through a switch and a reload.

const THREAD_A = '00000000-0000-4000-8000-0000000000c1';
const THREAD_B = '00000000-0000-4000-8000-0000000000c2';
/** A thread of the person's that the list does not show, so nothing read it ahead. */
const THREAD_C = '00000000-0000-4000-8000-0000000000c3';

/** Opens the chat once the list has read both listed threads ahead, as it does for each thread in view. */
async function openChat(page: Page): Promise<void> {
  await openContractFixture(page, 'ki-chat');
  await page.waitForFunction(
    ([a, b]) => {
      const read = JSON.stringify(window.uiContractKiReadInputs);
      return read.includes(a) && read.includes(b);
    },
    [THREAD_A, THREAD_B] as const,
  );
}

const composer = (page: Page) => page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
const threadLink = (page: Page, name: string) =>
  page.getByRole('complementary', { name: 'Chats' }).getByRole('link', { name, exact: true });
const timeline = (page: Page) => page.getByRole('list', { name: 'Verlauf' });

const started: TurnEvent = {
  type: 'started',
  userItem: { id: 'u', sequence: 1 },
  assistantItem: { id: 'a', sequence: 2 },
};

async function emit(page: Page, event: TurnEvent): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  await page.evaluate((next) => window.uiContractKiTurn.emit?.(next), event);
}

test.beforeEach(async ({ page }) => {
  await recordRenders(page, { name: 'AnswerBlock', prop: 'source' });
});

test('the message shows at once, unconfirmed until saved, and only the block being written renders', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Welches Material brauche ich?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const message = timeline(page).getByRole('listitem').filter({ hasText: 'Welches Material brauche ich?' });
  await expect(message).toBeVisible();
  await expect(message).toHaveAttribute('data-unconfirmed', '');
  await expect(composer(page)).toHaveValue('');

  const [call] = await page.evaluate(() => window.uiContractKiTurn.calls);
  await emit(page, {
    type: 'started',
    userItem: { id: 'item-1', sequence: 1 },
    assistantItem: { id: 'item-2', sequence: 2 },
  });
  await expect(message).not.toHaveAttribute('data-unconfirmed');
  expect(new URL(page.url()).searchParams.get('chat')).toBe(call?.threadId);
  await expect(threadLink(page, 'Welches Material brauche ich?')).toHaveAttribute('aria-current', 'page');
  // While the answer runs, the list's line is the question.
  await expect(threadLink(page, 'Welches Material brauche ich?')).toHaveAccessibleDescription(
    /Welches Material brauche ich\?/,
  );

  await emit(page, { type: 'text', delta: 'Du brauchst zwei Kugelhähne.\n\n' });
  await expect(timeline(page).getByText('Du brauchst zwei Kugelhähne.', { exact: true })).toBeVisible();
  await emit(page, { type: 'text', delta: 'Dazu eine ' });
  await expect(timeline(page).getByText('Dazu eine', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.uiContractRenders = [];
  });
  await emit(page, { type: 'text', delta: 'Pumpe.' });
  await expect(timeline(page).getByText('Dazu eine Pumpe.', { exact: true })).toBeVisible();
  // The finished first block kept its render; only the block still being written rendered.
  expect(await page.evaluate(() => window.uiContractRenders)).toEqual(['Dazu eine Pumpe.']);

  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeVisible();
  // The ended answer becomes the list's line.
  const asked = threadLink(page, 'Welches Material brauche ich?');
  await expect(asked).toHaveAccessibleDescription(/Du brauchst zwei Kugelhähne\. Dazu eine Pumpe\./);
  // Opened again after another chat, it reads anew; a read that fails keeps the answer as the line.
  await threadLink(page, 'Entlüften').click();
  await expect(threadLink(page, 'Entlüften')).toHaveAttribute('aria-current', 'page');
  await page.evaluate(() => {
    window.uiContractKiReadsFail = 'background_read_failed';
  });
  await asked.click();
  await expect(asked).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Der Chat konnte nicht geladen werden' }),
  ).toBeVisible();
  await expect(asked).toHaveAccessibleDescription(/Du brauchst zwei Kugelhähne\. Dazu eine Pumpe\./);
});

test('a saved turn shows its times, and its whole answer offers „Kopieren“ and „Neu antworten“, which asks again', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Wann kommt Murat?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const question = timeline(page).getByRole('listitem').filter({ hasText: 'Wann kommt Murat?' });
  // Until the server took the message, it shows no time.
  await expect(question).toHaveText('Wann kommt Murat?');
  await emit(page, {
    type: 'started',
    userItem: { id: 'item-1', sequence: 1, at: '2026-12-14T08:40:00.000Z' },
    assistantItem: { id: 'item-2', sequence: 2, at: '2026-12-14T08:40:00.000Z' },
  });
  await expect(question).toHaveText('Wann kommt Murat?09:40');
  // The new chat's header says when it began, and leaves „Was WerkFlow KI sich merkt“ to the start.
  const header = page.getByRole('main').locator('header[data-pattern-region="header"]');
  await expect(header).toContainText(/^Wann kommt Murat\?Heute, \d{2}:\d{2}$/);
  await expect(header.getByRole('link', { name: 'Was WerkFlow KI sich merkt' })).toHaveCount(0);
  const answer = timeline(page).getByRole('listitem').filter({ hasText: 'WerkFlow KI' });
  await expect(answer).toContainText('WerkFlow KI09:40');
  const again = page.getByRole('button', { name: 'Neu antworten', exact: true });
  await emit(page, { type: 'text', delta: 'Murat kommt um 8 Uhr.' });
  // Nothing to copy or ask again while the answer runs.
  await expect(page.getByRole('button', { name: 'Kopieren', exact: true })).toHaveCount(0);
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  // The actions end the answer's own item, so each item of the Verlauf is one message.
  await expect(answer.getByRole('button', { name: 'Kopieren', exact: true })).toBeVisible();
  await expect(answer.getByRole('button', { name: 'Neu antworten', exact: true })).toBeVisible();
  await expect(timeline(page).getByRole('listitem'), 'the Verlauf holds one item per message').toHaveText([
    'Wann kommt Murat?09:40',
    /^WerkFlow KI09:40Murat kommt um 8 Uhr\.$/,
  ]);
  // A refused clipboard takes „Kopiert“ back and says so; an allowed one holds the answer's text.
  await page.getByRole('button', { name: 'Kopieren', exact: true }).click();
  await expect(
    page.getByRole('main').getByText('Kopieren hat nicht geklappt.', { exact: true }),
  ).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Kopieren', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Kopiert', exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Murat kommt um 8 Uhr.');
  await again.click();
  await expect
    .poll(() => page.evaluate(() => window.uiContractKiTurn.calls.map((call) => call.text)))
    .toEqual(['Wann kommt Murat?', 'Wann kommt Murat?']);
  await expect(again).toHaveCount(0);
});

const jobOptions = ['Heizung prüfen', 'Leitung erneuern', 'Speicher entkalken', 'Bad sanieren'].map(
  (label, index) => ({
    label,
    value: `00000000-0000-4000-8000-0000000000d${index}`,
    userId: null,
    description: undefined,
  }),
);

async function openJobAnswer(
  page: Page,
  role: 'admin' | 'buero' | 'employee',
  earlier: AiThreadWindow['messages'] = [],
) {
  const turn: AiThreadWindow = {
    hasOlder: false,
    messages: [
      ...earlier,
      {
        role: 'user',
        key: 'jobs:user',
        sequence: 101,
        status: 'complete',
        text: 'Welche Aufträge warten?',
        failure: null,
      },
      {
        role: 'assistant',
        key: 'jobs:assistant',
        sequence: 102,
        status: 'complete',
        text: 'Zwölf Aufträge warten.',
        at: '2026-03-30T22:15:00Z',
        failure: null,
      },
      {
        role: 'tool',
        key: 'jobs:tool:1',
        sequence: 103,
        status: 'complete',
        revision: 2,
        control: 'read',
        label: 'Aufträge',
        outcome: 'ok',
        doing: null,
        summary: '12 Aufträge gefunden',
        source: { label: 'Aufträge · Ohne Termin', href: '/auftraege' },
        hasDetail: true,
        approval: null,
        jobs: {
          total: 12,
          rows: jobOptions.map(({ label, value }, index) => ({
            label,
            number: `A-${index}`,
            customer: 'Testbetrieb',
            place: 'Kassel',
            href: index === 3 ? '/auftraege/projekt/P-3' : `/auftraege/A-${index}`,
            project: index === 3,
            ...(index !== 3 && { planningId: value }),
            waitingSince: index === 2 ? '2026-03-29' : '2026-03-28',
          })),
        },
      },
    ],
  };
  await page.clock.setFixedTime(new Date('2026-04-06T22:15:00Z'));
  await page.addInitScript(
    ({ id, turn, role }) => {
      window.uiContractKiOpenThreadId = id;
      window.uiContractKiWindows = { [id]: turn };
      window.uiContractKiRole = role;
    },
    { id: THREAD_A, turn, role },
  );
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  const list = timeline(page).getByRole('list', { name: 'Aufträge ohne Termin' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  return list;
}

test('job rows count Berlin dates up to the saved answer across the clock change and expand only stored matches without reading again', async ({
  page,
}) => {
  const list = await openJobAnswer(page, 'employee');
  await expect(list.getByRole('button', { name: 'Planen' })).toHaveCount(0);
  await expect(
    list.getByRole('listitem').filter({ hasText: 'Heizung prüfen' }).getByText('seit 3 Tagen'),
  ).toHaveAttribute('data-slot', 'marker');
  await expect(list.getByText('seit 2 Tagen')).not.toHaveAttribute('data-slot', 'marker');
  const reads = await page.evaluate(() => window.uiContractKiReadInputs.length);
  await page.getByRole('button', { name: '1 weiteren anzeigen' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(4);
  await expect(list.getByRole('link', { name: /Projekt · Bad sanieren/ })).toHaveAttribute(
    'href',
    '/auftraege/projekt/P-3',
  );
  await expect(timeline(page)).toContainText('4 von 12 Treffern');
  await expect(timeline(page).getByRole('link', { name: 'Aufträge · Ohne Termin' })).toHaveAttribute(
    'href',
    '/auftraege',
  );
  expect(await page.evaluate(() => window.uiContractKiReadInputs.length)).toBe(reads);
  expect(await page.evaluate(() => window.uiContractKiDetailReads)).toEqual([]);
});

test('the whole phone row opens the job and offers no planning action even to the office', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const list = await openJobAnswer(page, 'admin');
  await expect(
    list.getByRole('link', { name: /Heizung prüfen.*A-0 · Testbetrieb.*seit 3 Tagen/ }),
  ).toHaveAttribute('href', '/auftraege/A-0');
  await expect(list.getByRole('button')).toHaveCount(0);
  await expect(list).not.toContainText('Kassel');
});

test('a job that gained a date after the answer explains that another visit is possible', async ({
  page,
}) => {
  const list = await openJobAnswer(page, 'admin');
  await page.evaluate(() => {
    window.uiContractKiPlannedDate = '2026-04-08';
  });
  await list
    .getByRole('listitem')
    .filter({ hasText: 'Heizung prüfen' })
    .getByRole('button', { name: 'Planen' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Termin planen' });
  await expect(dialog).toHaveAccessibleDescription(
    'Dieser Auftrag hat schon einen Termin. Du kannst einen weiteren planen.',
  );
  await expect(dialog.getByRole('combobox', { name: /Auftrag/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a job closed since the answer explains why planning cannot continue and never substitutes another job', async ({
  page,
}) => {
  const list = await openJobAnswer(page, 'admin');
  await page.evaluate(() => {
    window.uiContractKiJobStatus = 'fertig';
  });
  await list
    .getByRole('listitem')
    .filter({ hasText: 'Heizung prüfen' })
    .getByRole('button', { name: 'Planen' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Termin planen' });
  await expect(dialog.getByRole('alert')).toContainText('Der Arbeitsstand des Auftrags');
  await expect(dialog.getByRole('button', { name: 'Planung prüfen und speichern' })).toHaveCount(0);
  expect(await page.evaluate(() => window.planningOptionContract.requests)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

/** Plans the first job from its row with the keyboard and saves that same job. */
async function planFirstJob(page: Page, list: Locator) {
  const first = list.getByRole('listitem').filter({ hasText: 'Heizung prüfen' });
  await first.getByRole('button', { name: 'Planen' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.planningOptionContract.requests.length)).toBe(1);
  await page.evaluate(
    (options) => window.planningOptionContract.resolve(0, options, options.slice(0, 1)),
    jobOptions,
  );
  const dialog = page.getByRole('dialog', { name: 'Termin planen' });
  await dialog.getByRole('button', { name: 'Planung prüfen und speichern' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarWriteContract.calls.length)).toBe(1);
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(dialog).toHaveCount(0);
  await expect(first).toContainText('Termin wurde geplant.');
  return first;
}

test('after a job is planned from its row, keyboard focus stays in the row on the job', async ({ page }) => {
  const list = await openJobAnswer(page, 'buero');
  const first = await planFirstJob(page, list);
  await expect(first.getByRole('button', { name: 'Planen' })).toHaveCount(0);
  await expect(first.getByRole('link', { name: /Heizung prüfen/ })).toBeFocused();
});

test('an expanded job list and a planned job stay as they are when the answer leaves the view and returns', async ({
  page,
}) => {
  const earlier = Array.from({ length: 40 }, (_, index) => ({
    role: 'user' as const,
    key: `earlier-${index}:user`,
    sequence: index + 1,
    status: 'complete' as const,
    text: `Frühere Frage ${index + 1}`,
    failure: null,
  }));
  const list = await openJobAnswer(page, 'buero', earlier);
  await page.getByRole('button', { name: '1 weiteren anzeigen' }).click();
  await planFirstJob(page, list);
  const body = page.getByRole('main').locator('[data-page-body]');
  await body.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(list).toHaveCount(0);
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(list.getByRole('listitem')).toHaveCount(4);
  const first = list.getByRole('listitem').filter({ hasText: 'Heizung prüfen' });
  await expect(first).toContainText('Termin wurde geplant.');
  await expect(first.getByRole('button', { name: 'Planen' })).toHaveCount(0);
  await expect(
    list
      .getByRole('listitem')
      .filter({ hasText: 'Leitung erneuern' })
      .getByRole('button', { name: 'Planen' }),
  ).toBeVisible();
});

test('planning from a chat preselects the clicked job and confirms only the job actually saved', async ({
  page,
}) => {
  const list = await openJobAnswer(page, 'buero');
  const first = list.getByRole('listitem').filter({ hasText: 'Heizung prüfen' });
  await expect(first).toContainText('Testbetrieb · Kassel');
  await first.getByRole('button', { name: 'Planen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Termin planen' });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.planningOptionContract.requests[0]?.selectedIds))
    .toEqual([jobOptions[0]?.value]);
  await page.evaluate(
    (options) => window.planningOptionContract.resolve(0, options, options.slice(0, 1)),
    jobOptions,
  );
  const picker = dialog.getByRole('combobox', { name: /Auftrag/ });
  await expect(picker).toContainText('Heizung prüfen');
  await picker.click();
  await page.getByRole('option', { name: 'Leitung erneuern' }).click();
  await dialog.getByRole('button', { name: 'Planung prüfen und speichern' }).click();
  await expect
    .poll(() => page.evaluate(() => window.calendarWriteContract.calls[0]?.input))
    .toMatchObject({ jobId: jobOptions[1]?.value });
  await page.evaluate(() => window.calendarWriteContract.complete(0, 'success'));
  await expect(dialog).toHaveCount(0);
  await expect(first.getByRole('button', { name: 'Planen' })).toBeFocused();
  await expect(list.getByRole('listitem').filter({ hasText: 'Leitung erneuern' })).toContainText(
    'Termin wurde geplant.',
  );
});

test('an entry whose warnings changed meanwhile is not planned by a second Enter', async ({ page }) => {
  const list = await openJobAnswer(page, 'buero');
  await list
    .getByRole('listitem')
    .filter({ hasText: 'Heizung prüfen' })
    .getByRole('button', { name: 'Planen' })
    .click();
  await expect.poll(() => page.evaluate(() => window.planningOptionContract.requests.length)).toBe(1);
  await page.evaluate(
    (options) => window.planningOptionContract.resolve(0, options, options.slice(0, 1)),
    jobOptions,
  );
  const dialog = page.getByRole('dialog', { name: 'Termin planen' });
  await dialog.getByRole('button', { name: 'Planung prüfen und speichern' }).click();
  const confirm = dialog.getByRole('button', { name: 'Mit Begründung planen' });
  await expectNewWarningUnconfirmed(page, dialog, { from: confirm, confirm });
});

/** A saved turn whose whole answer ends with a Vorschlag that still waits. */
const proposalTurn: AiThreadWindow = {
  hasOlder: false,
  messages: [
    {
      key: 'saved:user',
      sequence: 1,
      role: 'user',
      status: 'complete',
      text: 'Lege eine Anfrage an.',
      failure: null,
      at: '2026-11-26T09:00:00.000Z',
    },
    {
      key: 'saved:assistant',
      sequence: 2,
      role: 'assistant',
      status: 'complete',
      text: 'Hier ist der Vorschlag.',
      failure: null,
      at: '2026-11-26T09:00:00.000Z',
    },
    {
      key: 'saved:tool:1',
      sequence: 3,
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
        title: 'Neue Anfrage',
        fields: [{ label: 'Beschreibung', value: 'Heizung ausgefallen' }],
        result: null,
      },
    },
  ],
};

test('while a decision on the answer’s Vorschlag is on its way, „Neu antworten“ is gone', async ({
  page,
}) => {
  await openChat(page);
  await page.evaluate(([id, window_]) => (window.uiContractKiWindows[id] = window_), [
    THREAD_A,
    proposalTurn,
  ] as const);
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('link', { name: 'Material für die Heizung' })
    .click();
  const again = page.getByRole('button', { name: 'Neu antworten', exact: true });
  await expect(again).toBeVisible();
  // A Vorschlag ends its turn, so the actions stand in the card's item, after the card.
  const card = timeline(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Anfrage anlegen', exact: true }) });
  await expect(card.getByRole('button', { name: 'Neu antworten', exact: true })).toBeVisible();
  await expect(timeline(page).getByRole('listitem').filter({ has: again })).toHaveCount(1);
  await page.getByRole('button', { name: 'Anfrage anlegen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Object.keys(window.uiContractKiHeld).length)).toBe(1);
  // Asking again now would decline the card the decision is about.
  await expect(again).toHaveCount(0);
});

test('a reply in an older chat the list has not read keeps the chat’s title and its start from its first message', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-21T16:00:00.000Z'));
  await openChat(page);
  await page.evaluate(
    ([id, window_]) => {
      window.uiContractKiWindows[id] = { ...window_, messages: window_.messages.slice(0, 2) };
      window.dispatchEvent(
        new CustomEvent('werkflow:open-ki-chat', { detail: { id, title: 'Alter Chat' }, cancelable: true }),
      );
    },
    [THREAD_C, proposalTurn] as const,
  );
  const header = page.getByRole('main').locator('header[data-pattern-region="header"]');
  await expect(header).toHaveText('Alter Chat26.11., 10:00');
  await composer(page).fill('Weiter bitte');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'item-3', sequence: 3, at: '2026-12-21T16:00:00.000Z' },
    assistantItem: { id: 'item-4', sequence: 4, at: '2026-12-21T16:00:00.000Z' },
  });
  await expect(timeline(page).getByRole('listitem').filter({ hasText: 'Weiter bitte' })).toHaveText(
    'Weiter bitte17:00',
  );
  await expect(header).toHaveText('Alter Chat26.11., 10:00');
  // The chat joins the list under its own title, never its reply's text.
  await expect(
    page.getByRole('complementary', { name: 'Chats' }).getByRole('link', { name: /^Alter Chat/ }),
  ).toBeVisible();
});

test('a message refused before its thread exists goes back into the composer with the reason', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Wie viele Aufträge sind offen?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({
      kind: 'refused',
      message: 'Das Monatsbudget für WerkFlow KI ist aufgebraucht.',
    }),
  );
  await expect(
    page.getByRole('alert').filter({ hasText: 'Das Monatsbudget für WerkFlow KI ist aufgebraucht.' }),
  ).toBeVisible();
  await expect(composer(page)).toHaveValue('Wie viele Aufträge sind offen?');
  await expect(timeline(page)).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('chat')).toBeNull();

  // Sent again unchanged, it is the same command in the same new thread.
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const calls = await page.evaluate(() => window.uiContractKiTurn.calls);
  expect(calls[1]).toEqual(calls[0]);

  // Refused again and edited: other text from the new chat is a new command in a new thread.
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({ kind: 'refused', message: 'Noch einmal abgelehnt.' }),
  );
  await composer(page).fill('Welche Aufträge sind überfällig?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const edited = await page.evaluate(() => window.uiContractKiTurn.calls[2]);
  expect(edited?.threadId).not.toBe(calls[0]?.threadId);
  expect(edited?.commandId).not.toBe(calls[0]?.commandId);
});

test('a message refused as a command conflict goes again as a new command in its thread', async ({
  page,
}) => {
  await openChat(page);
  await threadLink(page, 'Material für die Heizung').click();
  await composer(page).fill('Wie viel Rohr?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({ kind: 'refused', message: 'Schick sie noch einmal.', spent: true }),
  );
  await expect(composer(page)).toHaveValue('Wie viel Rohr?');

  // The refused command can never run, so sending the message again unchanged must not repeat it.
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const calls = await page.evaluate(() => window.uiContractKiTurn.calls);
  expect(calls[1]?.threadId).toBe(THREAD_A);
  expect(calls[1]?.commandId, 'a spent command must not be sent again').not.toBe(calls[0]?.commandId);
});

test('an empty message marks the composer and focuses it', async ({ page }) => {
  await openChat(page);
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Schreib zuerst eine Nachricht.' })).toBeVisible();
  await expect(composer(page)).toBeFocused();
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toEqual([]);
});

test('the composer stays and keeps each thread its draft through a switch and a reload', async ({ page }) => {
  await openChat(page);
  await threadLink(page, 'Material für die Heizung').click();
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_A);
  await composer(page).fill('Entwurf für die Heizung');
  await composer(page).evaluate((element) => element.setAttribute('data-contract-mark', ''));
  await threadLink(page, 'Entlüften').click();
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_B);
  await expect(composer(page)).toHaveValue('');
  await composer(page).fill('Entwurf zum Entlüften');
  await page.goBack();
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_A);
  await expect(composer(page)).toHaveValue('Entwurf für die Heizung');
  // The same element all along: the composer never mounted again.
  await expect(composer(page)).toHaveAttribute('data-contract-mark', '');

  await openChat(page);
  await threadLink(page, 'Entlüften').click();
  await expect(composer(page)).toHaveValue('Entwurf zum Entlüften');
});

test('a thread that cannot load shows its retry, and the retry opens it', async ({ page }) => {
  await openChat(page);
  await page.evaluate(() => {
    window.uiContractKiReadsFail = 'background_read_failed';
  });
  await threadLink(page, 'Entlüften').click();
  const failure = page.getByRole('alert').filter({ hasText: 'Der Chat konnte nicht geladen werden' });
  await expect(failure).toBeVisible();
  // What the list read ahead stays on screen, marked unconfirmed.
  await expect(timeline(page)).toHaveAttribute('data-unconfirmed', '');
  await page.evaluate(() => {
    window.uiContractKiReadsFail = false;
  });
  await failure.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(failure).toHaveCount(0);
  await expect(timeline(page)).not.toHaveAttribute('data-unconfirmed');
  await expect(composer(page)).toBeVisible();
});

test('a refusal keeps what was typed meanwhile, and its reason stays with its own draft', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Wie viele Aufträge sind offen?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await composer(page).fill('Und welche davon sind dringend?');
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({
      kind: 'refused',
      message: 'Das Monatsbudget für WerkFlow KI ist aufgebraucht.',
    }),
  );
  await expect(composer(page)).toHaveValue(
    'Wie viele Aufträge sind offen?\n\nUnd welche davon sind dringend?',
  );
  const reason = page
    .getByRole('alert')
    .filter({ hasText: 'Das Monatsbudget für WerkFlow KI ist aufgebraucht.' });
  await expect(reason).toBeVisible();
  await threadLink(page, 'Entlüften').click();
  await expect(reason).toHaveCount(0);
  await page.goBack();
  await expect(reason).toBeVisible();
});

test('a thread the person can no longer open leaves the screen with what it showed', async ({ page }) => {
  await openChat(page);
  await threadLink(page, 'Material für die Heizung').click();
  await composer(page).fill('Wie viel Rohr?');
  await composer(page).press('Enter');
  await emit(page, {
    type: 'started',
    userItem: { id: 'u', sequence: 5 },
    assistantItem: { id: 'a', sequence: 6 },
  });
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(timeline(page).getByText('Wie viel Rohr?', { exact: true })).toBeVisible();
  await threadLink(page, 'Entlüften').click();
  await page.evaluate(() => {
    window.uiContractKiReadsFail = 'not_found';
  });
  // Back to a thread of another organization, or one that is gone: nothing of it stays on screen.
  await page.goBack();
  await expect(timeline(page)).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Wie viel Rohr?' })).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('chat')).toBeNull();
  // Its title, which can quote the first message, leaves the list too.
  await expect(threadLink(page, 'Material für die Heizung')).toHaveCount(0);
});

// A refused new chat reads its thread, which answers that it does not exist yet. A retry of the
// same text reuses that thread, so the answer of the earlier read must not touch the live turn.
for (const order of ['before', 'after'] as const) {
  test(`a denied read that answers ${order} the retried turn starts leaves the live thread alone`, async ({
    page,
  }) => {
    await openChat(page);
    await page.evaluate(() => {
      window.uiContractKiHeldReads = [];
    });
    await composer(page).fill('Wie viele Aufträge sind offen?');
    await page.getByRole('button', { name: 'Senden', exact: true }).click();
    await page.evaluate(() =>
      window.uiContractKiTurn.resolve?.({ kind: 'refused', message: 'Gerade ist viel los.' }),
    );
    await expect.poll(() => page.evaluate(() => window.uiContractKiHeldReads?.length)).toBe(1);
    await page.getByRole('button', { name: 'Senden', exact: true }).click();
    const [first, retry] = await page.evaluate(() => window.uiContractKiTurn.calls);
    expect(retry).toEqual(first);
    const release = () => page.evaluate(() => window.uiContractKiHeldReads?.shift()?.release());
    const started = () =>
      emit(page, {
        type: 'started',
        userItem: { id: 'u', sequence: 1 },
        assistantItem: { id: 'a', sequence: 2 },
      });
    if (order === 'before') {
      await release();
      await started();
    } else {
      await started();
      await release();
    }
    await emit(page, { type: 'text', delta: 'Es sind sieben.' });
    await expect(timeline(page).getByText('Es sind sieben.', { exact: true })).toBeVisible();
    await expect(timeline(page).getByText('Wie viele Aufträge sind offen?', { exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('chat')).toBe(first?.threadId);
    await expect(threadLink(page, 'Wie viele Aufträge sind offen?')).toHaveAttribute('aria-current', 'page');
  });
}

// The composer clears at Send, so until the message is saved its text lives only in the turn. A page
// that goes before then, by a reload or by leaving the chat, gets it back in its draft.
test('a message whose page went before it was saved comes back into its draft as the same command, after two reloads too', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Wie viele Aufträge sind offen?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(composer(page)).toHaveValue('');
  const [sent] = await page.evaluate(() => window.uiContractKiTurn.calls);

  await openChat(page);
  await expect(composer(page)).toHaveValue('Wie viele Aufträge sind offen?');
  // A second reload before the resend keeps the command with the draft (werk-flow/werkflow-planning#609).
  await openChat(page);
  await expect(composer(page)).toHaveValue('Wie viele Aufträge sind offen?');
  // Sent again unchanged, it is the same command: the route answers it once, even if it had saved it.
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toEqual([sent]);

  // Once the message is saved, nothing comes back.
  await emit(page, started);
  await openChat(page);
  await expect(composer(page)).toHaveValue('');
});

test('what is typed while a new chat waits to be saved stays in the composer once it is saved', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Wie viele Aufträge sind offen?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await composer(page).fill('Und welche davon sind dringend?');
  await emit(page, started);
  await expect(threadLink(page, 'Wie viele Aufträge sind offen?')).toHaveAttribute('aria-current', 'page');
  await expect(composer(page)).toHaveValue('Und welche davon sind dringend?');
  // The follow-up moved with the thread: the new chat holds nothing of it.
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('button', { name: 'Neuer Chat', exact: true })
    .click();
  await expect(composer(page)).toHaveValue('');
});

const savedMessage = (key: string, sequence: number, role: 'user' | 'assistant', text: string) => ({
  key,
  sequence,
  role,
  status: 'complete' as const,
  text,
  failure: null,
});

test('a read of the latest messages that answers after a newer one changes nothing', async ({ page }) => {
  await openChat(page);
  const writing = (text: string) => ({
    messages: [
      savedMessage('k:user', 1, 'user', 'Wie viel Rohr?'),
      { ...savedMessage('k:assistant', 2, 'assistant', text), status: 'streaming' as const },
    ],
    hasOlder: false,
  });
  const answerWith = (value: ReturnType<typeof writing>) =>
    page.evaluate(
      ([id, next]) => {
        window.uiContractKiWindows[id] = next;
      },
      [THREAD_A, value] as const,
    );
  await page.evaluate(() => {
    window.uiContractKiHeldReads = [];
  });
  await answerWith(writing('Zwei'));
  await threadLink(page, 'Material für die Heizung').click();
  await threadLink(page, 'Entlüften').click();
  await answerWith(writing('Zwei Meter Rohr.'));
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.uiContractKiHeldReads?.length)).toBe(3);
  // The newer read of the thread answers first, then the earlier one.
  const release = (index: number) =>
    page.evaluate((at) => window.uiContractKiHeldReads?.[at]?.release(), index);
  await release(2);
  await expect(timeline(page).getByText('Zwei Meter Rohr.', { exact: true })).toBeVisible();
  await release(0);
  // The late answer has reached the page once two frames have passed.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  await expect(timeline(page).getByText('Zwei', { exact: true })).toHaveCount(0);
  await expect(timeline(page).getByText('Zwei Meter Rohr.', { exact: true })).toBeVisible();
});

// The thread's live channel (werk-flow/werkflow-planning#532, brief non-negotiables 7 and 9).
async function liveEmit(page: Page, event: KiLiveEvent): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractKiLive.emit !== null)).toBe(true);
  await page.evaluate((next) => window.uiContractKiLive.emit?.(next), event);
}

const liveThread = (page: Page) => page.evaluate(() => window.uiContractKiLive.threadId);

async function showThreadA(page: Page, window: AiThreadWindow): Promise<void> {
  await page.evaluate(
    ([id, value]) => {
      globalThis.window.uiContractKiWindows[id] = value;
    },
    [THREAD_A, window] as const,
  );
  await threadLink(page, 'Material für die Heizung').click();
}

test('a turn of another tab streams into the thread on screen, and only the shown thread is joined', async ({
  page,
}) => {
  await openChat(page);
  await expect.poll(() => liveThread(page), 'the new chat has no thread to join').toBeNull();
  await showThreadA(page, {
    messages: [
      savedMessage('k:user', 1, 'user', 'Wie viel Rohr?'),
      savedMessage('k:assistant', 2, 'assistant', 'Zwei Meter.'),
    ],
    hasOlder: false,
  });
  await expect(timeline(page).getByText('Zwei Meter.', { exact: true })).toBeVisible();
  await expect.poll(() => liveThread(page)).toBe(THREAD_A);

  // A join reads what the page missed from the cursor: after the last message it holds.
  await page.evaluate(() => {
    window.uiContractKiReadInputs = [];
    window.uiContractKiLive.join?.();
  });
  await expect
    .poll(() => page.evaluate(() => window.uiContractKiReadInputs))
    .toEqual([expect.objectContaining({ threadId: THREAD_A, afterSequence: 3 })]);

  const v = KI_LIVE_PROTOCOL;
  await liveEmit(page, {
    v,
    type: 'started',
    command: 'x',
    user: { sequence: 3, text: 'Und Fittinge?' },
    answer: { sequence: 4 },
  });
  await expect(timeline(page).getByText('Und Fittinge?', { exact: true })).toBeVisible();
  await liveEmit(page, { v, type: 'text', command: 'x', at: 0, delta: 'Vier ', saved: 0 });
  await liveEmit(page, { v, type: 'text', command: 'x', at: 5, delta: 'Stück.', saved: 5 });
  await expect(timeline(page).getByText('Vier Stück.', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Schreibt …');
  // One answer runs at a time: the composer stops an answer this tab did not send, as after a reload.
  await expect(page.getByRole('button', { name: 'Senden' })).toHaveCount(0);
  await expect(stopButton(page)).toBeEnabled();
  await liveEmit(page, { v, type: 'end', command: 'x', status: 'complete', failure: null, length: 11 });
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Senden' })).toBeEnabled();

  await threadLink(page, 'Entlüften').click();
  await expect.poll(() => liveThread(page), 'a switch leaves the thread it no longer shows').toBe(THREAD_B);
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('button', { name: 'Neuer Chat', exact: true })
    .click();
  await expect.poll(() => liveThread(page)).toBeNull();
  expect(await page.evaluate(() => window.uiContractKiLive.joins)).toEqual([THREAD_A, THREAD_B]);
});

test('text after a gap waits until the partial save covers it, then the page reads from the cursor and streams on', async ({
  page,
}) => {
  await openChat(page);
  const writing = (text: string): AiThreadWindow => ({
    messages: [
      savedMessage('w:user', 3, 'user', 'Wie entlüfte ich?'),
      { ...savedMessage('w:assistant', 4, 'assistant', text), status: 'streaming' },
    ],
    hasOlder: false,
  });
  await showThreadA(page, writing('Erst '));
  await expect(timeline(page).getByText('Erst', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.uiContractKiReadInputs = [];
  });
  const v = KI_LIVE_PROTOCOL;
  // The partial save holds less than the gap: a read could not fill it, so none goes out.
  await liveEmit(page, { v, type: 'text', command: 'w', at: 16, delta: 'öffnen.', saved: 10 });
  await page.evaluate(
    ([id, value]) => {
      window.uiContractKiWindows[id] = value;
    },
    [THREAD_A, writing('Erst das Ventil ')] as const,
  );
  await liveEmit(page, { v, type: 'text', command: 'w', at: 23, delta: ' Fertig.', saved: 16 });
  await expect(timeline(page).getByText('Erst das Ventil öffnen. Fertig.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractKiReadInputs)).toEqual([
    expect.objectContaining({ threadId: THREAD_A, afterSequence: 4 }),
  ]);
});

test('a join or an end that comes while a read is on its way reads once more, so the answer does not stay open', async ({
  page,
}) => {
  await openChat(page);
  const writing = (text: string, status: 'streaming' | 'complete' = 'streaming'): AiThreadWindow => ({
    messages: [
      savedMessage('w:user', 3, 'user', 'Wie entlüfte ich?'),
      { ...savedMessage('w:assistant', 4, 'assistant', text), status },
    ],
    hasOlder: false,
  });
  const answerWith = (value: AiThreadWindow) =>
    page.evaluate(
      ([id, next]) => {
        window.uiContractKiWindows[id] = next;
      },
      [THREAD_C, value] as const,
    );
  const heldReads = () => page.evaluate(() => window.uiContractKiHeldReads?.length ?? 0);
  const release = (index: number) =>
    page.evaluate((at) => window.uiContractKiHeldReads?.[at]?.release(), index);
  await page.evaluate(() => {
    window.uiContractKiHeldReads = [];
    window.uiContractKiReadInputs = [];
  });

  // The thread's first read is on its way when the channel joins: the join's catch-up follows it.
  // Back opens a thread the list does not show, so the page holds nothing of it yet.
  await answerWith(writing('Erst '));
  await page.evaluate((id) => {
    history.pushState(null, '', `/ki?chat=${id}`);
    dispatchEvent(new PopStateEvent('popstate'));
  }, THREAD_C);
  await expect.poll(heldReads).toBe(1);
  await page.evaluate(() => window.uiContractKiLive.join?.());
  await release(0);
  await expect(timeline(page).getByText('Erst', { exact: true })).toBeVisible();
  await expect.poll(heldReads).toBe(2);
  expect((await page.evaluate(() => window.uiContractKiReadInputs))[1]).toEqual(
    expect.objectContaining({ threadId: THREAD_C, afterSequence: 4 }),
  );

  // The end arrives while that catch-up is on its way with an older snapshot: one more read follows.
  await liveEmit(page, {
    v: KI_LIVE_PROTOCOL,
    type: 'end',
    command: 'w',
    status: 'complete',
    failure: null,
    length: 22,
  });
  await answerWith(writing('Erst das Ventil öffnen', 'complete'));
  await release(1);
  await expect.poll(heldReads).toBe(3);
  await release(2);
  await expect(timeline(page).getByText('Erst das Ventil öffnen', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test("a sending tab whose own stream breaks keeps the answer open and follows the server's rest on the channel", async ({
  page,
}) => {
  await openChat(page);
  const command = await sendInThreadA(page, 'Wie entlüfte ich?');
  await emit(page, started);
  await emit(page, { type: 'text', delta: 'Erst ' });
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({
      kind: 'refused',
      message: 'WerkFlow KI ist gerade nicht erreichbar.',
    }),
  );
  // The server goes on writing: the answer stays open, with no failure of its own.
  await expect(page.getByRole('status')).toHaveText('Schreibt …');
  await expect(timeline(page).getByText('Die Verbindung ist abgebrochen', { exact: false })).toHaveCount(0);
  const v = KI_LIVE_PROTOCOL;
  await liveEmit(page, { v, type: 'text', command, at: 0, delta: 'Erst das Ventil.', saved: 0 });
  await liveEmit(page, { v, type: 'end', command, status: 'complete', failure: null, length: 16 });
  await expect(timeline(page).getByText('Erst das Ventil.', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('an answer the channel brought to its end stays finished when the sending tab’s own stream breaks after it', async ({
  page,
}) => {
  await openChat(page);
  const command = await sendInThreadA(page, 'Wie entlüfte ich?');
  await emit(page, started);
  await emit(page, { type: 'text', delta: 'Erst ' });
  const v = KI_LIVE_PROTOCOL;
  await liveEmit(page, {
    v,
    type: 'started',
    command,
    user: { sequence: 1, text: 'Wie entlüfte ich?' },
    answer: { sequence: 2 },
  });
  await liveEmit(page, { v, type: 'text', command, at: 0, delta: 'Erst das Ventil.', saved: 16 });
  await liveEmit(page, { v, type: 'end', command, status: 'complete', failure: null, length: 16 });
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({
      kind: 'refused',
      message: 'WerkFlow KI ist gerade nicht erreichbar.',
    }),
  );
  await expect(timeline(page).getByText('Erst das Ventil.', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

// The real stop (werk-flow/werkflow-planning#609): „Stopp“ asks the server to end the turn.
// The answer holds still at once; the server's end says it stopped, and the page shows the text the
// server kept.
async function sendInThreadA(page: Page, text: string): Promise<string> {
  await showThreadA(page, { messages: [], hasOlder: false });
  await expect.poll(() => liveThread(page)).toBe(THREAD_A);
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const [turn] = await page.evaluate(() => window.uiContractKiTurn.calls);
  return turn?.commandId ?? '';
}

const stopButton = (page: Page) =>
  page
    .getByRole('main')
    .locator('[data-pattern-region="composer"]')
    .getByRole('button', { name: 'Stopp', exact: true });

test('a composer click without a preceding pointerdown sends the draft', async ({ page }) => {
  await openChat(page);
  await composer(page).fill('Erklär mir die Wartung.');
  await page.getByRole('button', { name: 'Senden', exact: true }).dispatchEvent('click', { detail: 1 });
  await expect(stopButton(page)).toBeEnabled();
  await expect(composer(page)).toHaveValue('');
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toHaveLength(1);
});

test('a double click on Senden sends once and leaves the new answer running', async ({ page }) => {
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  await composer(page).fill('Erklär mir die Wartung.');
  const send = page.getByRole('button', { name: 'Senden', exact: true });
  await settleTransitions(page);
  const box = await send.boundingBox();
  const fill = await send.evaluate((button) => getComputedStyle(button).backgroundColor);
  await send.dblclick();
  const stop = stopButton(page);
  await expect(stop).toBeVisible();
  await page.mouse.move(0, 0);
  await settleTransitions(page);
  expect(await stop.boundingBox()).toEqual(box);
  await expect(stop).toHaveCSS('background-color', fill);
  const square = stop.locator('svg.lucide-square');
  await expect(square).toBeVisible();
  await expect(square).toHaveCSS('fill', await stop.evaluate((button) => getComputedStyle(button).color));
  await expect(stop).not.toHaveAttribute('aria-busy');
  await emit(page, started);
  await emit(page, { type: 'text', delta: 'Prüf den Druck.' });
  await expect(timeline(page)).toContainText('Prüf den Druck.');
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toHaveLength(1);
  expect(await page.evaluate(() => window.uiContractKiTurn.stops)).toEqual([]);
});

for (const { input, key } of [
  { input: 'mouse' },
  { input: 'Space' },
  { input: 'mouse', key: 'Enter' },
  { input: 'mouse', key: 'Space' },
]) {
  test(`releasing Stopp with ${input}${key ? ' after ' + key : ''} keeps the draft unsent`, async ({
    page,
  }) => {
    await openContractFixture(page, 'ki-chat', { stylesheet: true });
    const commandId = await sendInThreadA(page, 'Erklär mir die Wartung.');
    await emit(page, started);
    await composer(page).fill('Und danach?');
    const stop = stopButton(page);
    if (input === 'mouse') {
      await stop.hover();
      await page.mouse.down();
      if (key) await page.keyboard.press(key);
    } else {
      await stop.focus();
      await page.keyboard.down('Space');
    }
    await emit(page, { type: 'end', status: 'complete' });
    await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
    await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeFocused();
    if (input === 'mouse') await page.mouse.up();
    else await page.keyboard.up('Space');
    await expect(composer(page)).toHaveValue('Und danach?');
    expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toHaveLength(1);
    expect(await page.evaluate(() => window.uiContractKiTurn.stops)).toEqual(
      key ? [{ threadId: THREAD_A, commandId }] : [],
    );
  });
}

test('holding Enter in the composer across completion never submits the next draft', async ({ page }) => {
  await openChat(page);
  await sendInThreadA(page, 'Erklär mir die Wartung.');
  await emit(page, started);
  await composer(page).fill('Und danach?');
  await page.keyboard.down('Enter');
  await expect(composer(page)).toHaveValue('Und danach?\n');
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeVisible();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(composer(page)).toHaveValue('Und danach?\n');
  expect(await page.evaluate(() => window.uiContractKiTurn.calls)).toHaveLength(1);
});

test('the composer ignores held Enter and keeps focus through sending, stopping and the return to Senden', async ({
  page,
}) => {
  await openChat(page);
  await composer(page).fill('Erklär mir die Wartung.');
  const send = page.getByRole('button', { name: 'Senden', exact: true });
  await send.focus();
  await page.keyboard.down('Enter');
  const stop = stopButton(page);
  await expect(stop).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(stop).not.toHaveAttribute('aria-busy');
  await page.keyboard.press('Space');
  await expect(stop).toHaveAttribute('aria-busy', 'true');
  await expect(stop).toBeFocused();
  await emit(page, { type: 'end', status: 'cancelled', message: 'Du hast die Antwort angehalten.' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(send).toBeFocused();
});

test('the stop asks the server to end the answer, holds it still at once and shows what the server kept', async ({
  page,
}) => {
  await openChat(page);
  const command = await sendInThreadA(page, 'Erklär mir die Wartung.');
  await emit(page, started);
  await emit(page, { type: 'text', delta: 'Zuerst prüfst du den Druck.' });
  // Enter while the answer runs starts a new line of the next message; it never stops the answer.
  await composer(page).fill('Und danach?');
  await composer(page).press('Enter');
  await expect(composer(page)).toHaveValue('Und danach?\n');
  await stopButton(page).click();
  await expect(stopButton(page), 'the stop shows in its first frame').toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => window.uiContractKiTurn.stops)).toEqual([
    { threadId: THREAD_A, commandId: command },
  ]);
  // Text the server sent before it saw the stop does not move the answer on.
  await emit(page, { type: 'text', delta: ' Dann das Ventil.' });
  await expect(timeline(page).getByText('Zuerst prüfst du den Druck.', { exact: true })).toBeVisible();

  await page.evaluate(
    ([id, key]) => {
      window.uiContractKiWindows[id] = {
        hasOlder: false,
        messages: [
          {
            key: `${key}:user`,
            sequence: 1,
            role: 'user',
            status: 'complete',
            text: 'Erklär mir die Wartung.',
            failure: null,
          },
          {
            key: `${key}:assistant`,
            sequence: 2,
            role: 'assistant',
            status: 'cancelled',
            text: 'Zuerst prüfst du',
            failure: 'Du hast die Antwort angehalten.',
          },
        ],
      };
    },
    [THREAD_A, command] as const,
  );
  await emit(page, { type: 'end', status: 'cancelled', message: 'Du hast die Antwort angehalten.' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(timeline(page).getByText('Du hast die Antwort angehalten.', { exact: true })).toBeVisible();
  await expect(
    timeline(page).getByText('Zuerst prüfst du', { exact: true }),
    'the answer ends where the server saved it',
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeVisible();
  // The click that stopped the answer never sends the draft typed meanwhile.
  await expect(composer(page)).toHaveValue('Und danach?\n');
  expect(await page.evaluate(() => window.uiContractKiTurn.calls.length)).toBe(1);
});

test('a stop pressed before the message is saved goes once the turn has its answer', async ({ page }) => {
  await openChat(page);
  const command = await sendInThreadA(page, 'Wie entlüfte ich?');
  await stopButton(page).click();
  await expect(stopButton(page)).toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => window.uiContractKiTurn.stops)).toEqual([]);
  await emit(page, started);
  await expect
    .poll(() => page.evaluate(() => window.uiContractKiTurn.stops))
    .toEqual([{ threadId: THREAD_A, commandId: command }]);
});

test('an answer that completed before the stop landed shows whole, with no stop', async ({ page }) => {
  await openChat(page);
  await sendInThreadA(page, 'Wie entlüfte ich?');
  await emit(page, started);
  await emit(page, { type: 'text', delta: 'Erst ' });
  await stopButton(page).click();
  await emit(page, { type: 'text', delta: 'das Ventil.' });
  await expect(timeline(page).getByText('Erst', { exact: true })).toBeVisible();
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(timeline(page).getByText('Erst das Ventil.', { exact: true })).toBeVisible();
  await expect(timeline(page).getByText('Du hast die Antwort angehalten.', { exact: true })).toHaveCount(0);
});

test("an earlier turn's failed stop never shows on the next turn's draft", async ({ page }) => {
  await openChat(page);
  await sendInThreadA(page, 'Wie entlüfte ich?');
  await emit(page, started);
  await page.evaluate(() => {
    window.uiContractKiHeldStops = [];
  });
  await stopButton(page).click();
  await expect.poll(() => page.evaluate(() => window.uiContractKiHeldStops?.length)).toBe(1);
  await emit(page, { type: 'text', delta: 'Erst das Ventil.' });
  await emit(page, { type: 'end', status: 'complete' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeVisible();
  await composer(page).fill('Und danach?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'u2', sequence: 3 },
    assistantItem: { id: 'a2', sequence: 4 },
  });
  await page.evaluate(() => window.uiContractKiHeldStops?.shift()?.release(false));
  await emit(page, { type: 'text', delta: 'Dann den Druck prüfen.' });
  await expect(timeline(page).getByText('Dann den Druck prüfen.', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('alert').filter({
      hasText: 'Die Antwort konnte nicht angehalten werden. Versuch es noch einmal.',
    }),
  ).toHaveCount(0);
  await expect(stopButton(page)).not.toHaveAttribute('aria-busy');
});

// An answer the page did not start, after a reload or in another tab: its thread shows it running, and
// „Stopp“ stops it by its command (the server stops only the caller's own: lib/ai/turn-route.test.ts).
const FOUND = '00000000-0000-4000-8000-0000000000f1';
const foundRunning = (status: 'streaming' | 'cancelled', text: string): AiThreadWindow => ({
  hasOlder: false,
  messages: [
    savedMessage(`${FOUND}:user`, 1, 'user', 'Was steht im Auftrag noch aus?'),
    { ...savedMessage(`${FOUND}:assistant`, 2, 'assistant', text), status },
    {
      key: `${FOUND}:tool:1`,
      sequence: 3,
      role: 'tool',
      status: status === 'streaming' ? 'streaming' : 'complete',
      revision: 1,
      label: 'Auftrag',
      control: 'read',
      outcome: null,
      doing: 'Liest Auftrag AUF-2026-104',
      summary: null,
      source: null,
      hasDetail: false,
      approval: null,
    },
  ],
});
const STOP_FAILED = 'Die Antwort konnte nicht angehalten werden. Versuch es noch einmal.';

test('an answer the page found running shows one busy line and the composer stops it by its command and says when refused', async ({
  page,
}) => {
  await openChat(page);
  await showThreadA(page, foundRunning('streaming', ''));
  const busy = timeline(page).locator('[aria-busy="true"]');
  await expect(busy.getByRole('status')).toHaveText('Liest Auftrag AUF-2026-104 …');
  await expect(busy).toHaveCount(1);
  const v = KI_LIVE_PROTOCOL;
  await liveEmit(page, { v, type: 'text', command: FOUND, at: 0, delta: 'Offen sind', saved: 0 });
  await expect(timeline(page).getByText('Offen sind', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.uiContractKiTurn.stopTaken = false;
  });
  await expect(busy.getByRole('button', { name: 'Stopp' })).toHaveCount(0);
  await stopButton(page).click();
  expect(await page.evaluate(() => window.uiContractKiTurn.stops)).toEqual([
    { threadId: THREAD_A, commandId: FOUND },
  ]);
  await expect(page.getByRole('alert').filter({ hasText: STOP_FAILED })).toBeVisible();
  await expect(stopButton(page)).not.toHaveAttribute('aria-busy');
  // One the server took holds still at once, until the thread reads the answer's end.
  await page.evaluate(() => {
    window.uiContractKiTurn.stopTaken = true;
  });
  await stopButton(page).click();
  await expect(stopButton(page)).toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => window.uiContractKiTurn.stops)).toHaveLength(2);
  await liveEmit(page, { v, type: 'text', command: FOUND, at: 10, delta: ' zwei Termine.', saved: 0 });
  await expect(
    timeline(page).getByText('Offen sind', { exact: true }),
    'text that comes while the stop is on its way does not move the answer on',
  ).toBeVisible();
});

test("a found answer's failed stop that comes after the next message was sent never shows at its draft", async ({
  page,
}) => {
  await openChat(page);
  await showThreadA(page, foundRunning('streaming', 'Offen sind'));
  await page.evaluate(() => {
    window.uiContractKiHeldStops = [];
  });
  await stopButton(page).click();
  await expect.poll(() => page.evaluate(() => window.uiContractKiHeldStops?.length)).toBe(1);
  // The answer ends before the stop's answer comes back.
  await page.evaluate(
    ([id, value]) => {
      window.uiContractKiWindows[id] = value;
    },
    [THREAD_A, foundRunning('cancelled', 'Offen sind')] as const,
  );
  await liveEmit(page, {
    v: KI_LIVE_PROTOCOL,
    type: 'end',
    command: FOUND,
    status: 'cancelled',
    failure: null,
    length: 10,
  });
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeVisible();
  await composer(page).fill('Und danach?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'u2', sequence: 4 },
    assistantItem: { id: 'a2', sequence: 5 },
  });
  await page.evaluate(() => window.uiContractKiHeldStops?.shift()?.release(false));
  await emit(page, { type: 'text', delta: 'Dann den Druck prüfen.' });
  await expect(timeline(page).getByText('Dann den Druck prüfen.', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: STOP_FAILED })).toHaveCount(0);
});

test('a found answer whose stop is refused after a message elsewhere runs on when the person comes back', async ({
  page,
}) => {
  await openChat(page);
  await showThreadA(page, foundRunning('streaming', 'Offen sind'));
  await page.evaluate(() => {
    window.uiContractKiHeldStops = [];
  });
  await stopButton(page).click();
  await expect.poll(() => page.evaluate(() => window.uiContractKiHeldStops?.length)).toBe(1);
  // A message in another chat, refused because this answer still runs, takes the stop's ownership.
  await threadLink(page, 'Entlüften').click();
  await composer(page).fill('Und danach?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await page.evaluate(() =>
    window.uiContractKiTurn.resolve?.({ kind: 'refused', message: 'Es läuft noch eine Antwort.' }),
  );
  await page.evaluate(() => window.uiContractKiHeldStops?.shift()?.release(false));
  await page.goBack();
  await expect(stopButton(page)).not.toHaveAttribute('aria-busy');
  const v = KI_LIVE_PROTOCOL;
  await liveEmit(page, { v, type: 'text', command: FOUND, at: 10, delta: ' zwei Termine.', saved: 0 });
  await expect(timeline(page).getByText('Offen sind zwei Termine.', { exact: true })).toBeVisible();
});

test('a stop the server did not take lets the answer run on and says so', async ({ page }) => {
  await openChat(page);
  const command = await sendInThreadA(page, 'Wie entlüfte ich?');
  await emit(page, started);
  await emit(page, { type: 'text', delta: 'Erst ' });
  await page.evaluate(() => {
    window.uiContractKiTurn.stopTaken = false;
  });
  await stopButton(page).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Die Antwort konnte nicht angehalten werden. Versuch es noch einmal.' }),
  ).toBeVisible();
  await expect(stopButton(page)).not.toHaveAttribute('aria-busy');
  await emit(page, { type: 'text', delta: 'das Ventil.' });
  await expect(timeline(page).getByText('Erst das Ventil.', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Schreibt …');

  // The stop had landed after all, only its answer was lost: the turn's stopped end shows the saved text.
  await page.evaluate(
    ([id, key]) => {
      window.uiContractKiWindows[id] = {
        hasOlder: false,
        messages: [
          {
            key: `${key}:user`,
            sequence: 1,
            role: 'user',
            status: 'complete',
            text: 'Wie entlüfte ich?',
            failure: null,
          },
          {
            key: `${key}:assistant`,
            sequence: 2,
            role: 'assistant',
            status: 'cancelled',
            text: 'Erst',
            failure: 'Du hast die Antwort angehalten.',
          },
        ],
      };
    },
    [THREAD_A, command] as const,
  );
  await emit(page, { type: 'end', status: 'cancelled', message: 'Du hast die Antwort angehalten.' });
  await page.evaluate(() => window.uiContractKiTurn.resolve?.({ kind: 'answered' }));
  await expect(
    timeline(page).getByText('Erst', { exact: true }),
    'a stopped end shows what the server kept',
  ).toBeVisible();
  await expect(timeline(page).getByText('Erst das Ventil.', { exact: true })).toHaveCount(0);
});

test('an answer stopped on another tab ends where the server saved it', async ({ page }) => {
  await openChat(page);
  await showThreadA(page, { messages: [], hasOlder: false });
  await expect.poll(() => liveThread(page)).toBe(THREAD_A);
  const v = KI_LIVE_PROTOCOL;
  await liveEmit(page, {
    v,
    type: 'started',
    command: 's',
    user: { sequence: 1, text: 'Wie entlüfte ich?' },
    answer: { sequence: 2 },
  });
  await liveEmit(page, { v, type: 'text', command: 's', at: 0, delta: 'Erst das Ventil öffnen', saved: 15 });
  // The stop kept less than this tab holds, so the tab reads the saved answer instead of guessing.
  await page.evaluate((id) => {
    window.uiContractKiWindows[id] = {
      hasOlder: false,
      messages: [
        {
          key: 's:user',
          sequence: 1,
          role: 'user',
          status: 'complete',
          text: 'Wie entlüfte ich?',
          failure: null,
        },
        {
          key: 's:assistant',
          sequence: 2,
          role: 'assistant',
          status: 'cancelled',
          text: 'Erst das Ventil',
          failure: 'Du hast die Antwort angehalten.',
        },
      ],
    };
  }, THREAD_A);
  await liveEmit(page, {
    v,
    type: 'end',
    command: 's',
    status: 'cancelled',
    failure: 'Du hast die Antwort angehalten.',
    length: 15,
  });
  await expect(timeline(page).getByText('Du hast die Antwort angehalten.', { exact: true })).toBeVisible();
  await expect(timeline(page).getByText('Erst das Ventil', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});
