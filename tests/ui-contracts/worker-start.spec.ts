import { expect, test, type Page } from '@playwright/test';
import type { StoredToday } from '@/lib/field-sync/device/today-store';
import type { LiveClockState } from '@/lib/time-tracking/types';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { FIRST_REFRESH_WAIT_MS } from '@/components/dashboard/worker-start-timing';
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
      body: '<html lang="de"><body><div id="root"></div></body></html>',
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
  await expect(first).toHaveAttribute('href', '/auftraege/AUF-2026-21?von=heute');

  const second = rows.filter({ hasText: 'Wartung Gastherme' });
  await expect(second).toContainText('Ganztägig');
  await expect(second.getByText('Erika Musterfrau', { exact: true })).toBeVisible();
  await expect(second.getByText('Wohnung Musterfrau', { exact: true })).toBeVisible();
  await expect(second).toContainText('Alle Arbeitsschritte erledigt');
  await expect(second).toHaveAttribute('href', '/auftraege/projekt/PRJ-2026-3/AUF-2026-22?von=heute');
  // Every clock action refreshes the start page; a prefetch in view would read each work pack again.
  await expect(first).toHaveAttribute('data-automatic-prefetch', 'false');
  await expect(MAIN(page).getByText(/Offline · Stand/)).toHaveCount(0);
});

test('an empty day says that nothing is planned today', async ({ page }) => {
  await openStart(page, { stored: EMPTY_DAY });
  await expect(MAIN(page).getByText('Keine Einsätze heute')).toBeVisible();
  await expect(MAIN(page).getByText('Heute ist nichts für dich geplant.')).toBeVisible();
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

test('a running clock shows what runs since when and today’s working time up to the clock’s state', async ({
  page,
}) => {
  await openStart(page, { stored: EMPTY_DAY }, CLOCK_DAY);
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await expect(clock).toHaveAttribute('href', '/zeiterfassung');
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    RUNNING_CLOCK_STATE,
  );
  // 30 recorded minutes and 30 running ones up to the state's 10:30.
  await expect(clock).toContainText('Du arbeitest gerade. Seit 10:00 Uhr.');
  await expect(clock).toContainText('Heute bis 10:30 Uhr gearbeitet: 1 Std.');
});

test('a stopped clock shows today’s working time, and an unreachable clock no false hours', async ({
  page,
}) => {
  await openStart(page, { stored: EMPTY_DAY }, CLOCK_DAY);
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    STOPPED_CLOCK,
  );
  await expect(clock).toContainText('Du bist nicht eingestempelt.');
  await expect(clock).toContainText('Heute gearbeitet: 7 Std. 32 Min.');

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
});

test('a clock state of the day before shows no hours as today’s', async ({ page }) => {
  // The page stayed open past Berlin midnight and the clock has not read again yet.
  await openStart(page, { stored: EMPTY_DAY }, '2026-09-13T06:00:00Z');
  const clock = MAIN(page).getByTestId('worker-start-clock');
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    STOPPED_CLOCK,
  );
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
  await expect(tasks).toHaveText('Deine Aufgaben');
  await page.evaluate(() => window.workerStartContract.setActionableCount(3));
  await expect(tasks).toContainText('3 offen');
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
          handoverNote: '',
          cancelledAt: null,
          version: 1,
          members: [{ employeeRecordId: 'er-1', name: 'Max Mustermann', phone: '0711 9876543' }],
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
  const onCall = MAIN(page).getByText('Bereitschaft jetzt', { exact: true });
  await expect(onCall).toBeVisible();
  await expect(MAIN(page)).toContainText('Max Mustermann');
  const phone = MAIN(page).getByRole('link', { name: /0711 9876543/ });
  await expect(phone).toHaveAttribute('href', 'tel:07119876543');
  // This page renders without the stylesheet: the registry's contract proves what the class paints.
  await expect(phone).toHaveClass(/(^| )press-feedback( |$)/);
  await expect(MAIN(page).getByText('Deine nächste Bereitschaft')).toBeVisible();
  // Below today's Einsätze, the clock and the Aufgaben: the day comes first on a field worker's phone.
  const tasks = await MAIN(page).getByTestId('worker-start-tasks').boundingBox();
  const card = await onCall.boundingBox();
  expect(tasks && card && card.y > tasks.y).toBe(true);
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
  const jobId = '9b000000-0000-4000-8000-000000000021';
  const working: LiveClockState = {
    ...RUNNING_CLOCK_STATE,
    organizationId: snapshot.organizationId,
    activeJobId: jobId,
    currentActivity: { kind: 'work', allocationKind: 'job', jobId },
    fetchedAt: '2026-11-17T07:15:00Z',
  };
  await page.evaluate(
    (state) =>
      window.workerStartContract.setClock({ state, confirmed: state, isReady: true, statusError: null }),
    working,
  );
  await expect(current).toHaveAttribute('href', '/auftraege/AUF-2026-21?von=heute');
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
  await expect(row).toContainText('Geplant');
  await expect(row).toContainText('08:00 Uhr');
  await expect(row).toContainText('14:00 Uhr');
  await expect(row).toContainText('bis 15:00');
  await page.clock.fastForward(60_000);
  await expect(row).not.toContainText('Geplant');
  await expect(row).toBeVisible();
});
