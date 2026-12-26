import { expect, test, type Page } from '@playwright/test';
import type { TurnEvent } from '@/components/ki/turn-client';
import type { AiThreadSummary, AiThreadWindow, AiToolRow } from '@/lib/ai/thread-types';
import { expectKiHistory, KI_PHONE_SHELL_HEIGHT } from '@/lib/testing/drift/ki-history';
import { inactiveKiSuggestions } from '@/lib/testing/drift/ki-suggestions';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { recordRenders } from './render-recorder';

// Moving through WerkFlow KI's threads (werk-flow/werkflow-planning#537, brief non-negotiables
// 1, 2, 3, 5 and 6): a thread link acts on pointer-down, the list reads the threads in view ahead,
// the timeline renders only what is in view, older history pages in as the person scrolls up with
// nothing busy in the chat, and the React Compiler keeps a finished message's render.

const THREAD_A = '00000000-0000-4000-8000-0000000000c1';
const THREAD_B = '00000000-0000-4000-8000-0000000000c2';
/** A chat beyond the history the fixture's page has read, which only the search finds. */
const THREAD_UNLISTED = '00000000-0000-4000-8000-0000000000c9';

const composer = (page: Page) => page.getByRole('textbox', { name: 'Nachricht an WerkFlow KI' });
const threadLink = (page: Page, name: string) =>
  page.getByRole('complementary', { name: 'Chats' }).getByRole('link', { name, exact: true });
const timeline = (page: Page) => page.getByRole('list', { name: 'Verlauf' });
/** The chat's scroll region. */
const pageBody = (page: Page) => page.getByRole('main').locator('[data-page-body]');
const heldReads = (page: Page) => page.evaluate(() => window.uiContractKiHeldReads?.length ?? 0);
const heldThread = (page: Page, index: number) =>
  page.evaluate((at) => window.uiContractKiHeldReads?.[at]?.threadId, index);
const releaseFirst = (page: Page) => page.evaluate(() => window.uiContractKiHeldReads?.shift()?.release());

/** Opens the chat at desktop width with real layout, once the list read its threads ahead. */
async function openChat(page: Page): Promise<void> {
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  await page.waitForFunction(
    ([a, b]) => {
      const read = JSON.stringify(window.uiContractKiReadInputs);
      return read.includes(a) && read.includes(b);
    },
    [THREAD_A, THREAD_B] as const,
  );
}

test('„Chats durchsuchen“ searches only the chats, and a found chat opens in place', async ({ page }) => {
  await openChat(page);
  await threadLink(page, 'Material für die Heizung').click();
  await page
    .getByRole('complementary', { name: 'Chats' })
    .getByRole('button', { name: 'Chats durchsuchen' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Chats durchsuchen', exact: true });
  await dialog.getByRole('textbox', { name: 'Suchbegriff', exact: true }).fill('Kupfer');
  const found = dialog
    .getByRole('region', { name: 'Chats mit WerkFlow KI', exact: true })
    .getByRole('link', { name: /Entlüften/ });
  await expect(found).toContainText('Für den Lindenhof brauchst du 15er Kupfer.');
  await found.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Entlüften' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_B);
  expect(await page.evaluate(() => window.uiContractSearchReads)).toEqual([
    { query: 'Kupfer', sources: ['chats'] },
  ]);
});

// A press that asks for a new tab or window stays with the browser, which `next/link` leaves alone;
// the fixture's link only keeps the page from navigating.
test('a found chat beyond the read history opens with its title, and a new-tab press leaves it to the browser', async ({
  page,
}) => {
  await openChat(page);
  await setWindow(page, THREAD_UNLISTED, {
    messages: [savedMessage('speicher', 1, 'user', 'Wann spülen wir den Speicher im Lindenhof?')],
    hasOlder: false,
  });
  const search = async (query = 'Speicher') => {
    await page
      .getByRole('complementary', { name: 'Chats' })
      .getByRole('button', { name: 'Chats durchsuchen' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Chats durchsuchen', exact: true });
    await dialog.getByRole('textbox', { name: 'Suchbegriff', exact: true }).fill(query);
    return dialog.getByRole('region', { name: 'Chats mit WerkFlow KI', exact: true }).getByRole('link');
  };
  await (await search()).click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('chat')).toBeNull();
  await (await search()).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Speicher spülen' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_UNLISTED);
  // A second found chat keeps the first one's title for Back.
  await (await search('Kupfer')).getByText('Entlüften').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Entlüften' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Speicher spülen' })).toBeVisible();
});

