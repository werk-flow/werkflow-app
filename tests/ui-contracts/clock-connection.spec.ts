import { expect, test, type Page, type Route } from '@playwright/test';
import { removeRoute, routeFirst } from '../audit/support/network';
import { clockDock, clockStatus, runningClockLauncher } from '../golden/support/steps/time-clock';
import { CLOCK_OUTBOX_CHUNK_URL } from './clock-outbox-chunk';
import { RUNNING_CLOCK_STATE } from './clock-state-fixture';
import {
  ACCEPTED,
  CLOCKED_OUT_STATE,
  mountClock,
  recorded,
  type Server,
  unsentOnDevice,
  type Verdict,
} from './clock-unsent-support';

// What the clock dock shows while the connection changes (lib/field-sync/device/shown-clock.ts;
// decision record 0010, the amendment "what the clock shows while the connection changes"). Each
// test records every distinct screen of the dock and asserts the whole sequence: the clock never
// shows a state it is not sure of, and never passes through one on its way to the server's answer.

declare global {
  interface Window {
    clockScreens: string[];
  }
}

/** The clock the server holds once it recorded the kept start. */
const RECORDED_START = {
  ...RUNNING_CLOCK_STATE,
  sessionId: ACCEPTED.state?.sessionId ?? null,
  sessionVersion: 1,
};

/** Records each distinct screen of the dock from now on: its status line and its marker, or the failure. */
async function recordScreens(page: Page): Promise<void> {
  await page.evaluate(() => {
    const screen = (): string => {
      const dock = document.querySelector('[data-clock-fab]');
      if (!dock) return 'kein Dock';
      const status = dock.querySelector('[data-clock-status]');
      const marks = Array.from(dock.querySelectorAll('[data-clock-unsent], [data-clock-offline]'), (mark) =>
        mark.textContent.trim(),
      );
      return [status ? status.textContent.trim() || 'leer' : 'Fehler', ...marks].join(' · ');
    };
    window.clockScreens = [screen()];
    new MutationObserver(() => {
      const next = screen();
      if (window.clockScreens.at(-1) !== next) window.clockScreens.push(next);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
}

function screens(page: Page): Promise<string[]> {
  return page.evaluate(() => window.clockScreens);
}

/** The phone's network as the browser reports it, with the event a real browser fires. */
async function setConnection(page: Page, server: Server, online: boolean): Promise<void> {
  server.online = online;
  await page.evaluate((next) => {
    window.contractOnline = next;
    window.dispatchEvent(new Event(next ? 'online' : 'offline'));
  }, online);
}

/** Holds every send at the server until the returned call releases them. */
async function holdSends(page: Page): Promise<() => void> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/field-sync/v1/operations', async (route) => {
    await released;
    await route.fallback();
  });
  return release;
}

/** A catch-up read, as the Realtime provider starts one on a reconnect or a return to the app. */
async function catchUpRead(page: Page): Promise<void> {
  const answered = page.waitForResponse('**/api/time-tracking-state?**');
  await page.getByRole('button', { name: 'Zeitstatus aktualisieren', exact: true }).click();
  await answered;
}

/** A clock start from the stopped clock's sheet after the network went. */
async function tapStartOffline(page: Page, server: Server): Promise<void> {
  await setConnection(page, server, false);
  await page.getByRole('button', { name: 'Zeiterfassung starten', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Arbeit starten', exact: true }).click();
  await expect(clockStatus(page)).toHaveText('Arbeit');
}

/** The same start, once the outbox took it in. */
async function startOffline(page: Page, server: Server): Promise<void> {
  await tapStartOffline(page, server);
  // The outbox took the tap in, as on a phone that regains its signal long after the tap.
  await expect
    .poll(() =>
      page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('werkflow:unsent:clock:'))),
    )
    .toBe(false);
}

/** Taps „Arbeit starten“ on a page that never loaded the outbox's code; answers its held requests for that code. */
async function startWithoutOutboxCode(page: Page, server: Server): Promise<Route[]> {
  const requests: Route[] = [];
  await page.route(CLOCK_OUTBOX_CHUNK_URL, (route) => {
    requests.push(route);
  });
  await tapStartOffline(page, server);
  await expect.poll(() => requests.length).toBe(1);
  return requests;
}

/** When the person tapped, as the page wrote it down for the start it kept. */
function keptStartCapturedAt(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('werkflow:unsent:clock:'))
      .map((key) => String(Reflect.get(JSON.parse(localStorage.getItem(key) ?? '{}'), 'capturedAt'))),
  );
}

