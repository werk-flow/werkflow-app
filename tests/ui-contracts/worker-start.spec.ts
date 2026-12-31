import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StoredToday } from '@/lib/field-sync/device/today-store';
import type { LiveClockState } from '@/lib/time-tracking/types';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { FIRST_REFRESH_WAIT_MS } from '@/components/dashboard/worker-start-timing';
import { appFonts } from './app-fonts';
import { RUNNING_CLOCK_STATE } from './clock-state-fixture';
import { loadContractBundle } from './open-fixture';

// A field worker's start page shows today and nothing else: the Einsätze of
// the phone's stored day, the clock with today's working time, and the own
// open Aufgaben. It reads the day only through E7's seam, never keeps a copy,
// and never shows an empty day it could not read.

const MAIN = (page: Page) => page.getByRole('main');

const EMPTY_DAY: StoredToday = {
  snapshot: {
    version: 'v1',
    berlinDate: '2026-11-17',
    validUntil: '2999-01-01T00:00:00.000Z',
    userId: '9b000000-0000-4000-8000-000000000001',
    organizationId: '9b000000-0000-4000-8000-0000000000a1',
    assignments: [],
  },
  confirmedAt: '2026-11-17T06:42:00.000Z',
  wipeGeneration: '',
};

const INSTRUCTION = {
  groupLabel: null,
  notes: null,
  required: true,
};

const TWO_EINSAETZE: StoredToday = {
  ...EMPTY_DAY,
  snapshot: {
    ...EMPTY_DAY.snapshot,
    assignments: [
      {
        jobId: '9b000000-0000-4000-8000-000000000021',
        jobNumber: 'AUF-2026-21',
        title: 'Heizung tauschen',
        requestedOutcome: null,
        plannedWorkingMinutes: null,
        visits: [{ startAt: '2026-11-17T07:00:00.000Z', endAt: '2026-11-17T09:30:00.000Z' }],
        customerName: 'Hausverwaltung Lindenhof GmbH',
        customerPhone: null,
        siteName: 'Lindenhof Haus 2',
        siteAddress: 'Lindenstraße 4, 70173 Stuttgart',
        accessNotes: null,
        contactName: null,
        contactRole: null,
        contactPhone: null,
        project: null,
        instructions: [
          {
            ...INSTRUCTION,
            id: '9b000000-0000-4000-8000-000000000031',
            content: 'Alte Therme abbauen',
            done: true,
          },
          {
            ...INSTRUCTION,
            id: '9b000000-0000-4000-8000-000000000032',
            content: 'Neue Therme setzen',
            done: false,
          },
        ],
      },
      {
        jobId: '9b000000-0000-4000-8000-000000000022',
        jobNumber: 'AUF-2026-22',
        title: 'Wartung Gastherme',
        requestedOutcome: null,
        plannedWorkingMinutes: null,
        visits: [{ startAt: null, endAt: null }],
        customerName: 'Erika Musterfrau',
        customerPhone: null,
        siteName: 'Wohnung Musterfrau',
        siteAddress: null,
        accessNotes: null,
        contactName: null,
        contactRole: null,
        contactPhone: null,
        project: { name: 'Sanierung Musterweg', projectNumber: 'PRJ-2026-3' },
        instructions: [
          { ...INSTRUCTION, id: '9b000000-0000-4000-8000-000000000033', content: 'Abgas messen', done: true },
        ],
      },
    ],
  },
};

/** Shortly after the fixture clock state's own instant, on its Berlin day. */
const CLOCK_DAY = '2026-09-12T08:31:00Z';

/** A stored day that ends one minute after the clock the test installs. */
const ENDING_DAY: StoredToday = {
  ...TWO_EINSAETZE,
  snapshot: { ...TWO_EINSAETZE.snapshot, validUntil: '2026-11-17T23:00:00.000Z' },
};

const STOPPED_CLOCK: LiveClockState = {
  ...RUNNING_CLOCK_STATE,
  status: 'clocked_out',
  isClockedIn: false,
  statusStartedAt: null,
  clockInTime: null,
  currentActivity: null,
  resumeActivity: null,
  todayMinutes: 452,
  workMinutes: 452,
};

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.evaluate(() => {
    window.uiContractFixture = 'worker-start';
  });
});

/** Mounts the start page over a device that answers `device` to its reads, at `now` when given. */
async function openStart(
  page: Page,
  device: { stored: StoredToday | null } | { fails: true },
  now?: string,
): Promise<void> {
  if (now) await page.clock.install({ time: new Date(now) });
  await page.evaluate((answer) => {
    window.workerStartDevice = answer;
  }, device);
  await loadContractBundle(page);
}

const einsaetze = (page: Page) => MAIN(page).getByRole('list', { name: 'Deine Einsätze heute' });

/** Moves the browser's signal and tells the page, as the browser's own `online` and `offline` events do. */
async function setSignal(page: Page, online: boolean): Promise<void> {
  await page.evaluate((next) => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => next });
    window.dispatchEvent(new Event(next ? 'online' : 'offline'));
  }, online);
}