async function setWindow(page: Page, threadId: string, value: AiThreadWindow): Promise<void> {
  await page.evaluate(
    ([id, next]) => {
      window.uiContractKiWindows[id] = next;
    },
    [threadId, value] as const,
  );
}

async function emit(page: Page, event: TurnEvent): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.uiContractKiTurn.emit !== null)).toBe(true);
  await page.evaluate((next) => window.uiContractKiTurn.emit?.(next), event);
}

const savedMessage = (key: string, sequence: number, role: 'user' | 'assistant', text: string) => ({
  key,
  sequence,
  role,
  status: 'complete' as const,
  text,
  failure: null,
});

/** `count` saved messages from `from` on: a short question, then a long answer of four paragraphs. */
function longHistory(from: number, count: number, hasOlder: boolean): AiThreadWindow {
  const answer = (sequence: number) =>
    Array.from(
      { length: 4 },
      (_, paragraph) =>
        `Antwort ${sequence}, Absatz ${paragraph + 1}: Prüf den Anlagendruck am Wärmeerzeuger und entlüfte die Heizkörper im Obergeschoss.`,
    ).join('\n\n');
  return {
    messages: Array.from({ length: count }, (_, index) => {
      const sequence = from + index;
      return sequence % 2 === 0
        ? savedMessage(`h${sequence}:user`, sequence, 'user', `Frage ${sequence}`)
        : savedMessage(`h${sequence}:assistant`, sequence, 'assistant', answer(sequence));
    }),
    hasOlder,
  };
}

test('a thread link opens on pointer-down, its click opens nothing more, and a key opens it too', async ({
  page,
}) => {
  await openChat(page);
  const link = threadLink(page, 'Entlüften');
  const box = await link.boundingBox();
  if (!box) throw new Error('The thread link must be on screen.');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const entries = await page.evaluate(() => history.length);
  await page.mouse.down();
  // Open before the button comes up.
  await expect(link).toHaveAttribute('aria-current', 'page');
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_B);
  await page.mouse.up();
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
  expect(new URL(page.url()).searchParams.get('chat')).toBe(THREAD_B);

  await threadLink(page, 'Material für die Heizung').focus();
  await page.keyboard.press('Enter');
  await expect(threadLink(page, 'Material für die Heizung')).toHaveAttribute('aria-current', 'page');
});

/** „Chat 1“ to „Chat <count>“, in list order. */
const numberedThreads = (count: number): AiThreadSummary[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    title: `Chat ${index + 1}`,
    createdAt: '2026-11-26T09:00:00.000Z',
    updatedAt: '2026-11-26T09:00:00.000Z',
    preview: null,
    waiting: [],
  }));