/** The screens of a kept start without network, up to its marker. */
const KEPT_START = ['Nicht eingestempelt', 'Nicht eingestempelt · Ohne Netz', 'Arbeit · Wartet auf Netz'];

/** A kept start without network, then the network back with its send held at the server. */
async function keptStartBackOnline(page: Page): Promise<{ server: Server; release: () => void }> {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  await recordScreens(page);
  await startOffline(page, server);
  const release = await holdSends(page);
  const sent = page.waitForRequest('**/api/field-sync/v1/operations');
  await setConnection(page, server, true);
  // The send left; the server has not recorded it yet, and a catch-up read answers its clock before it.
  await sent;
  await catchUpRead(page);
  return { server, release };
}

test('going offline keeps the confirmed clock and adds only the calm marker', async ({ page }) => {
  const server = await mountClock(page, RUNNING_CLOCK_STATE);
  await recordScreens(page);

  await setConnection(page, server, false);
  await expect(clockDock(page).locator('[data-clock-offline]')).toHaveText('Ohne Netz');
  await setConnection(page, server, true);
  await expect(clockDock(page).locator('[data-clock-offline]')).toHaveCount(0);

  expect(await screens(page)).toEqual(['Arbeit', 'Arbeit · Ohne Netz', 'Arbeit']);
});

test('back online with a kept clock-in, the clock shows it until the server confirmed it, never „Nicht eingestempelt“ in between', async ({
  page,
}) => {
  const { server, release } = await keptStartBackOnline(page);

  server.state = RECORDED_START;
  release();
  await expect(clockDock(page)).toHaveAttribute('data-clock-state', 'in');
  await expect(page.getByLabel('Zeitstatus')).toHaveText('Bereit: 1');

  expect(await screens(page)).toEqual([...KEPT_START, 'Arbeit · Wird übertragen', 'Arbeit']);
});

test('a return to the app while the kept clock-in is sent changes nothing on the clock until the server answered', async ({
  page,
}) => {
  const { server, release } = await keptStartBackOnline(page);
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await catchUpRead(page);

  server.state = RECORDED_START;
  release();
  await expect(clockDock(page)).toHaveAttribute('data-clock-state', 'in');

  expect(await screens(page)).toEqual([...KEPT_START, 'Arbeit · Wird übertragen', 'Arbeit']);
});

test('a kept clock-in is sent once with its captured time when the signal returns while the outbox code is still failing to load', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  const requests = await startWithoutOutboxCode(page, server);
  const [capturedAt] = await keptStartCapturedAt(page);

  // The return of the signal asks while the request without signal still runs, then that request fails.
  await setConnection(page, server, true);
  await requests[0]?.abort('internetdisconnected');
  await expect.poll(() => requests.length, 'The code is requested again without another event.').toBe(2);
  server.state = RECORDED_START;
  await requests[1]?.fallback();

  await expect(clockDock(page)).toHaveAttribute('data-clock-state', 'in');
  expect(server.sent).toMatchObject([{ capturedAt, payload: { action: 'start' } }]);
  expect(await keptStartCapturedAt(page)).toEqual([]);
});