test('a day with two Einsätze shows each one’s time, customer, place and next step, opening its work pack', async ({
  page,
}) => {
  await openStart(page, { stored: TWO_EINSAETZE });
  const rows = einsaetze(page).getByRole('link');
  // In the snapshot's order: by start, all-day visits first.
  await expect(rows).toHaveText([/^08:00 Uhr/, /^Ganztägig/]);

  const first = rows.filter({ hasText: 'Heizung tauschen' });
  await expect(first).toContainText('08:00 Uhr');
  await expect(first).toContainText('Heizung tauschen');
  await expect(first).toContainText('Hausverwaltung Lindenhof GmbH');
  // The place has its own line that wraps, so a long customer name never hides it.
  await expect(first.getByText('Lindenstraße 4, 70173 Stuttgart', { exact: true })).toBeVisible();
  // The next step is the first open instruction in the office's order.
  await expect(first).toContainText('Als Nächstes: Neue Therme setzen');
  await expect(first).toHaveAttribute('href', '/auftraege/AUF-2026-21');

  const second = rows.filter({ hasText: 'Wartung Gastherme' });
  await expect(second).toContainText('Ganztägig');
  await expect(second.getByText('Erika Musterfrau', { exact: true })).toBeVisible();
  await expect(second.getByText('Wohnung Musterfrau', { exact: true })).toBeVisible();
  await expect(second).toContainText('Alle Arbeitsschritte erledigt');
  await expect(second).toHaveAttribute('href', '/auftraege/projekt/PRJ-2026-3/AUF-2026-22');
  // Every clock action refreshes the start page; a prefetch in view would read each work pack again.
  await expect(first).toHaveAttribute('data-automatic-prefetch', 'false');
  await expect(MAIN(page).getByText(/Offline · Stand/)).toHaveCount(0);
});

test('an empty day says that nothing is planned today', async ({ page }) => {
  await openStart(page, { stored: EMPTY_DAY });
  await expect(MAIN(page).getByText('Keine Einsätze heute')).toBeVisible();
  await expect(MAIN(page).getByText('Heute ist nichts für dich geplant.')).toBeVisible();
  await expect(MAIN(page).getByText('0 Einsätze', { exact: true })).toBeVisible();
  await expect(MAIN(page).getByRole('link', { name: 'Einsatz öffnen' })).toHaveCount(0);
});

test('without signal the stored day stays listed under „Offline · Stand“', async ({ page }) => {
  await openStart(page, { stored: TWO_EINSAETZE });
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  await setSignal(page, false);
  await expect(MAIN(page).getByRole('status')).toHaveText('Offline · Stand 07:42');
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  await setSignal(page, true);
  await expect(MAIN(page).getByText(/Offline · Stand/)).toHaveCount(0);
});

test('without a stored day the page waits for the first refresh, then says the day is not on the phone', async ({
  page,
}) => {
  await openStart(page, { stored: null }, '2026-11-17T07:00:00Z');
  // While the start page's first refresh has its chance, the day loads; this page keeps no copy.
  await expect(MAIN(page).getByTestId('worker-start-einsaetze-loading')).toBeAttached();
  await expect(MAIN(page).getByText('Keine Einsätze heute')).toHaveCount(0);
  await expect(einsaetze(page)).toHaveCount(0);

  // A refresh that ends on a server error saves nothing and tells no one: the wait ends.
  await page.clock.runFor(FIRST_REFRESH_WAIT_MS);
  await expect(MAIN(page).getByText('Keine Einsätze auf diesem Gerät')).toBeVisible();
  await expect(MAIN(page).getByRole('button', { name: 'Für offline neu laden' })).toBeVisible();
  await expect(MAIN(page).getByTestId('worker-start-einsaetze-loading')).toHaveCount(0);

  // A later refresh that saves the day replaces the note.
  await page.evaluate((day) => window.workerStartContract.save(day), TWO_EINSAETZE);
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
});

test('a day the device holds for another organization of the person is not shown in this tab', async ({
  page,
}) => {
  await openStart(page, { stored: TWO_EINSAETZE });
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  // Another tab claimed the device for the person's second organization; this tab still shows the first.
  await page.evaluate(() =>
    window.workerStartContract.setScope({
      userId: '9b000000-0000-4000-8000-000000000001',
      organizationId: '9b000000-0000-4000-8000-0000000000b2',
      role: 'employee',
    }),
  );
  await expect(einsaetze(page)).toHaveCount(0);
  await expect(MAIN(page).getByText('Heizung tauschen')).toHaveCount(0);
});

test('a day that ended while the page stays open offers a reload instead of a skeleton', async ({ page }) => {
  await openStart(page, { stored: TWO_EINSAETZE });
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  // Berlin midnight: the device's read deletes the ended day and answers none.
  await page.evaluate(() => window.workerStartContract.save(null));
  await expect(MAIN(page).getByText('Keine Einsätze mehr auf diesem Gerät')).toBeVisible();
  await expect(MAIN(page).getByRole('button', { name: 'Neu laden' })).toBeVisible();
  await expect(MAIN(page).getByTestId('worker-start-einsaetze-loading')).toHaveCount(0);
});

test('without signal and without a stored day the page says the day is not on the phone', async ({
  page,
}) => {
  await openStart(page, { stored: null });
  await setSignal(page, false);
  await expect(MAIN(page).getByText('Keine Einsätze auf diesem Gerät')).toBeVisible();
  await expect(MAIN(page).getByText('Keine Einsätze heute')).toHaveCount(0);
});

test('a device that cannot be read shows its failure with a retry, never an empty day', async ({ page }) => {
  await openStart(page, { fails: true });
  const failure = MAIN(page).getByRole('alert');
  await expect(failure).toContainText('Deine Einsätze von heute konnten nicht gelesen werden');
  await expect(MAIN(page).getByText('Keine Einsätze heute')).toHaveCount(0);

  await page.evaluate((day) => {
    window.workerStartContract.device = { stored: day };
  }, TWO_EINSAETZE);
  await failure.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
});

test('a failed re-read keeps the day it read before beside its failure and retry', async ({ page }) => {
  await openStart(page, { stored: TWO_EINSAETZE });
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  // The next saved signal reads again, and the device fails this time.
  await page.evaluate(() => {
    window.workerStartContract.device = { fails: true };
    window.workerStartContract.notifySaved();
  });
  await expect(MAIN(page).getByRole('alert')).toContainText(
    'Deine Einsätze von heute konnten nicht gelesen werden',
  );
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
});