test('the list reads the threads in view ahead, one at a time and a hovered one first, and an opened one shows what was read at once', async ({
  page,
}) => {
  const listed = numberedThreads(40);
  const idOf = (title: string) => listed.find((thread) => thread.title === title)?.id;
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.addInitScript((threads) => {
    window.uiContractKiListedThreads = threads;
    window.uiContractKiHeldReads = [];
    window.uiContractKiWindows = {
      [threads[2]?.id ?? '']: {
        messages: [
          {
            key: 'v:assistant',
            sequence: 2,
            role: 'assistant',
            status: 'complete',
            text: 'Vorab gelesen.',
            failure: null,
          },
        ],
        hasOlder: false,
      },
    };
  }, listed);
  await openContractFixture(page, 'ki-chat', { stylesheet: true });

  // The first thread in view is read; the others wait for it.
  await expect.poll(() => heldReads(page)).toBe(1);
  expect(await heldThread(page, 0)).toBe(idOf('Chat 1'));
  // A thread the pointer moves over goes next.
  await threadLink(page, 'Chat 9').hover();
  await releaseFirst(page);
  await expect.poll(() => heldThread(page, 0)).toBe(idOf('Chat 9'));

  // The rest of the threads in view follow one by one; a thread out of view is not read.
  const inView = await page
    .getByRole('complementary', { name: 'Chats' })
    .locator('[data-thread-id]')
    .evaluateAll((links) =>
      links
        .filter((link) => link.getBoundingClientRect().top < window.innerHeight)
        .map((link) => link.getAttribute('data-thread-id')),
    );
  expect(inView.length).toBeLessThan(listed.length);
  for (let read = 2; read <= inView.length; read += 1) {
    await expect.poll(() => heldReads(page)).toBe(1);
    await releaseFirst(page);
  }
  const reads = await page.evaluate(() =>
    window.uiContractKiReadInputs.map((input) =>
      input && typeof input === 'object' && 'threadId' in input ? input.threadId : null,
    ),
  );
  expect(reads.toSorted()).toEqual(inView.toSorted());
  expect(reads).not.toContain(idOf('Chat 40'));

  // Opening a thread that was read ahead shows it at once, unconfirmed until its own read answers.
  await threadLink(page, 'Chat 3').click();
  await expect(timeline(page).getByText('Vorab gelesen.', { exact: true })).toBeVisible();
  await expect(timeline(page)).toHaveAttribute('data-unconfirmed', '');
  await expect.poll(() => heldThread(page, 0)).toBe(idOf('Chat 3'));
  await releaseFirst(page);
  await expect(timeline(page)).not.toHaveAttribute('data-unconfirmed');
});

test('a hovered thread keeps its place at the front when the minute turns', async ({ page }) => {
  const listed = numberedThreads(5);
  // 10:59:30 in Berlin: the next minute greets the day, which shows that the list drew it too.
  await page.clock.install({ time: new Date('2026-12-16T09:59:30.000Z') });
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.addInitScript((threads) => {
    window.uiContractKiListedThreads = threads;
    window.uiContractKiHeldReads = [];
  }, listed);
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  const greeting = page.getByRole('heading', { level: 2, name: /^Guten / });
  await expect(greeting).toHaveText('Guten Morgen, Tobias.');
  await expect.poll(() => heldThread(page, 0)).toBe(listed[0]?.id);

  await threadLink(page, 'Chat 4').hover();
  await page.clock.fastForward('01:00');
  await expect(greeting).toHaveText('Guten Tag, Tobias.');
  await releaseFirst(page);
  await expect.poll(() => heldThread(page, 0)).toBe(listed[3]?.id);
});

test('a long thread renders only what is in view, and older history pages in above as the person scrolls up, with nothing busy in the chat', async ({
  page,
}) => {
  await openChat(page);
  // Safari has no scroll anchoring; with the browser's own switched off, the timeline keeps the place.
  await pageBody(page).evaluate((body) => {
    body.style.overflowAnchor = 'none';
  });
  await setWindow(page, THREAD_A, longHistory(101, 40, true));
  await threadLink(page, 'Material für die Heizung').click();
  // The thread opens at its latest message, with only the entries in and near the view rendered.
  await expect(timeline(page).getByText('Frage 140', { exact: true })).toBeInViewport();
  expect(await timeline(page).locator(':scope > li').count()).toBeLessThan(20);
  await expect(timeline(page).getByText('Frage 102', { exact: true })).toHaveCount(0);

  await setWindow(page, THREAD_A, longHistory(61, 40, false));
  await page.evaluate(() => {
    window.uiContractKiHeldReads = [];
    window.uiContractKiReadInputs = [];
  });
  await pageBody(page).evaluate((body) => {
    body.scrollTop = 0;
  });
  // Near the top, the page before the oldest message is read, with nothing busy in the chat.
  await expect.poll(() => heldReads(page)).toBe(1);
  expect(await page.evaluate(() => window.uiContractKiReadInputs)).toEqual([
    expect.objectContaining({ threadId: THREAD_A, beforeSequence: 101 }),
  ]);
  await expect(page.getByRole('button', { name: 'Frühere Nachrichten laden' })).toHaveCount(0);
  await expect(pageBody(page).locator('[aria-busy="true"], [role="status"]')).toHaveCount(0);
  // A jump past the rendered entries stays where the person put it once they render.
  const reading = timeline(page).getByText('Antwort 101, Absatz 1', { exact: false });
  await expect(reading).toBeInViewport();
  expect(await pageBody(page).evaluate((body) => body.scrollTop)).toBe(0);
  const before = await reading.boundingBox();
  await releaseFirst(page);
  // The older page lands above without moving what the person reads.
  await expect(timeline(page).getByText('Frage 100', { exact: true })).toBeAttached();
  const after = await reading.boundingBox();
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(2);
  await pageBody(page).evaluate((body) => {
    body.scrollTop = 0;
  });
  await expect(timeline(page).getByText('Antwort 61, Absatz 1', { exact: false })).toBeInViewport();
  // The oldest page says nothing came before it: no further read.
  expect(await page.evaluate(() => window.uiContractKiReadInputs.length)).toBe(1);
});