test('three outbox scripts failing across reconnect still send the kept clock-in once at the tap time without another event', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  const scripts = [1, 2, 3].map((id) => `${CLOCK_OUTBOX_CHUNK_URL}?${id}`);
  await page.evaluate((urls) => {
    window.contractOutboxChunks = urls;
  }, scripts);
  const pending: Promise<Route>[] = [];
  for (const url of scripts) {
    const request = Promise.withResolvers<Route>();
    pending.push(request.promise);
    await page.route(url, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await routeFirst(page, 1, url, (route) => request.resolve(route));
  }

  await tapStartOffline(page, server);
  const held = await Promise.all(pending);
  const [capturedAt] = await keptStartCapturedAt(page);
  expect(capturedAt).toBeDefined();
  await setConnection(page, server, true);
  server.state = RECORDED_START;
  // Each import shares the remaining offline requests. Fail the next only once a new import has begun.
  for (const route of held) {
    const replacement = route === held.at(-1) ? null : page.waitForRequest(route.request().url());
    await route.abort('internetdisconnected');
    await replacement;
  }

  await expect(clockDock(page), 'The last script must load without another reconnect.').toHaveAttribute(
    'data-clock-state',
    'in',
  );
  expect(server.sent).toMatchObject([{ capturedAt, payload: { action: 'start' } }]);
  expect(await unsentOnDevice(page)).toEqual([]);
});

test('outbox code that arrives after its person left the clock attaches and sends nothing', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  const requests = await startWithoutOutboxCode(page, server);
  await setConnection(page, server, true);
  await requests[0]?.abort('internetdisconnected');
  await expect.poll(() => requests.length).toBe(2);

  await page.getByRole('button', { name: 'Zeiterfassung verlassen', exact: true }).click();
  await expect(clockDock(page)).toHaveCount(0);
  const chunk = await page.evaluateHandle(() => ({
    ran: new Promise<void>((resolve) => {
      document.addEventListener('load', () => resolve(), { capture: true, once: true });
    }),
  }));
  await requests[1]?.fallback();
  await chunk.evaluate(({ ran }) => ran);
  // An attached outbox would have asked for this lock by now, to take the kept start out of the page's store.
  await page.evaluate(() => navigator.locks.request('werkflow-kept-clock-actions', () => undefined));

  expect(await keptStartCapturedAt(page)).toHaveLength(1);
  expect(server.sent).toEqual([]);
});

test('outbox code that keeps failing is requested twice for one ask with signal, once without, and never again by itself', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  const requests = await startWithoutOutboxCode(page, server);
  const failRequest = async (count: number): Promise<void> => {
    await expect.poll(() => requests.length).toBe(count);
    await requests[count - 1]?.abort('internetdisconnected');
  };

  // The tap without signal asked once; the return of the signal asks twice.
  await failRequest(1);
  await setConnection(page, server, true);
  await failRequest(2);
  await failRequest(3);
  // A page that has gone on to its next clock read has requested nothing more.
  await catchUpRead(page);
  expect(requests).toHaveLength(3);

  // However many ask during one load, they share its two further ones.
  await setConnection(page, server, true);
  await expect.poll(() => requests.length).toBe(4);
  await setConnection(page, server, true);
  await setConnection(page, server, true);
  await failRequest(4);
  await failRequest(5);
  await failRequest(6);
  await catchUpRead(page);
  expect(requests).toHaveLength(6);

  // The start still waits on the phone, marked, and nothing was sent.
  await expect(clockDock(page).locator('[data-clock-unsent]')).toBeVisible();
  expect(await keptStartCapturedAt(page)).toHaveLength(1);
  expect(server.sent).toEqual([]);
});

test('a send that fails keeps the kept clock-in with its marker, and never shows the server’s clock before it', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  await recordScreens(page);
  await startOffline(page, server);

  // The phone reports network again, but the send does not arrive, as in a dead spot.
  await page.evaluate(() => {
    window.contractOnline = true;
    window.dispatchEvent(new Event('online'));
  });
  await catchUpRead(page);
  await setConnection(page, server, false);
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveText('Wartet auf Netz');

  expect(await screens(page)).toEqual([
    ...KEPT_START,
    'Arbeit · Wird übertragen',
    'Arbeit · Wartet auf Netz',
  ]);
});

test('a server answer that differs from the phone shows the server’s clock and the conflict together, nothing in between', async ({
  page,
}) => {
  const { server, release } = await keptStartBackOnline(page);

  server.verdict = { outcome: 'conflict', code: 'version_conflict' };
  release();
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveText('Konflikt');

  expect(await screens(page)).toEqual([
    ...KEPT_START,
    'Arbeit · Wird übertragen',
    'Nicht eingestempelt · Konflikt',
  ]);
});