async function showStoppedClock(page: Page) {
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    STOPPED_CLOCK,
  );
}

test('the server’s calendar link keeps the keyboard focus while the day loads', async ({ page }) => {
  await page.evaluate(() => {
    window.workerStartServer = true;
  });
  await openStart(page, { stored: TWO_EINSAETZE }, '2026-11-17T06:00:00Z');
  const calendar = MAIN(page).getByRole('link', { name: 'Kalender', exact: true });
  await expect(calendar).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(calendar).toBeFocused();
  const original = await calendar.elementHandle();
  await page.evaluate(() => window.hydrateWorkerStart());
  await expect(MAIN(page).getByTestId('worker-start-einsaetze-loading')).toBeVisible();
  await page.evaluate(() => window.workerStartPending?.resolve());
  await expect(MAIN(page).getByText('2 Einsätze', { exact: true })).toBeVisible();
  await expect(calendar).toBeFocused();
  expect(await calendar.evaluate((node, server) => node === server, original)).toBe(true);
});

for (const arrival of ['before hydration', 'after hydration', 'after Tab to Kalender']) {
  test(`the server clock link preserves keyboard focus when the clock arrives ${arrival}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.evaluate(() => {
      window.workerStartServer = true;
    });
    await openStart(page, { stored: EMPTY_DAY }, CLOCK_DAY);
    const link = MAIN(page).getByTestId('worker-start-clock');
    const placeholders = link.locator('[data-slot="skeleton"]');
    await expect(placeholders).toHaveCount(2);
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    const original = await link.elementHandle();
    if (arrival === 'before hydration') await showStoppedClock(page);
    await page.evaluate(() => window.hydrateWorkerStart());
    await expect(MAIN(page).getByText('Gerade hat niemand Bereitschaft.')).toBeVisible();
    expect(
      await original.evaluate(
        (node) => node.isConnected && node === document.activeElement && node.matches(':focus-visible'),
      ),
    ).toBe(true);
    await page.evaluate(() => window.workerStartPending?.resolve());
    const calendar = MAIN(page).getByRole('link', { name: 'Kalender', exact: true });
    if (arrival !== 'before hydration') {
      // The device read starts in the content's mount effect, inside Suspense.
      await expect(MAIN(page).getByText('Keine Einsätze heute')).toBeVisible();
      await expect(placeholders).toHaveCount(2);
      if (arrival === 'after Tab to Kalender') {
        await page.keyboard.press('Tab');
        await expect(calendar).toBeFocused();
      }
      await showStoppedClock(page);
    }
    await expect(link).toContainText('Heute gearbeitet: 7 Std. 32 Min.');
    await expect(link).toHaveAttribute('href', '/zeiterfassung');
    await expect(link).toHaveCount(1);
    expect(errors).toEqual([]);
    expect(await link.evaluate((node, server) => node === server, original)).toBe(true);
    const target = arrival === 'after Tab to Kalender' ? calendar : link;
    await expect(target).toBeFocused();
    expect(await target.evaluate((node) => node.matches(':focus-visible'))).toBe(true);
  });
}

test('a running clock shows what runs since when and today’s working time up to the clock’s state', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await openStart(page, { stored: EMPTY_DAY }, CLOCK_DAY);
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await expect(clock).toHaveAttribute('href', '/zeiterfassung');
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    RUNNING_CLOCK_STATE,
  );
  // 30 recorded minutes and 30 running ones up to the state's 10:30.
  const status = clock.getByText('Du arbeitest gerade. Seit 10:00 Uhr.', { exact: true });
  await expect(status).toBeVisible();
  await expect(status).toHaveCSS('line-height', '16px');
  // An ellipsis hides the last digit of the start time without changing the DOM text.
  expect(await status.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  await expect(clock).toContainText('Heute bis 10:30 Uhr gearbeitet: 1 Std.');
  expect(await clock.evaluate((node) => node.getBoundingClientRect().height)).toBe(86);
});

test('a stopped clock shows today’s working time, and an unreachable clock no false hours', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await openStart(page, { stored: EMPTY_DAY }, CLOCK_DAY);
  const clock = MAIN(page).getByTestId('worker-start-clock');
  const checkClockSize = async () => {
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      const size = await clock.evaluate((node) => ({
        height: node.getBoundingClientRect().height,
        overflow: node.scrollWidth - node.clientWidth,
      }));
      expect(size, `Clock link at ${width}px`).toEqual({ height: width <= 375 ? 86 : 66, overflow: 0 });
    }
  };
  await checkClockSize();
  await showStoppedClock(page);
  await expect(clock).toContainText('Du bist nicht eingestempelt.');
  await expect(clock).toContainText('Heute gearbeitet: 7 Std. 32 Min.');
  await checkClockSize();

  await page.evaluate(() =>
    window.workerStartContract.setClock({
      state: null,
      confirmed: null,
      isReady: false,
      statusError: 'Netzwerkfehler',
    }),
  );
  await expect(clock).toContainText('Die Uhr ist gerade nicht erreichbar.');
  await expect(clock).not.toContainText('gearbeitet:');
  await checkClockSize();
});

test('a clock state of the day before shows no hours as today’s', async ({ page }) => {
  // The page stayed open past Berlin midnight and the clock has not read again yet.
  await openStart(page, { stored: EMPTY_DAY }, '2026-09-13T06:00:00Z');
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await showStoppedClock(page);
  await expect(clock).toContainText('Deine Stunden von heute siehst du in der Zeiterfassung.');
  await expect(clock).not.toContainText('gearbeitet:');
});

test('an action echoed after midnight shows no hours until the server confirms today', async ({ page }) => {
  // Clocked in after midnight: the echo's instant is today, its totals still the day before's.
  await openStart(page, { stored: EMPTY_DAY }, '2026-09-13T06:00:00Z');
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await page.evaluate(
    ({ echo, confirmed }) =>
      window.workerStartContract.setClock({ state: echo, confirmed, isReady: true, statusError: null }),
    {
      echo: {
        ...RUNNING_CLOCK_STATE,
        statusStartedAt: '2026-09-13T05:59:00.000Z',
        fetchedAt: '2026-09-13T05:59:00.000Z',
      },
      confirmed: STOPPED_CLOCK,
    },
  );
  await expect(clock).toContainText('Deine Stunden von heute siehst du in der Zeiterfassung.');
  await expect(clock).not.toContainText('gearbeitet:');
});

test('a clock the server never confirmed shows no hours, only its state', async ({ page }) => {
  // The first read failed, and an action kept on the phone moves the device's projection.
  await openStart(page, { stored: EMPTY_DAY }, CLOCK_DAY);
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: null, isReady: true, statusError: null }),
    RUNNING_CLOCK_STATE,
  );
  await expect(clock).toContainText('Du arbeitest gerade. Seit 10:00 Uhr.');
  await expect(clock).toContainText('Deine Stunden von heute siehst du in der Zeiterfassung.');
  await expect(clock).not.toContainText('gearbeitet:');
});

test('a day whose end passes leaves the page even when the read after it fails', async ({ page }) => {
  await openStart(page, { stored: ENDING_DAY }, '2026-11-17T22:59:00Z');
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  await page.evaluate(() => {
    window.workerStartContract.device = { fails: true };
  });
  // Berlin midnight: the expiry timer fires and the device cannot be read.
  await page.clock.runFor(61_000);
  await expect(einsaetze(page)).toHaveCount(0);
  await expect(MAIN(page).getByRole('alert')).toContainText(
    'Deine Einsätze von heute konnten nicht gelesen werden',
  );
});

test('the own open Aufgaben show their count and lead to the Aufgaben', async ({ page }) => {
  await openStart(page, { stored: EMPTY_DAY });
  const tasks = MAIN(page).getByTestId('worker-start-tasks');
  await expect(tasks).toHaveAttribute('href', '/aufgaben');
  await expect(tasks).toHaveText('Alle Aufgaben');
  await expect(tasks).toHaveAttribute('data-automatic-prefetch', 'false');
  const personal = MAIN(page).getByRole('region', { name: 'Für dich', exact: true });
  await expect(personal.getByText(/offen/)).toHaveCount(0);
  await page.evaluate(() => window.workerStartContract.setActionableCount(3));
  await expect(personal.getByText('3 offen', { exact: true })).toBeVisible();
  await expect(personal.getByRole('link', { name: 'Alle Aufgaben', exact: true })).toBeVisible();
});

test('even at zero tasks the on-call heading directly follows the full task link', async ({ page }) => {
  await loadWorkerStyles(page);
  await openStart(page, { stored: EMPTY_DAY });
  const main = MAIN(page);
  const tasks = main.getByRole('link', { name: 'Alle Aufgaben', exact: true });
  const heading = main.getByRole('heading', { name: 'Bereitschaft jetzt', level: 2, exact: true });
  await expect(main.getByText('Gerade hat niemand Bereitschaft.')).toBeVisible();
  // The day above both rows arrives on its own and moves them when it replaces its placeholder.
  await expect(main.getByText('Keine Einsätze heute')).toBeVisible();
  await expect(tasks.locator('svg')).toHaveCount(2);
  await expect(heading.locator('svg')).toHaveCount(1);
  await expect(main.getByRole('link', { name: /Bereitschaft/ })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /Bereitschaft/ })).toHaveCount(0);
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const row of [tasks, heading]) {
      await expect(row).toHaveCSS('height', '48px');
      await expect(row).toHaveCSS('border-top-width', '1px');
      await expect(row).toHaveCSS('padding-top', '10px');
      const icon = row === tasks ? 'svg.lucide-list-checks' : 'svg.lucide-phone-call';
      await expect(row.locator(icon)).toHaveCSS('width', width < 640 ? '20px' : '18px');
      await expect(row.locator('span')).toHaveCSS('font-size', width < 640 ? '15px' : '14px');
    }
    const bottom = await tasks.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(await heading.evaluate((el) => el.getBoundingClientRect().top)).toBe(bottom);
    const inset = await tasks.evaluate((link) => {
      const row = link.getBoundingClientRect();
      const [icon, chevron] = link.querySelectorAll('svg');
      if (!icon || !chevron) throw new Error('Missing task link icon or chevron');
      return [
        icon.getBoundingClientRect().left - row.left,
        row.right - chevron.getBoundingClientRect().right,
      ];
    });
    expect(inset).toEqual([0, 0]);
  }
});

test('„Bereitschaft jetzt“ follows the day, the clock and the Aufgaben, with who is on call and the own next shift', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.workerStartOnCall = {
      shifts: [
        {
          id: '9b000000-0000-4000-8000-000000000041',
          startsAt: '2026-11-17T16:00:00.000Z',
          endsAt: '2026-11-18T06:00:00.000Z',
          label: null,
          handoverNote: 'Schlüssel im Büro abholen.',
          cancelledAt: null,
          version: 1,
          members: [
            { employeeRecordId: 'er-1', name: 'Max Mustermann', phone: '0711 9876543' },
            { employeeRecordId: 'er-2', name: 'Kim Muster', phone: null },
          ],
          history: [],
        },
      ],
      ownNext: [
        {
          id: '9b000000-0000-4000-8000-000000000042',
          startsAt: '2026-11-21T16:00:00.000Z',
          endsAt: '2026-11-22T06:00:00.000Z',
          label: null,
          cancelledAt: null,
        },
      ],
    };
  });
  await openStart(page, { stored: EMPTY_DAY }, '2026-11-17T17:00:00.000Z');
  const onCall = MAIN(page).getByRole('heading', { level: 2, name: 'Bereitschaft jetzt', exact: true });
  await expect(onCall).toBeVisible();
  await expect(MAIN(page)).toContainText('Max Mustermann');
  await expect(MAIN(page).getByText('Telefonnummer fehlt')).toBeVisible();
  await expect(MAIN(page).getByText('Schlüssel im Büro abholen.')).toBeVisible();
  const phone = MAIN(page).getByRole('link', { name: /0711 9876543/ });
  await expect(phone).toHaveAttribute('href', 'tel:07119876543');
  // The registry's contract proves what the class paints.
  await expect(phone).toHaveClass(/(^| )press-feedback( |$)/);
  await expect(MAIN(page).getByText('Deine nächste Bereitschaft')).toBeVisible();
  // The heading is not a disclosure. Tab goes straight to the phone.
  const tasks = MAIN(page).getByRole('link', { name: 'Alle Aufgaben', exact: true });
  await tasks.focus();
  await page.keyboard.press('Tab');
  await expect(phone).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(tasks).toBeFocused();
  // A field worker reads the card; planning stays with Admin and Büro.
  await expect(MAIN(page).getByRole('link', { name: 'Bereitschaft planen' })).toHaveCount(0);
});

test('„Bereitschaft jetzt“ whose first read fails shows its failure with a retry, never a lasting skeleton', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.workerStartOnCallFails = true;
  });
  await openStart(page, { stored: EMPTY_DAY }, '2026-11-17T17:00:00.000Z');
  const failure = MAIN(page)
    .getByRole('alert')
    .filter({ hasText: 'Die Bereitschaft konnte nicht geladen werden' });
  await expect(failure).toBeVisible();
  // The failure stands under its heading, so it is clear what is missing.
  await expect(MAIN(page).getByRole('heading', { name: 'Bereitschaft jetzt' })).toBeVisible();

  await page.evaluate(() => {
    window.workerStartOnCallFails = false;
  });
  await failure.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(MAIN(page).getByText('Gerade hat niemand Bereitschaft.')).toBeVisible();
  await expect(failure).toHaveCount(0);
});

async function confirmFirstVisit(page: Page) {
  const jobId = '9b000000-0000-4000-8000-000000000021';
  const working: LiveClockState = {
    ...RUNNING_CLOCK_STATE,
    organizationId: TWO_EINSAETZE.snapshot.organizationId,
    activeJobId: jobId,
    currentActivity: { kind: 'work', allocationKind: 'job', jobId },
    fetchedAt: '2026-11-17T07:15:00Z',
  };
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    working,
  );
}

test('a confirmed clock waits for the matching day before showing the site and visit action', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await page.setViewportSize({ width: 320, height: 550 });
  await openStart(page, { stored: null }, '2026-11-17T07:15:00Z');
  const main = MAIN(page);
  const open = main.getByRole('link', { name: 'Einsatz öffnen', exact: true });
  const calendar = main.getByRole('link', { name: 'Kalender', exact: true });
  await expect(calendar).toBeVisible();
  const top = await calendar.evaluate((node) => node.getBoundingClientRect().top);
  await confirmFirstVisit(page);
  await expect(main.getByTestId('worker-start-clock')).toContainText('Heute bis 08:15 Uhr gearbeitet');
  await expect(main.getByTestId('worker-start-einsaetze-loading')).toBeVisible();
  await expect(open).toHaveCount(0);
  expect(await calendar.evaluate((node) => node.getBoundingClientRect().top)).toBe(top);

  const snapshot = TWO_EINSAETZE.snapshot;
  const siteAddress = 'Fernwärmeübergabestation am Heizkraftwerk 123, 70173 Stuttgart';
  const assignments = snapshot.assignments.map((job) => ({ ...job, siteAddress }));
  await page.evaluate((day) => window.workerStartContract.save(day), {
    ...TWO_EINSAETZE,
    snapshot: { ...snapshot, assignments },
  });
  await expect(open).toBeVisible();
  const site = main.getByRole('paragraph').filter({ hasText: siteAddress });
  await expect(site).toBeVisible();
  await expect(site).toHaveCSS('column-gap', '6px');
  await expect(site).toHaveCSS('margin-top', '2px');
  await expect(site).toHaveClass(/text-muted-foreground/);
  const pin = site.locator('svg');
  await expect(pin).toHaveAttribute('aria-hidden', 'true');
  await expect(pin).toHaveCSS('width', '15px');
  await expect(pin).toHaveCSS('height', '15px');
  expect(await site.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  expect(
    await site.evaluate((node) => node.clientHeight / parseFloat(getComputedStyle(node).lineHeight)),
  ).toBeGreaterThan(1);
});

test('only the confirmed scheduled job gets the current summary, site shortcuts and running row', async ({
  page,
}) => {
  const snapshot = TWO_EINSAETZE.snapshot;
  const stored = {
    ...TWO_EINSAETZE,
    snapshot: {
      ...snapshot,
      assignments: snapshot.assignments.map((assignment) => ({ ...assignment, contactPhone: '0711 000000' })),
    },
  };
  await openStart(page, { stored }, '2026-11-17T07:15:00Z');
  const current = MAIN(page).getByRole('link', { name: 'Einsatz öffnen' });
  const row = einsaetze(page).getByRole('link', { name: /Heizung tauschen/ });
  await expect(row).toBeVisible();
  await expect(current).toHaveCount(0);
  await confirmFirstVisit(page);
  await expect(current).toHaveAttribute('href', '/auftraege/AUF-2026-21');
  await expect(current).toHaveAttribute('data-automatic-prefetch', 'false');
  await expect(row).toContainText('Läuft');
  await expect(row).toContainText('bis 10:30');
  await expect(MAIN(page).getByText('Jetzt · 08:00–10:30')).toBeVisible();
  await expect(MAIN(page).getByRole('link', { name: 'Anrufen' })).toHaveAttribute('href', 'tel:0711000000');
  await expect(MAIN(page).getByRole('link', { name: 'Route' })).toHaveAttribute(
    'href',
    'geo:0,0?q=Lindenstra%C3%9Fe%204%2C%2070173%20Stuttgart',
  );
  await setSignal(page, false);
  await expect(current).toHaveCount(0);
  await expect(row).not.toContainText('Läuft');
  await setSignal(page, true);
  await expect(current).toBeVisible();
  await page.evaluate(() => window.workerStartContract.save(null));
  await expect(current).toHaveCount(0);
  await expect(row).toHaveCount(0);
});

test('one work pack shows all visit windows and loses its planned label at the first start', async ({
  page,
}) => {
  const snapshot = TWO_EINSAETZE.snapshot;
  const stored = {
    ...TWO_EINSAETZE,
    snapshot: {
      ...snapshot,
      assignments: snapshot.assignments.map((assignment) => ({
        ...assignment,
        visits: [...assignment.visits, { startAt: '2026-11-17T13:00:00Z', endAt: '2026-11-17T14:00:00Z' }],
      })),
    },
  };
  await openStart(page, { stored }, '2026-11-17T06:59:30Z');
  const row = einsaetze(page).getByRole('link', { name: /Heizung tauschen/ });
  await expect(MAIN(page).getByText('4 Einsätze', { exact: true })).toBeVisible();
  await expect(einsaetze(page).getByRole('link')).toHaveCount(2);
  await expect(row).toContainText('Geplant');
  await expect(row).toContainText('08:00 Uhr');
  await expect(row).toContainText('14:00 Uhr');
  await expect(row).toContainText('bis 15:00');
  await page.clock.fastForward(60_000);
  await expect(row).not.toContainText('Geplant');
  await expect(row).toBeVisible();
});

test('the greeting follows Berlin time and the profile, and the calendar is reachable before a day arrives', async ({
  page,
}) => {
  await openStart(page, { stored: null }, '2026-11-17T22:59:30Z');
  const main = MAIN(page);
  await expect(main.getByRole('heading', { name: 'Guten Abend', exact: true })).toBeVisible();
  await expect(main.getByText('Dienstag, 17. November', { exact: true })).toBeVisible();
  const calendar = main.getByRole('link', { name: 'Kalender', exact: true });
  await expect(calendar).toHaveAttribute('href', '/kalender');
  await expect(calendar).toHaveAttribute('data-automatic-prefetch', 'false');
  await expect(main.getByText('0 Einsätze', { exact: true })).toHaveCount(0);
  await page.evaluate(
    ({ userId, organizationId }) =>
      window.workerStartContract.setScope({ userId, organizationId, firstName: 'Kim', role: 'employee' }),
    EMPTY_DAY.snapshot,
  );
  await page.clock.fastForward(60_000);
  await expect(main.getByText('Mittwoch, 18. November', { exact: true })).toBeVisible();
  await page.clock.fastForward(5 * 60 * 60 * 1000);
  await expect(main.getByRole('heading', { name: 'Guten Morgen, Kim', exact: true })).toBeVisible();
});

test('the greeting and Berlin date keep their spacing when a long first name wraps', async ({ page }) => {
  await loadWorkerStyles(page);
  await openStart(page, { stored: null }, '2026-11-17T10:00:00Z');
  const main = MAIN(page);
  const title = (name: string) => main.getByRole('heading', { name, level: 2, exact: true });
  const date = main.getByText('Dienstag, 17. November', { exact: true });
  const clock = main.getByRole('region', { name: 'Zeiterfassung', exact: true });
  const check = async (label: string, phone: boolean) => {
    const heading = title(label);
    await expect(heading).toHaveCSS('font-size', phone ? '24px' : '26px');
    await expect(heading).toHaveCSS('font-weight', '600');
    await expect(heading).toHaveCSS('line-height', phone ? '30px' : '32.5px');
    await expect(date).toHaveCSS('font-size', phone ? '14px' : '13px');
    await expect(date).toHaveCSS('line-height', phone ? '21px' : '19.5px');
    const bottom = await heading.evaluate((node) => node.getBoundingClientRect().bottom);
    const top = await clock.evaluate((node) => node.getBoundingClientRect().top);
    const gaps = await date.evaluate(
      (node, edges) => {
        const rect = node.getBoundingClientRect();
        return [rect.top - edges.bottom, edges.top - rect.bottom];
      },
      { bottom, top },
    );
    expect(gaps).toEqual([4, 22]);
  };
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    // The greeting takes the title's place on the desktop. A title without a width counts as hidden.
    await expect(main.getByRole('heading', { name: 'Heute', level: 1, exact: true })).toBeVisible();
    await check('Guten Tag', width < 640);
  }
  await page.setViewportSize({ width: 320, height: 900 });
  const firstName = 'MaximilianeAlexandrineKatharinaElisabeth J.';
  await page.evaluate(
    ({ userId, organizationId, firstName }) =>
      window.workerStartContract.setScope({ userId, organizationId, firstName, role: 'employee' }),
    { ...EMPTY_DAY.snapshot, firstName },
  );
  const label = `Guten Tag, ${firstName}`;
  await check(label, true);
  const heading = title(label);
  expect(await heading.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(30);
  expect(await heading.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
});

test('a first name that wraps holds its lines before the browser knows the hour', async ({ page }) => {
  await loadWorkerStyles(page);
  await page.addStyleTag({ content: appFonts() });
  await page.evaluate(() => {
    window.workerStartServer = true;
    window.workerStartFirstName = 'Maximilian-Jonas';
  });
  await openStart(page, { stored: null }, '2026-11-17T06:00:00Z');
  const main = MAIN(page);
  const clock = main.getByTestId('worker-start-clock');
  // The link works before its figures are there, so it says where it leads.
  await expect(clock).toHaveAccessibleName('Zeiterfassung öffnen');
  const tops = async () => {
    const found = [];
    for (const width of [...PHONE_WIDTHS, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      found.push(await clock.evaluate((node) => node.getBoundingClientRect().top));
    }
    return found;
  };
  const server = await tops();
  await page.evaluate(() => {
    window.hydrateWorkerStart();
    window.workerStartPending?.resolve();
  });
  await expect(main.getByRole('heading', { name: /^Guten Morgen, Maximilian-Jonas$/ })).toBeVisible();
  expect(await tops()).toEqual(server);
  expect(server[0]).toBeGreaterThan(server.at(-2) ?? 0);
});

test('one project link stays above the phone clock, moves into the desktop panel and leaves on expiry', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await page.setViewportSize({ width: 375, height: 550 });
  const snapshot = ENDING_DAY.snapshot;
  const job = snapshot.assignments.find((item) => item.project);
  if (!job) throw new Error('Missing project job');
  await openStart(
    page,
    { stored: { ...ENDING_DAY, snapshot: { ...snapshot, assignments: [job] } } },
    '2026-11-17T22:59:00Z',
  );
  const state: LiveClockState = {
    ...RUNNING_CLOCK_STATE,
    organizationId: snapshot.organizationId,
    activeJobId: job.jobId,
    currentActivity: { kind: 'work', allocationKind: 'job', jobId: job.jobId },
    fetchedAt: '2026-11-17T22:59:00Z',
  };
  await page.evaluate(
    (clock) =>
      window.workerStartContract.setClock({
        state: clock,
        confirmed: clock,
        isReady: true,
        statusError: null,
      }),
    state,
  );
  const main = MAIN(page);
  const open = main.getByRole('link', { name: 'Einsatz öffnen', exact: true });
  const caption = main.getByText('Jetzt: Wartung Gastherme', { exact: true });
  await expect(main.getByText('1 Einsatz', { exact: true })).toBeVisible();
  await expect(main.getByRole('paragraph').filter({ hasText: 'Wohnung Musterfrau' })).toBeVisible();
  await expect(open).toHaveAttribute('href', '/auftraege/projekt/PRJ-2026-3/AUF-2026-22');
  await expect(main.getByRole('link', { name: 'Route', exact: true })).toHaveCount(0);
  await expect(main.getByRole('link', { name: 'Anrufen', exact: true })).toHaveCount(0);
  for (const width of [320, 375, 768, 1279, 1280, 1920]) {
    await page.setViewportSize({ width, height: 550 });
    await expect(caption).toHaveCount(width < 768 ? 1 : 0);
    await expect(open).toHaveCount(1);
    const box = await open.boundingBox();
    if (!box) throw new Error('Missing current job action');
    if (width < 768) {
      expect(box.width).toBe(width - 32);
      expect(box.height).toBe(52);
      expect(box.y + box.height).toBe(550 - 12);
      const tasks = main.getByRole('link', { name: 'Alle Aufgaben', exact: true });
      await tasks.focus();
      await expect(tasks).toBeInViewport({ ratio: 1 });
      expect((await open.boundingBox())?.y).toBe(box.y);
    } else {
      expect(box.height).toBe(44);
      expect(box.y + box.height).toBeLessThan(550 - 12);
    }
  }
  // The action changes its place with the width, and the keyboard stays on it.
  await open.focus();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 550 });
    await expect(caption).toHaveCount(width < 768 ? 1 : 0);
    await expect(open).toBeFocused();
  }
  await page.setViewportSize({ width: 375, height: 550 });
  await expect(caption).toBeVisible();
  await page.evaluate(() => {
    window.workerStartContract.device = { stored: null };
  });
  await page.clock.fastForward(61_000);
  await expect(open).toHaveCount(0);
  await expect(caption).toHaveCount(0);
  await expect(einsaetze(page)).toHaveCount(0);
});

async function loadWorkerStyles(page: Page) {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
}

/** The phones' widths, close enough together that every line that wraps in between is seen. */
const PHONE_WIDTHS = [320, 340, 360, 375, 390, 400, 405, 412, 430];

test('the employee day gives the current visit more room until personal actions have their own column', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await openStart(page, { stored: EMPTY_DAY }, '2026-11-17T07:00:00Z');
  const main = MAIN(page);
  // The day arrives on its own and changes its height when it replaces its placeholder.
  await expect(main.getByText('Keine Einsätze heute')).toBeVisible();
  const section = (name: string) =>
    main.getByRole('region', { name, exact: true }).evaluate((node) => {
      const { top, bottom, left, right, width } = node.getBoundingClientRect();
      return { top, bottom, left, right, width };
    });
  for (const width of [375, 1280, 1920, 2200]) {
    await page.setViewportSize({ width, height: 900 });
    const clock = await section('Zeiterfassung');
    const day = await section('Dein Tag');
    const tasks = await section('Für dich');
    if (width === 375) {
      expect(day.top - clock.bottom).toBe(26);
      expect(tasks.top - day.bottom).toBe(26);
    } else if (width === 1280) {
      expect(clock.width / day.width).toBeCloseTo(1.15, 3);
      expect(day.left - clock.right).toBe(36);
      expect(tasks.left).toBe(day.left);
      expect(tasks.top - day.bottom).toBe(30);
    } else {
      expect(clock.width).toBeCloseTo(day.width, 1);
      expect(tasks.width / day.width).toBeCloseTo(0.85, 3);
      expect(day.left - clock.right).toBe(40);
      expect(tasks.left - day.right).toBe(40);
      expect(tasks.right - clock.left).toBe(1640);
    }
  }
});

test('the first visit replaces its loading row without moving the day or its calendar link', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await openStart(page, { stored: null }, '2026-11-17T07:00:00Z');
  const main = MAIN(page);
  const placeholder = main.getByTestId('worker-start-einsaetze-loading');
  const calendar = main.getByRole('link', { name: 'Kalender', exact: true });
  await expect(placeholder).toBeVisible();
  // The Suspense fallback shows the same row; the day's own row stands once the device is read.
  await expect.poll(() => page.evaluate(() => window.workerStartContract.reads)).toBeGreaterThan(0);
  const widths = [320, 375, 768, 1280, 1920];
  const positions = async (rows: Locator) => {
    const tops = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      tops.push(await rows.evaluate((element) => element.getBoundingClientRect().top));
      tops.push(await calendar.evaluate((element) => element.getBoundingClientRect().top));
    }
    return tops;
  };
  const loading = await positions(placeholder);
  await page.evaluate((day) => window.workerStartContract.save(day), TWO_EINSAETZE);
  await expect(einsaetze(page)).toBeVisible();
  expect(await positions(einsaetze(page))).toEqual(loading);
});

test('a loading row is as high as a usual job, so a day of three keeps what stands under it', async ({
  page,
}) => {
  await loadWorkerStyles(page);
  await page.addStyleTag({ content: appFonts() });
  await openStart(page, { stored: null }, '2026-11-17T06:00:00Z');
  const main = MAIN(page);
  await expect(main.getByTestId('worker-start-einsaetze-loading')).toBeVisible();
  const tasks = main.getByTestId('worker-start-tasks');
  const tops = async () => {
    const found = [];
    for (const width of [...PHONE_WIDTHS, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      found.push(await tasks.evaluate((element) => element.getBoundingClientRect().top));
    }
    return found;
  };
  const loading = await tops();
  const snapshot = TWO_EINSAETZE.snapshot;
  const jobs = snapshot.assignments
    .slice(0, 1)
    .flatMap((job) =>
      ['1', '2', '3'].map((end) => ({ ...job, jobId: `9b000000-0000-4000-8000-00000000004${end}` })),
    );
  await page.evaluate((day) => window.workerStartContract.save(day), {
    ...TWO_EINSAETZE,
    snapshot: { ...snapshot, assignments: jobs },
  });
  await expect(einsaetze(page).getByRole('link')).toHaveCount(3);
  const moved = (await tops()).map((top, index) => Math.abs(top - (loading[index] ?? 0)));
  expect(Math.max(...moved), `moved ${moved.join(', ')} px`).toBeLessThanOrEqual(8);
});

for (const width of [320, 375]) {
  test(`a late current visit keeps the focused Kalender in place at ${width}px`, async ({ page }) => {
    await loadWorkerStyles(page);
    await page.setViewportSize({ width, height: 550 });
    const snapshot = TWO_EINSAETZE.snapshot;
    const stored = {
      ...TWO_EINSAETZE,
      snapshot: {
        ...snapshot,
        assignments: snapshot.assignments.map((assignment) => ({
          ...assignment,
          requestedOutcome:
            'Die Anlage im Heizungskeller austauschen und anschließend gemeinsam mit der Hausverwaltung in Betrieb nehmen.',
        })),
      },
    };
    await openStart(page, { stored }, '2026-11-17T07:15:00Z');
    await expect(einsaetze(page)).toBeVisible();
    const clock = MAIN(page).getByTestId('worker-start-clock');
    const calendar = MAIN(page).getByRole('link', { name: 'Kalender', exact: true });
    const open = MAIN(page).getByRole('link', { name: 'Einsatz öffnen', exact: true });
    await expect(open).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(clock).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(calendar).toBeFocused();
    await expect(calendar).toBeInViewport({ ratio: 1 });
    const before = await calendar.evaluate((node) => node.getBoundingClientRect().top);
    const loading = await clock.evaluate((node) => node.getBoundingClientRect().height);
    expect.soft(loading).toBe(86);
    await confirmFirstVisit(page);
    await expect(open).toHaveCount(1);
    await expect(calendar).toBeFocused();
    expect.soft(await clock.evaluate((node) => node.getBoundingClientRect().height)).toBe(loading);
    expect
      .soft(Math.abs((await calendar.evaluate((node) => node.getBoundingClientRect().top)) - before))
      .toBeLessThanOrEqual(8);
    await expect(calendar).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');
    await expect(einsaetze(page).getByRole('link', { name: /Heizung tauschen/ })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(calendar).toBeFocused();
    // Without a signal the visit leaves again, and the link must not leave the screen with it.
    const shown = await calendar.evaluate((node) => node.getBoundingClientRect().top);
    await setSignal(page, false);
    await expect(open).toHaveCount(0);
    await expect(calendar).toBeFocused();
    await expect(calendar).toBeInViewport({ ratio: 1 });
    const left = await calendar.evaluate((node) => node.getBoundingClientRect().top);
    expect(left).toBeGreaterThanOrEqual(Math.min(shown, before) - 8);
  });
}