for (const from of ['the end', 'an earlier entry'] as const)
  test(`a resize before the scroll event preserves a jump to the top from ${from}`, async ({ page }) => {
    await openChat(page);
    await setWindow(page, THREAD_A, longHistory(101, 40, true));
    await threadLink(page, 'Material für die Heizung').click();
    await expect(timeline(page).getByText('Frage 140', { exact: true })).toBeInViewport();

    const top = await timeline(page).evaluate(async (list, start) => {
      const body = list.closest<HTMLElement>('[data-page-body]');
      if (!body) throw new Error('The timeline needs a scroll region.');
      window.uiContractKiHeldReads = [];
      if (start === 'an earlier entry') body.scrollTop -= 100;
      // This frame has delivered the first scroll. ResizeObserver runs after the frame callback,
      // before the browser delivers the jump to the top in the next frame.
      await new Promise(requestAnimationFrame);
      const last = list.lastElementChild;
      if (!(last instanceof HTMLElement)) throw new Error('The timeline needs a rendered entry.');
      body.scrollTop = 0;
      last.style.paddingBottom = '64px';
      await new Promise(requestAnimationFrame);
      return body.scrollTop;
    }, from);
    expect(top, 'the resize must not undo the jump').toBe(0);
    await expect.poll(() => heldReads(page)).toBe(1);
  });

for (const change of [
  'narrower',
  'wider',
  'two entries grow',
  'jump back to the end',
  'scroll into new text',
] as const)
  test(`the chat respects the chosen position when entries reflow: ${change}`, async ({ page }) => {
    const wide = { width: 1280, height: 900 };
    const narrow = { width: 780, height: 900 };
    await page.setViewportSize(change === 'wider' ? narrow : wide);
    await openChat(page);
    await setWindow(page, THREAD_A, longHistory(100, 40, false));
    await threadLink(page, 'Material für die Heizung').click();
    const distance = () =>
      pageBody(page).evaluate((body) => body.scrollHeight - body.clientHeight - body.scrollTop);
    await expect(timeline(page).getByText('Antwort 139, Absatz 1')).toBeInViewport();
    await expect.poll(distance).toBe(0);

    const answer = timeline(page).locator(':scope > li').filter({ hasText: 'Antwort 139, Absatz 1' });
    if (change === 'scroll into new text') {
      await answer.evaluate(async (entry) => {
        const body = entry.closest<HTMLElement>('[data-page-body]');
        if (!body) throw new Error('The timeline needs a scroll region.');
        await new Promise(requestAnimationFrame);
        const oldEnd = body.scrollTop;
        entry.style.paddingBottom = '320px';
        body.scrollTop = oldEnd + 40;
        await new Promise(requestAnimationFrame);
      });
      expect(await distance(), 'the reader still has 280 px of new text below the view').toBe(280);
      return;
    }
    const height = () => answer.evaluate((entry) => entry.getBoundingClientRect().height);
    const before = await height();
    if (change === 'two entries grow') {
      await timeline(page).evaluate(async (list) => {
        // Grow both entries after this frame's scroll events, before ResizeObserver runs.
        await new Promise(requestAnimationFrame);
        const first = list.firstElementChild;
        const last = list.lastElementChild;
        const body = list.closest('[data-page-body]');
        if (!(first instanceof HTMLElement) || !(last instanceof HTMLElement) || !body)
          throw new Error('The timeline needs rendered entries.');
        if (first.getBoundingClientRect().bottom > body.getBoundingClientRect().top)
          throw new Error('The first rendered entry must be above the view.');
        first.style.paddingBottom = '80px';
        last.style.paddingBottom = '64px';
      });
    } else if (change === 'jump back to the end') {
      await answer.evaluate(async (entry) => {
        const body = entry.closest<HTMLElement>('[data-page-body]');
        if (!body) throw new Error('The timeline needs a scroll region.');
        body.scrollTop -= 180;
        await new Promise(requestAnimationFrame);
        body.scrollTop = body.scrollHeight;
        entry.style.paddingBottom = '64px';
      });
    } else await page.setViewportSize(change === 'wider' ? wide : narrow);
    expect(await height(), 'the answer changed height').not.toBe(before);
    await expect.poll(distance, 'the reflow keeps the latest answer in view').toBe(0);

    await answer.evaluate((entry) => {
      entry.style.paddingBottom = '128px';
    });
    await expect.poll(distance, 'the growing answer is still followed').toBe(0);
  });