test('a catch-up read that failed while the kept clock-in waited never shows its error once the send was recorded', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  await recordScreens(page);
  await startOffline(page, server);
  const release = await holdSends(page);
  const sent = page.waitForRequest('**/api/field-sync/v1/operations');
  await setConnection(page, server, true);
  await sent;
  server.stateFails = true;
  await catchUpRead(page);
  server.stateFails = false;

  server.state = RECORDED_START;
  release();
  await expect(clockDock(page)).toHaveAttribute('data-clock-state', 'in');

  expect(await screens(page)).toEqual([...KEPT_START, 'Arbeit · Wird übertragen', 'Arbeit']);
});

test('a clock read that fails after the send keeps the clock-in apart from the server’s older clock, also when the signal goes again', async ({
  page,
}) => {
  const { server, release } = await keptStartBackOnline(page);

  server.state = RECORDED_START;
  server.stateFails = true;
  release();
  await expect(clockDock(page).getByText('Der Zeitstatus konnte nicht sicher geladen werden')).toBeVisible();
  // Without network the held clock stays usable: a tap goes into the outbox behind the sent start.
  await setConnection(page, server, false);
  await expect(page.getByLabel('Zeitstatus')).toHaveText(/^Bereit/);
  // Its actions work, and the sheet still says why it offers a retry.
  await runningClockLauncher(page).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await expect(sheet.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  await expect(sheet.getByRole('status')).toHaveText('Der Zeitstatus konnte nicht sicher geladen werden.');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  server.stateFails = false;
  await setConnection(page, server, true);
  await expect(clockDock(page)).toHaveAttribute('data-clock-state', 'in');

  expect(await screens(page)).toEqual([...KEPT_START, 'Arbeit · Wird übertragen', 'Fehler', 'Arbeit']);
});

test('a clock read whose answer a refresh dropped never changes what the next tap without network expects', async ({
  page,
}) => {
  const { server, release } = await keptStartBackOnline(page);
  // Each clock read from now on waits at the server until the test answers it.
  const reads: Route[] = [];
  await page.route('**/api/time-tracking-state?**', (route) => {
    reads.push(route);
  });
  const sessionId = ACCEPTED.state?.sessionId ?? 'no session';

  // The server records the start, and the settled send asks for a read.
  server.state = RECORDED_START;
  release();
  await expect.poll(() => reads.length).toBe(1);
  // The signal goes and comes back while that read runs: its return asks for a read again, which
  // drops the running read's answer and follows it once.
  await setConnection(page, server, false);
  await setConnection(page, server, true);
  await setConnection(page, server, false);
  await reads[0]?.fulfill({ json: { success: true, state: RECORDED_START } });
  // The follow-up finds no network, so the clock the page read last stays the one before the send.
  await expect.poll(() => reads.length).toBe(2);
  await reads[1]?.abort('internetdisconnected');
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveText('Wartet auf Netz');
  await expect(page.getByLabel('Zeitstatus')).toHaveText(/^Bereit/);

  // A tap without network goes on from the session the recorded start left, never from the clock
  // the page read before it: the dropped answer never moved the time of the page's last read.
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(clockStatus(page)).toHaveText('Pause');
  await removeRoute(page, '**/api/time-tracking-state?**');
  server.state = { ...RECORDED_START, sessionVersion: 2 };
  await setConnection(page, server, true);
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveCount(0);
  expect(recorded(server).map((envelope) => envelope.payload)).toMatchObject([
    { action: 'start', expectedSessionId: null, expectedVersion: null },
    { action: 'switch', expectedSessionId: sessionId, expectedVersion: 1 },
  ]);
  expect(reads, 'The dropped read was followed exactly once.').toHaveLength(2);
});

test('a start whose outbox code cannot load shows its failure with a retry, no clock and no usable control', async ({
  page,
}) => {
  await mountClock(
    page,
    CLOCKED_OUT_STATE,
    () => {
      // An earlier visit left a start on the phone, and the outbox's code does not arrive.
      localStorage.setItem('werkflow:unsent:time', '1');
      window.contractOutboxGone = true;
    },
    ACCEPTED,
    /^Nicht bereit/,
  );
  await recordScreens(page);
  const failure = clockDock(page).getByText('Der Zeitstatus konnte nicht sicher geladen werden');
  await expect(failure).toBeVisible();
  // A successful clock read never ends it: the server's clock may stand before the waiting work.
  await page.getByRole('button', { name: 'Zeitstatus aktualisieren', exact: true }).click();
  // The retry loads the outbox's code again; the harness keeps it gone.
  await clockDock(page).getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(failure).toBeVisible();
  await expect(clockDock(page)).toHaveAttribute('data-clock-state', 'loading');
  // A tap would start from the server's clock, behind the start that waits on the phone.
  await expect(page.getByRole('button', { name: 'Zeiterfassung starten', exact: true })).toBeDisabled();

  expect((await screens(page)).filter((screen) => screen !== 'leer')).toEqual(['Fehler']);
});

test('taps after a send accepted just before the signal went are kept and go on from the session the send left', async ({
  page,
}) => {
  const server = await mountClock(page, CLOCKED_OUT_STATE);
  // Each recorded event answers a version of its own (1, 2, 3): a tap expects the one the event before it left.
  const sessionId = ACCEPTED.state?.sessionId ?? 'no session';
  Object.defineProperty(server, 'verdict', {
    get: (): Verdict => ({
      outcome: 'accepted',
      code: 'accepted',
      state: { sessionId, segmentId: null, version: recorded(server).length },
    }),
  });
  await recordScreens(page);
  await startOffline(page, server);
  const release = await holdSends(page);
  const sent = page.waitForRequest('**/api/field-sync/v1/operations');
  await setConnection(page, server, true);
  await sent;
  // The read after the send has no signal to answer on.
  let releaseReads = (): void => undefined;
  const readsReleased = new Promise<void>((resolve) => {
    releaseReads = resolve;
  });
  await page.route('**/api/time-tracking-state?**', async (route) => {
    await readsReleased;
    if (server.online) await route.fallback();
    else await route.abort('internetdisconnected');
  });

  // A short burst of signal: the server records the start, then the signal goes before the read answers.
  server.state = RECORDED_START;
  const followUpRead = page.waitForRequest('**/api/time-tracking-state?**');
  release();
  await followUpRead;
  await setConnection(page, server, false);
  releaseReads();
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveText('Wartet auf Netz');
  await expect(page.getByLabel('Zeitstatus')).toHaveText(/^Bereit/);

  // The taps go on from the clock shown, never from the server's clock read before the send.
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(clockStatus(page)).toHaveText('Pause');
  await page.getByRole('button', { name: 'Laufende Zeiterfassung öffnen', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Erfassung beenden', exact: true }).click();
  await expect(clockStatus(page)).toHaveText('Nicht eingestempelt');
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveText('Wartet auf Netz');

  // The signal returns: each tap is recorded once, behind the start, the first expecting what the start left.
  // A send that left before a return may arrive again after it (decision record 0010): the server records it once.
  server.state = CLOCKED_OUT_STATE;
  await setConnection(page, server, true);
  await expect(clockDock(page).locator('[data-clock-unsent]')).toHaveCount(0);
  expect(recorded(server).map((envelope) => envelope.payload)).toMatchObject([
    { action: 'start', expectedSessionId: null, expectedVersion: null },
    { action: 'switch', expectedSessionId: sessionId, expectedVersion: 1 },
    { action: 'end', expectedSessionId: sessionId, expectedVersion: 2 },
  ]);
  expect(await screens(page)).toEqual([
    ...KEPT_START,
    'Arbeit · Wird übertragen',
    'Arbeit · Wartet auf Netz',
    'Pause · Wartet auf Netz',
    'Nicht eingestempelt · Wartet auf Netz',
    'Nicht eingestempelt · Wird übertragen',
    'Nicht eingestempelt',
  ]);
});