for (const change of ['widening while reading', 'losing height below the reader'] as const)
  test(`the chat handles a browser clamp after ${change}, then the answer grows`, async ({ page }) => {
    await openChat(page);
    await setWindow(page, THREAD_A, longHistory(136, 4, false));
    await threadLink(page, 'Material für die Heizung').click();
    await expect(timeline(page).getByText('Antwort 139, Absatz 4')).toBeInViewport();

    const positions = await timeline(page).evaluate(async (list, kind) => {
      const body = list.closest<HTMLElement>('[data-page-body]');
      const answer = list.lastElementChild;
      if (!body || !(answer instanceof HTMLElement)) throw new Error('The chat needs a scrollable answer.');
      const offset = () => answer.getBoundingClientRect().top - body.getBoundingClientRect().top;
      const gap = () => body.scrollHeight - body.clientHeight - body.scrollTop;
      // Widening reflows the previous answer. Keep the one being read the same height.
      const inset = body.getBoundingClientRect().bottom - answer.getBoundingClientRect().bottom + gap();
      await new Promise(requestAnimationFrame);
      list.style.width = '65%';
      answer.style.height = `${body.clientHeight + 100 - inset}px`;
      await new Promise(requestAnimationFrame);
      body.scrollTop -= 50;
      await new Promise(requestAnimationFrame);
      const before = offset();
      const height = body.scrollHeight;
      if (kind === 'widening while reading') list.style.width = '';
      else answer.style.height = `${answer.offsetHeight - 140}px`;
      const shrink = height - body.scrollHeight;
      await new Promise(requestAnimationFrame);
      const after = { offset: offset(), gap: gap() };
      answer.style.height = `${answer.offsetHeight + 64}px`;
      await new Promise(requestAnimationFrame);
      return { before, shrink, after, grown: { offset: offset(), gap: gap() } };
    }, change);
    expect(positions.before).toBe(-50);
    expect(positions.shrink).toBeGreaterThan(50);
    if (change === 'widening while reading') {
      expect(positions.after.offset).toBe(positions.before);
      expect(positions.grown.offset).toBe(positions.before);
    } else {
      expect(positions.after.gap).toBe(0);
      expect(positions.grown.gap).toBe(0);
    }
  });

for (const movement of [
  'rounding during reflow',
  'rounding at the follow threshold',
  'slow scrolling',
] as const)
  test(`the chat follows fractional movement correctly: ${movement}`, async ({ page }) => {
    await openChat(page);
    // Double scale gives Chromium half-pixel scroll steps. Scale the boxes back so the
    // timeline measures them in the same CSS pixels as scrollTop, as at browser zoom.
    await pageBody(page).evaluate((body) => {
      body.style.zoom = '2';
      body.style.transform = 'scale(0.5)';
    });
    await setWindow(page, THREAD_A, longHistory(100, 2, false));
    await threadLink(page, 'Material für die Heizung').click();
    await expect(timeline(page).getByText('Antwort 101, Absatz 4')).toBeInViewport();

    const result = await timeline(page).evaluate(async (list, kind) => {
      const body = list.closest<HTMLElement>('[data-page-body]');
      if (!body) throw new Error('The timeline needs a scroll region.');
      if (kind === 'rounding at the follow threshold') {
        body.scrollTop = body.scrollHeight - body.clientHeight - 8;
      }
      await new Promise(requestAnimationFrame);
      const start = body.scrollTop;
      const height = body.scrollHeight;
      const initialGap = height - body.clientHeight - start;
      body.scrollTop -= 0.5;
      const step = start - body.scrollTop;
      if (kind === 'slow scrolling') {
        for (let i = 1; i < 20; i++) {
          await new Promise(requestAnimationFrame);
          body.scrollTop -= 0.5;
        }
        await new Promise(requestAnimationFrame);
      }
      list.style.width = '70%';
      await new Promise(requestAnimationFrame);
      return {
        initialGap,
        step,
        growth: body.scrollHeight - height,
        moved: start - body.scrollTop,
        gap: body.scrollHeight - body.clientHeight - body.scrollTop,
      };
    }, movement);
    if (movement === 'rounding at the follow threshold') expect(result.initialGap).toBe(8);
    expect(result.step).toBe(0.5);
    expect(result.growth).toBeGreaterThan(0);
    if (movement === 'slow scrolling') expect(result.moved).toBe(10);
    else expect(Math.abs(result.gap), 'rounding must not stop following').toBeLessThan(1);
  });

/** A read of turn `c`, saved after the turn's answer, which its turn saves when it starts. */
const turnRead = (key: string, sequence: number, label: string, summary: string): AiToolRow => ({
  key,
  sequence,
  role: 'tool',
  status: 'complete',
  revision: 2,
  label,
  control: 'read',
  outcome: 'ok',
  doing: null,
  summary,
  source: null,
  hasDetail: false,
  approval: null,
});

// A page boundary can fall between a turn's answer and its reads: the older page then brings the answer, which
// takes the read in, and with an earlier read of the turn both go onto the card of checks inside it.
for (const earlier of [false, true])
  test(`a turn's read on the newest page stays in place when the older page brings its answer${earlier ? ' and an earlier read' : ''}`, async ({
    page,
  }) => {
    await openChat(page);
    await pageBody(page).evaluate((body) => {
      body.style.overflowAnchor = 'none';
    });
    const result = 'Auftrag AUF-2026-0138 gelesen · Wärmepumpe 9 kW installieren';
    const read = turnRead('c:tool:1', 101, 'Auftrag', result);
    const newest = longHistory(102, 20, true);
    await setWindow(page, THREAD_A, { messages: [read, ...newest.messages], hasOlder: true });
    await threadLink(page, 'Material für die Heizung').click();
    await expect(timeline(page).getByText('Frage 120', { exact: true })).toBeInViewport();
    await setWindow(page, THREAD_A, {
      messages: [
        ...longHistory(61, 37, false).messages,
        savedMessage('c:user', 98, 'user', 'Frage c'),
        savedMessage('c:assistant', 99, 'assistant', 'Antwort c'),
        ...(earlier ? [turnRead('c:tool:0', 100, 'Kunden und Einsatzorte', '1 Kunde gefunden')] : []),
      ],
      hasOlder: false,
    });
    await page.evaluate(() => {
      window.uiContractKiHeldReads = [];
    });
    await pageBody(page).evaluate((body) => {
      body.scrollTop = 0;
    });
    await expect.poll(() => heldReads(page)).toBe(1);
    // The read's row: on the card of checks its name stands above its summary, so the row's top is what stays.
    const reading = timeline(page).getByText(result, { exact: true }).locator('xpath=ancestor::li[1]');
    await expect(reading).toBeInViewport();
    const before = await reading.boundingBox();
    const height = await pageBody(page).evaluate((body) => body.scrollHeight);
    await releaseFirst(page);
    await expect.poll(() => pageBody(page).evaluate((body) => body.scrollHeight)).toBeGreaterThan(height);
    // The read now stands inside its answer, on the card of checks with an earlier read, where it was read.
    await expect(reading, 'the read the person reads stays in view').toBeInViewport();
    const after = await reading.boundingBox();
    expect(
      Math.abs((after?.y ?? 0) - (before?.y ?? 0)),
      'the read the person reads stays put',
    ).toBeLessThanOrEqual(2);
    const answer = timeline(page).locator(':scope > li').filter({ hasText: 'Antwort c' });
    await expect(answer.getByText(result, { exact: true })).toBeVisible();
    await expect(answer.getByRole('button', { name: /^2 Prüfungen/ })).toHaveCount(earlier ? 1 : 0);
  });

test('while an answer streams, the messages before it keep their render', async ({ page }) => {
  await recordRenders(page, { name: 'AiMarkdown', prop: 'text' });
  await openChat(page);
  await setWindow(page, THREAD_A, {
    messages: [
      savedMessage('k:user', 1, 'user', 'Wie viel Rohr?'),
      savedMessage('k:assistant', 2, 'assistant', 'Zwei Meter.'),
    ],
    hasOlder: false,
  });
  await threadLink(page, 'Material für die Heizung').click();
  await expect(timeline(page).getByText('Zwei Meter.', { exact: true })).toBeVisible();
  await composer(page).fill('Und Fittinge?');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await emit(page, {
    type: 'started',
    userItem: { id: 'u', sequence: 3 },
    assistantItem: { id: 'a', sequence: 4 },
  });
  await emit(page, { type: 'text', delta: 'Vier ' });
  await expect(timeline(page).getByText('Vier', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.uiContractRenders = [];
  });
  await emit(page, { type: 'text', delta: 'Stück.' });
  await expect(timeline(page).getByText('Vier Stück.', { exact: true })).toBeVisible();
  // Only the answer being written rendered; the saved one kept its render.
  expect(await page.evaluate(() => window.uiContractRenders)).toEqual(['Vier Stück.']);
});

/** A short thread with older history: it opens within a screen of its top, so both reads start. */
async function presetShortThread(page: Page): Promise<void> {
  await page.addInitScript((id) => {
    window.uiContractKiWindows = {
      [id]: {
        messages: [
          {
            key: 'o:user',
            sequence: 10,
            role: 'user',
            status: 'complete',
            text: 'Wie viel Rohr?',
            failure: null,
          },
          {
            key: 'o:assistant',
            sequence: 11,
            role: 'assistant',
            status: 'complete',
            text: 'Zwei Meter.',
            failure: null,
          },
        ],
        hasOlder: true,
      },
    };
  }, THREAD_A);
}

/** Opens the short thread with its reads held: the latest messages first, then the page before them. */
async function openShortThreadHeld(page: Page): Promise<void> {
  await openChat(page);
  await page.evaluate(() => {
    window.uiContractKiHeldReads = [];
    window.uiContractKiReadInputs = [];
  });
  await threadLink(page, 'Material für die Heizung').click();
  await expect(timeline(page).getByText('Zwei Meter.', { exact: true })).toBeVisible();
  await expect.poll(() => heldReads(page)).toBe(2);
  expect(await page.evaluate(() => window.uiContractKiReadInputs)).toEqual([
    expect.not.objectContaining({ beforeSequence: expect.anything() }),
    expect.objectContaining({ beforeSequence: 10 }),
  ]);
}

test('older history that lands before the latest read leaves the thread unconfirmed until that read answers', async ({
  page,
}) => {
  await presetShortThread(page);
  await openShortThreadHeld(page);
  await page.evaluate(() => window.uiContractKiHeldReads?.splice(1, 1)[0]?.release());
  await expect.poll(() => heldReads(page)).toBe(1);
  await expect(timeline(page)).toHaveAttribute('data-unconfirmed', '');
  await releaseFirst(page);
  await expect(timeline(page)).not.toHaveAttribute('data-unconfirmed');
});

test('older history that lands after the latest read failed keeps its retry', async ({ page }) => {
  await presetShortThread(page);
  await openShortThreadHeld(page);
  await page.evaluate(() =>
    window.uiContractKiHeldReads?.shift()?.release({ success: false, error: 'background_read_failed' }),
  );
  const failure = page.getByRole('alert').filter({ hasText: 'Der Chat konnte nicht geladen werden' });
  await expect(failure).toBeVisible();
  await releaseFirst(page);
  await expect.poll(() => heldReads(page)).toBe(0);
  await expect(failure).toBeVisible();
  await expect(timeline(page)).toHaveAttribute('data-unconfirmed', '');
});

test('a thread whose own read is on its way when another opens is not read ahead again', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractKiHeldReads = [];
  });
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  // The read-ahead of the first thread waits; the second opens with its own read, then the first.
  await expect.poll(() => heldThread(page, 0)).toBe(THREAD_A);
  await threadLink(page, 'Entlüften').click();
  await expect.poll(() => heldReads(page)).toBe(2);
  await page.getByRole('button', { name: 'Neuer Chat', exact: true }).click();
  await releaseFirst(page);
  await releaseFirst(page);
  await expect.poll(() => heldReads(page)).toBe(0);
  const threads = await page.evaluate(() =>
    window.uiContractKiReadInputs.map((input) =>
      input && typeof input === 'object' && 'threadId' in input ? input.threadId : null,
    ),
  );
  expect(threads).toEqual([THREAD_A, THREAD_B]);
});

test('a live catch-up that lands after the latest read failed keeps its retry', async ({ page }) => {
  await openChat(page);
  await page.evaluate(() => {
    window.uiContractKiHeldReads = [];
    window.uiContractKiReadInputs = [];
  });
  // The thread was read ahead, so its channel catches up beside the read of its latest messages.
  await threadLink(page, 'Material für die Heizung').click();
  await expect.poll(() => heldReads(page)).toBe(1);
  await page.evaluate(() => {
    void window.uiContractKiLive.join?.();
  });
  await expect.poll(() => heldReads(page)).toBe(2);
  expect((await page.evaluate(() => window.uiContractKiReadInputs))[1]).toEqual(
    expect.objectContaining({ threadId: THREAD_A, afterSequence: expect.any(Number) }),
  );
  await page.evaluate(() =>
    window.uiContractKiHeldReads?.shift()?.release({ success: false, error: 'background_read_failed' }),
  );
  const failure = page.getByRole('alert').filter({ hasText: 'Der Chat konnte nicht geladen werden' });
  await expect(failure).toBeVisible();
  await releaseFirst(page);
  await expect.poll(() => heldReads(page)).toBe(0);
  await expect(failure).toBeVisible();
  await expect(timeline(page)).toHaveAttribute('data-unconfirmed', '');
});

// The heading is always visible, the full first row for admin (target set by the lead, 2026-12-18, revised: mockup padding outranks the first-row target).
for (const role of ['admin', 'buero', 'employee'] as const) {
  const height = KI_PHONE_SHELL_HEIGHT[role];
  test(`the phone shows recent history above the composer with the ${role} clock and navigation (${height} px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((current) => {
      window.uiContractKiRole = current;
    }, role);
    await openContractFixture(page, 'ki-chat', {
      stylesheet: true,
      extraCss: `${appFonts()} main { padding-bottom: ${height}px; } main > h1 { position: absolute; clip-path: inset(100%); }`,
    });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await expectKiHistory(page, role);
    expect(await inactiveKiSuggestions(page)).toEqual([]);
  });
}

test('the start check catches the lead sentence painted as a suggestion', async ({ page }) => {
  await openContractFixture(page, 'ki-chat', { stylesheet: true });
  const note = pageBody(page).getByText('Ich suche nur in dem, was du sehen darfst', { exact: false });
  await expect(note).toBeVisible();
  const text = await note.evaluate((item) => {
    item.style.backgroundColor = 'var(--panel)';
    return item.textContent;
  });
  expect(await inactiveKiSuggestions(page)).toEqual([text]);
});
