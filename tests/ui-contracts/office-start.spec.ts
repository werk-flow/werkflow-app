import { expect, test, type Locator, type Page } from '@playwright/test';
import type { CalendarNavigationView } from '@/lib/calendar/navigation';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { expectNoSidewaysOverflow, expectTouchTargets } from '../audit/support/layout-measure';
import { appFonts } from './app-fonts';
import { firstLoadingRow } from './calendar-panel-support';
import { loadContractBundle } from './open-fixture';

async function openStart(
  page: Page,
  calendarTime?: string,
  standaloneWidth?: number,
  view: CalendarNavigationView = 'week',
  figures?: 'ready' | 'failed',
) {
  assertWorkspaceTestLock();
  if (calendarTime) {
    await page.setViewportSize({ width: standaloneWidth ?? 375, height: 812 });
    await page.clock.install({ time: new Date(calendarTime) });
  }
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(
    standaloneWidth
      ? url + '#' + view
      : calendarTime
        ? url + '#calendar' + (figures ? `:::${figures}` : '')
        : url,
  );
  await page.evaluate(() => {
    window.uiContractFixture = 'office-start';
  });
  await loadContractBundle(page);
  // The app's stylesheet, so a placeholder's skeletons take their rendered size.
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
}

test('the office start shows each Aufgaben section with its count, its first three items and the way into Aufgaben, never personnel approvals', async ({
  page,
}) => {
  await openStart(page);
  const filled = page.getByTestId('office-start-filled');
  await expect(filled.getByRole('heading', { name: 'Zeitfreigaben' })).toHaveCount(0);
  await expect(filled.getByRole('heading', { name: 'Urlaubsanträge' })).toHaveCount(0);
  await expect(filled.getByText('Max Mustermann')).toHaveCount(0);

  const overdue = filled.getByTestId('office-start-attention-overdue-job-tasks');
  await expect(overdue.getByRole('heading', { name: /^Überfällige Aufträge\s*\(5\)$/ })).toBeVisible();
  const rows = overdue.getByRole('link', { name: /^Auftrag / });
  await expect(rows).toHaveCount(3);
  await expect(rows).toContainText(['A-2026-001', 'A-2026-002', 'A-2026-003']);
  await expect(overdue.getByRole('link', { name: /^Auftrag A-2026-001 / })).toHaveAttribute(
    'href',
    '/auftraege/A-2026-001',
  );
  await expect(
    overdue.getByRole('link', { name: 'Überfällige Aufträge: alle 5 in Aufgaben' }),
  ).toHaveAttribute('href', '/aufgaben#aufgaben-overdueJob');

  const maintenance = filled.getByTestId('office-start-attention-due-maintenance-tasks');
  await expect(maintenance.getByRole('heading', { name: /^Fällige Wartungen\s*\(4\)$/ })).toBeVisible();
  const due = maintenance.getByRole('link', { name: /^Wartung / });
  await expect(due).toHaveCount(3);
  await expect(due).toContainText([
    'fällig seit 02.11.2026 · Heizzentrale Lindenhof',
    'fällig seit 12.11.2026',
    'fällig am 30.11.2026 · Heizzentrale Lindenhof',
  ]);
  await expect(
    maintenance.getByRole('link', {
      name: 'Wartung Gasbrennwertkessel, Speicher in Heizzentrale Lindenhof öffnen, fällig seit 02.11.2026',
    }),
  ).toHaveAttribute('href', '/service/wartung?q=WPL-2026-0000');
  await expect(
    maintenance.getByRole('link', { name: 'Fällige Wartungen: alle 4 in Aufgaben' }),
  ).toHaveAttribute('href', '/aufgaben#aufgaben-dueMaintenance');
});

test('the due maintenance follows the jobs past their last visit, as in Aufgaben', async ({ page }) => {
  await openStart(page);
  const headings = page.getByTestId('office-start-filled').getByRole('heading', { level: 3 });
  await expect(headings).toHaveText([/^Überfällige Aufträge/, /^Fällige Wartungen/]);
});

test('with nothing open the office start says so, but only while its read is current', async ({ page }) => {
  await openStart(page);
  await expect(page.getByTestId('office-start-empty').getByText('Alles erledigt.')).toBeVisible();
  await expect(
    page.getByTestId('office-start-attention-stale-empty').getByText('Alles erledigt.'),
  ).toHaveCount(0);
});

test('with only personnel tasks open the office start leads to Aufgaben instead of saying that all is done', async ({
  page,
}) => {
  await openStart(page);
  const start = page.getByTestId('office-start-personnel-only');
  await expect(
    start.getByText('Hier steht gerade nichts an. Andere offene Aufgaben findest du unter „Aufgaben“.'),
  ).toBeVisible();
  await expect(start.getByRole('link', { name: 'Aufgaben öffnen' })).toHaveAttribute('href', '/aufgaben');
  await expect(start.getByText('Alles erledigt.')).toHaveCount(0);
  await expect(start.getByText('Max Mustermann')).toHaveCount(0);
});

test('with only personnel tasks open a failed refresh keeps the way to Aufgaben explained, marked stale', async ({
  page,
}) => {
  await openStart(page);
  const start = page.getByTestId('office-start-personnel-only-stale');
  await expect(start.getByRole('status')).toContainText('konnten nicht aktualisiert werden');
  await expect(start.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  const kept = start.locator('[data-stale] [inert]');
  await expect(kept.getByText('Andere offene Aufgaben findest du unter „Aufgaben“.')).toBeVisible();
  await expect(kept.getByText('Aufgaben öffnen')).toBeVisible();
});

test('a failed Aufgaben read shows its retry; a loading one its placeholder', async ({ page }) => {
  await openStart(page);
  const failed = page.getByTestId('office-start-attention-failed');
  await expect(
    failed.getByText('Deine offenen Aufgaben konnten nicht geladen werden', { exact: false }),
  ).toBeVisible();
  await expect(failed.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  const loading = page.getByTestId('office-start-attention-loading');
  await expect(loading.locator('[data-slot="skeleton"]')).not.toHaveCount(0);
  await expect(loading.getByText('Alles erledigt.')).toHaveCount(0);
});

test('a stale read keeps its last tasks, due maintenance included, marked stale with one retry', async ({
  page,
}) => {
  await openStart(page);
  const region = page.getByTestId('office-start-attention-stale');
  const due = region.getByRole('link', { name: /^Wartung Gasbrennwertkessel, Speicher / });
  await expect(due).toBeVisible();
  expect(await due.evaluate((element) => element.closest('[data-stale]') !== null)).toBe(true);
  await expect(region.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
});

async function resolveCalendarRead(page: Page, index: number, title: string, success = true) {
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(index + 1);
  await page.evaluate(
    ({ index, title, success }) => window.calendarContract.resolveRead(index, title, success),
    { index, title, success },
  );
}

async function failCalendarRefresh(page: Page, standaloneWidth?: number, figures?: 'failed') {
  await openStart(page, '2026-09-08T10:00:00Z', standaloneWidth, 'week', figures);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const visit = page.getByRole('main').getByText('Rohrprüfung');
  await expect(visit).toBeVisible();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await resolveCalendarRead(page, 1, '', false);
  const alert = page
    .getByRole('main')
    .getByRole('alert')
    .filter({ hasText: 'Kalender konnte nicht aktualisiert werden' });
  await expect(alert).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aktualisieren' })).toHaveCount(0);
  return { alert, visit, calendarStale: true };
}

/** The phone's week locks its plan and leaves the queue beside it usable. Every other view locks as a whole. */
async function expectPlanLocked(page: Page, locked: boolean) {
  const grid = page.getByRole('main').locator('[data-calendar-scroll-container]');
  await expect
    .poll(() =>
      grid.evaluate((node) =>
        Boolean(node.closest('[inert]') ?? node.querySelector('[inert] [data-plantafel]')),
      ),
    )
    .toBe(locked);
}

async function retryCalendar(
  page: Page,
  { alert, visit, calendarStale }: Awaited<ReturnType<typeof failCalendarRefresh>>,
) {
  const retry = alert.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await expect(retry).toHaveAttribute('aria-busy', 'true');
  await expect(retry).toBeDisabled();
  if (!calendarStale) {
    await page.getByRole('button', { name: 'Parkplatz schließen' }).click();
    await expect(retry).toBeDisabled();
    await page.getByRole('button', { name: 'Parkplatz', exact: true }).click();
    await expect(retry).toHaveAttribute('aria-busy', 'true');
  }
  await expectPlanLocked(page, calendarStale);
  await expect(visit).toBeVisible();
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung bestätigt'));
  await expectPlanLocked(page, false);
  await expect(page.getByRole('main').getByText('Rohrprüfung bestätigt')).toBeVisible();
  await expect(alert).toHaveCount(0);
}

for (const width of [375, 1280]) {
  test(`a failed refresh leaves the calendar heading, Heute and planning action uncovered at ${width} px`, async ({
    page,
  }) => {
    const failed = await failCalendarRefresh(page, width);
    const main = page.getByRole('main');
    const views = main.getByRole('tablist', { name: 'Kalenderansicht' });
    if (width === 375) await expectTouchTargets(views, 'calendar views');
    expect(
      await views.evaluate((strip) => strip.scrollWidth - strip.clientWidth),
      'all three views fit',
    ).toBe(0);
    await main.getByRole('heading', { name: 'Kalender', level: 1 }).click({ trial: true });
    await main.getByRole('button', { name: 'Heute', exact: true }).click({ trial: true });
    await main.getByRole('button', { name: 'Einsatz planen' }).click({ trial: true });
    await retryCalendar(page, failed);
  });
}

for (const [view, next, previous] of [
  ['week', 'Nächste Woche', 'Vorherige Woche'],
  ['day', 'Nächster Tag', 'Vorheriger Tag'],
  ['month', 'Nächster Monat', 'Vorheriger Monat'],
] as const) {
  test(`returning to a failed ${view} with j then t or the arrows keeps edits locked until recovery`, async ({
    page,
  }) => {
    await openStart(page, '2026-09-08T10:00:00Z', 375, view);
    await resolveCalendarRead(page, 0, 'Rohrprüfung');
    const grid = page.getByRole('main').locator('[data-calendar-scroll-container]');
    await expect(grid).toHaveAttribute('data-calendar-state', 'ready');
    await page.evaluate(() => window.calendarContract.emit('jobs'));
    await resolveCalendarRead(page, 1, '', false);
    const retry = page.getByRole('alert').getByRole('button', { name: 'Erneut versuchen' });
    await expect(retry).toBeVisible();
    let index = 2;
    for (const back of ['t', 'k', 'arrows']) {
      if (back === 'arrows') await page.getByRole('button', { name: next }).click();
      else await page.keyboard.press('j');
      await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(index + 1);
      if (back === 'arrows') await page.getByRole('button', { name: previous }).click();
      else await page.keyboard.press(back);
      await expect
        .poll(() => page.evaluate((i) => window.calendarContract.windowSignals[i]?.aborted, index))
        .toBe(true);
      await resolveCalendarRead(page, index++, 'Veraltete Antwort');
      await expectPlanLocked(page, true);
      await expect(retry).toBeEnabled();
    }
    await retry.click();
    await resolveCalendarRead(page, index, 'Bestätigt');
    await expectPlanLocked(page, false);
    await expect(retry).toHaveCount(0);
  });
}

test('embedded calendar keeps Aufgaben clickable through a failed refresh and recovers in place', async ({
  page,
}) => {
  const failed = await failCalendarRefresh(page);
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  await expect(page.getByRole('main').getByText('Offene Aufgaben')).toBeVisible();
  await page.getByRole('tab', { name: 'Kalender' }).click();
  await expect(failed.visit).toBeVisible();
  await retryCalendar(page, failed);
});

test("failed figures show their own retry and leave Admin's calendar and Aufgaben usable", async ({
  page,
}) => {
  const failed = await failCalendarRefresh(page, undefined, 'failed');
  const figures = page.getByRole('main').getByRole('region', { name: 'Wochenzahlen' });
  await expect(figures.getByRole('alert')).toContainText('Die Wochenzahlen konnten nicht geladen werden');
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  await expect(page.getByRole('main').getByText('Offene Aufgaben')).toBeVisible();
  await page.getByRole('tab', { name: 'Kalender' }).click();
  await retryCalendar(page, failed);
  await page.evaluate(() => {
    window.weeklyFiguresContract.failure = null;
  });
  await figures.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(figures.getByRole('alert')).toHaveCount(0);
  await expect(figures.getByText('Überfällig am Ende der Woche')).toBeVisible();
});

test("a changed request reads Admin's figures again and never the calendar; a failed refresh keeps them, marked stale", async ({
  page,
}) => {
  await openStart(page, '2026-09-08T10:00:00Z', undefined, 'week', 'ready');
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const main = page.getByRole('main');
  const figures = main.getByRole('region', { name: 'Wochenzahlen' });
  await expect(figures.getByText('6', { exact: true })).toBeVisible();
  const link = figures.getByRole('link', { name: 'Wochenzahlen' });
  await link.focus();
  await page.evaluate(() => window.calendarContract.emit('client_requests'));
  await expect(figures.getByText('7', { exact: true })).toBeVisible();
  await expect(link).toBeFocused();

  await page.evaluate(() => {
    window.weeklyFiguresContract.failure = 'load_failed';
    window.calendarContract.emit('client_requests');
  });
  await expect(figures.getByRole('status')).toContainText('konnten nicht aktualisiert werden');
  await expect(figures.getByText('7', { exact: true })).toBeVisible();
  await expect(main.getByText('Rohrprüfung')).toBeVisible();
  await page.evaluate(() => {
    window.weeklyFiguresContract.failure = null;
  });
  await figures.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(figures.getByText('9', { exact: true })).toBeVisible();
  await expect(figures.getByRole('status')).toHaveCount(0);
  expect(await page.evaluate(() => window.calendarContract.reads.length), 'calendar reads').toBe(1);
});

/** Opens Admin's figures on their first answer: six overdue. */
async function openFigures(page: Page) {
  await openStart(page, '2026-09-08T10:00:00Z', undefined, 'week', 'ready');
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const figures = page.getByRole('main').getByRole('region', { name: 'Wochenzahlen' });
  await expect(figures.getByText('6', { exact: true })).toBeVisible();
  return figures;
}

test("a finished job reads Admin's figures again, though its event is not published, beside the calendar's own read of its jobs", async ({
  page,
}) => {
  const figures = await openFigures(page);
  await page.evaluate(() => window.calendarContract.emit('jobs', { id: 'job-1', status: 'fertig' }));
  await expect(figures.getByText('7', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
});

test("a follow-up that falls due while Start is open reads Admin's figures again", async ({ page }) => {
  const figures = await openFigures(page);
  // One due before the page opened is in the first answer and asks for nothing.
  await page.clock.runFor('25:00');
  await expect(figures.getByText('6', { exact: true })).toBeVisible();
  // The minute tick asks once past the due time and once more a tick later.
  await page.clock.runFor('06:00');
  await expect.poll(() => page.evaluate(() => window.weeklyFiguresContract.reads)).toBe(3);
  await expect(figures.getByText('6', { exact: true })).toHaveCount(0);
});

for (const [when, dueAt] of [
  ["between the figures' read and the one of Aufgaben", '2026-09-08T10:00:30Z'],
  ['for the server only after a browser running ahead had opened Start', '2026-09-08T09:59:40Z'],
] as const) {
  test(`a callback that fell due ${when} reads Admin's figures again`, async ({ page }) => {
    const figures = await openFigures(page);
    await page.evaluate((due) => window.weeklyFiguresContract.listOverdueCallback?.(due), dueAt);
    await page.clock.runFor('01:00');
    await expect(figures.getByText('7', { exact: true })).toBeVisible();
  });
}

test("every task can be scrolled fully into view under Admin's figures on a low phone and in a low window, also when they are stale", async ({
  page,
}) => {
  const figures = await openFigures(page);
  await page.evaluate(() => {
    window.weeklyFiguresContract.failure = 'load_failed';
    window.calendarContract.emit('client_requests');
  });
  await expect(figures.getByRole('status')).toContainText('konnten nicht aktualisiert werden');
  await page.getByRole('tab', { name: 'Aufgaben' }).click();
  const tasks = page.getByRole('main').getByRole('complementary', { name: 'Was ansteht' });
  // The shell's bars take about 120 px of a 667 px and a 568 px high phone, and 80 px of a window 400 px high.
  for (const size of [
    { width: 375, height: 547 },
    { width: 320, height: 448 },
    { width: 768, height: 320 },
    { width: 1280, height: 320 },
    { width: 1920, height: 320 },
  ]) {
    await page.setViewportSize(size);
    const rows = tasks.getByRole('link', { name: /^(Auftrag|Wartung) / });
    await expect(rows, `rows at ${size.width} px`).toHaveCount(6);
    for (const row of await rows.all()) {
      await row.scrollIntoViewIfNeeded();
      await expect(row, `at ${size.width} px`).toBeInViewport({ ratio: 1 });
    }
  }
});

test("a refused read takes Admin's figures away, even while the page still knows the old role", async ({
  page,
}) => {
  const figures = await openFigures(page);
  await page.evaluate(() => {
    window.weeklyFiguresContract.failure = 'not_authorized';
    window.calendarContract.emit('organization_members');
  });
  await expect(figures).toHaveCount(0);
  await expect(page.getByRole('main').getByText('Rohrprüfung')).toBeVisible();
});

test("Admin's figures and their way to the Wochenzahlen leave with the role and never show another organization's numbers", async ({
  page,
}) => {
  const figures = await openFigures(page);
  const link = page.getByRole('link', { name: 'Wochenzahlen' });
  await expect(link).toHaveAttribute('href', '/kennzahlen');
  for (const role of ['buero', 'employee'] as const) {
    await page.evaluate(
      (next) => window.weeklyFiguresContract.setMembership?.({ orgId: 'org-a', role: next }),
      role,
    );
    await expect(figures, role).toHaveCount(0);
    await expect(link, role).toHaveCount(0);
  }
  await page.evaluate(() => window.calendarContract.emit('client_requests'));
  await page.clock.runFor(2_000);
  expect(await page.evaluate(() => window.weeklyFiguresContract.reads), 'no read without the role').toBe(1);

  await page.evaluate(() => {
    window.weeklyFiguresContract.failure = 'load_failed';
    window.weeklyFiguresContract.setMembership?.({ orgId: 'org-b', role: 'admin' });
  });
  await expect(figures.getByRole('alert')).toBeVisible();
  await expect(figures.getByText('6', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.weeklyFiguresContract.organizations)).toEqual([
    { organizationId: 'org-a' },
    { organizationId: 'org-b' },
  ]);
});

test("the week stands on its own line above Admin's figures until the page is wide, with no dot at a line's end and the way to the report never cut off", async ({
  page,
}) => {
  await openStart(page, '2026-12-31T10:00:00Z', undefined, 'week', 'ready');
  await page.addStyleTag({ content: appFonts() });
  const figures = page.getByRole('main').getByRole('region', { name: 'Wochenzahlen' });
  const promise = figures.getByText('Die ganze Firma · nie für einzelne Personen', { exact: true });
  const week = figures.getByText('KW 53, 28.12.–31.12. bis jetzt', { exact: true });
  const dot = figures.getByText('·', { exact: true });
  for (const width of [320, 360, 375, 390, 400, 412, 430, 768, 1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const [first, second, link] = await Promise.all(
      [promise, week, figures.getByRole('link', { name: 'Wochenzahlen' })].map((part) => part.boundingBox()),
    );
    if (!first || !second || !link) throw new Error(`The line above the figures is missing at ${width} px.`);
    if (width < 1024) {
      await expect(dot, `no dot at ${width} px`).toBeHidden();
      expect(second.y - first.y, `one line further down at ${width} px`).toBeCloseTo(20, 0);
      const number = await figures.locator('.list-figures').boundingBox();
      expect(
        (number?.y ?? 0) - second.y - second.height,
        `room above the figures at ${width} px`,
      ).toBeGreaterThanOrEqual(8);
    } else {
      await expect(dot).toBeVisible();
      expect(second.y, `one line at ${width} px`).toBeCloseTo(first.y, 0);
    }
    // The narrowest phone has no room for both on one line.
    const below = width === 320 ? 20 : 0;
    expect(link.y + link.height / 2, `the link's line at ${width} px`).toBeCloseTo(
      second.y + second.height / 2 + below,
      0,
    );
    expect(link.x + link.width, `the whole link on the page at ${width} px`).toBeLessThanOrEqual(width);
    if (width < 768) expect(link.height, `a finger's target at ${width} px`).toBeGreaterThanOrEqual(44);
  }
});

test('a rejected parking refresh has one inline retry and leaves the calendar usable', async ({ page }) => {
  await openStart(page, '2026-09-08T10:00:00Z', 375);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const visit = page.getByRole('main').getByText('Rohrprüfung');
  await expect(visit).toBeVisible();
  await page.evaluate(() => {
    window.calendarContract.rejectParked = true;
    window.calendarContract.emit('jobs');
  });
  await resolveCalendarRead(page, 1, 'Rohrprüfung');
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toContainText('Der Parkplatz konnte nicht aktualisiert werden');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Kalenderansicht' })).not.toHaveAttribute('inert', '');
  await page.getByRole('button', { name: 'Parkplatz', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Parkplatz' });
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByText('Noch keine geparkten Aufträge')).toHaveCount(0);
  await expect(alert).toHaveCount(1);
  await page.evaluate(() => {
    window.calendarContract.rejectParked = false;
  });
  await retryCalendar(page, { alert, visit, calendarStale: false });
  await expect(panel.getByText('Noch keine geparkten Aufträge')).toBeVisible();
});

async function expectDayInCalendar(day: Locator) {
  await expect
    .poll(() =>
      day.evaluate((element) => {
        const calendar = element.closest('[data-calendar-scroll-container]')?.getBoundingClientRect();
        const top = element.getBoundingClientRect().top;
        return !!calendar && top >= calendar.top - 1 && top < calendar.bottom;
      }),
    )
    .toBe(true);
}

test('on a Sunday the focus on Monday lands beside the names, not behind them', async ({ page }) => {
  await openStart(page, '2026-09-13T10:00:00Z', 800);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const scroller = page.getByRole('region', { name: 'Kalenderansicht' });
  await expect(scroller).toHaveAttribute('data-calendar-state', 'ready');
  const names = await page.getByRole('columnheader', { name: 'Mitarbeiter' }).boundingBox();
  if (!names) throw new Error('Missing name column');
  const add = page.getByRole('button', { name: 'Eintrag am Mo 7.9. anlegen', exact: true });
  // The week opened on its last day, so Monday starts behind the names.
  expect((await add.boundingBox())?.x).toBeLessThan(names.x + names.width);
  await add.focus();
  expect((await add.boundingBox())?.x).toBeGreaterThanOrEqual(names.x + names.width);
});

test('from a Sunday the next week opens on its Monday, not where today had scrolled the grid', async ({
  page,
}) => {
  await openStart(page, '2026-09-13T10:00:00Z', 800);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const scroller = page.getByRole('region', { name: 'Kalenderansicht' });
  await expect(scroller).toHaveAttribute('data-calendar-state', 'ready');
  expect(await scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Nächste Woche', exact: true }).click();
  await resolveCalendarRead(page, 1, 'Andere Woche');
  await expect(page.getByRole('columnheader', { name: 'Mo 14.09.', exact: true })).toBeVisible();
  await expect(scroller).toHaveJSProperty('scrollLeft', 0);
});

test('hiding the weekend on a Sunday leaves a manual scroll of the week alone', async ({ page }) => {
  await openStart(page, '2026-09-13T10:00:00Z', 800);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const scroller = page.getByRole('region', { name: 'Kalenderansicht' });
  await expect(scroller).toHaveAttribute('data-calendar-state', 'ready');
  // Narrow enough that the five working days still scroll.
  await scroller.evaluate((element) => {
    element.style.width = '500px';
    element.scrollLeft = 80;
  });
  await expect(scroller).toHaveJSProperty('scrollLeft', 80);
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByRole('checkbox', { name: 'Wochenende ausblenden' }).check();
  await expect(page.getByRole('columnheader', { name: /^So 13\.09\./ })).toHaveCount(0);
  await expect(scroller).toHaveJSProperty('scrollLeft', 80);
});

test('embedded calendar reveals today repeatedly and waits for an uncovered week', async ({ page }) => {
  await openStart(page, '2026-09-08T10:00:00Z');
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const today = page.getByRole('button', { name: 'Heute', exact: true });
  const day = page.getByRole('region', { name: /Di 8\.9\./ });
  const scroller = page.getByRole('region', { name: 'Kalenderansicht' });
  await expect(page.getByRole('main').getByText('Rohrprüfung')).toBeVisible();
  await scroller.evaluate((el) => {
    el.style.maxHeight = '180px';
    el.scrollTop = el.scrollHeight;
  });
  await expect(today).toBeEnabled();
  await today.click();
  await expectDayInCalendar(day);
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.keyboard.press('t');
  await expectDayInCalendar(day);
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.keyboard.press('j');
  await resolveCalendarRead(page, 1, 'Andere Woche');
  await expect(page.getByRole('main').getByText('Rohrprüfung')).toHaveCount(0);
  await today.click();
  await resolveCalendarRead(page, 2, 'Rohrprüfung');
  await expectDayInCalendar(day);
  await expect(page.getByRole('main').locator('[data-calendar-live-region]')).toContainText('08.09.2026');
});

test('Heute reveals a hidden Saturday after Berlin midnight without saving a new weekend preference', async ({
  page,
}) => {
  await openStart(page, '2026-09-11T21:59:00Z');
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  await expect(page.getByRole('main').getByText('Rohrprüfung')).toBeVisible();
  const filter = page.getByRole('button', { name: /^Filter/ });
  await filter.click();
  const weekends = page.getByRole('checkbox', { name: 'Wochenende ausblenden' });
  await weekends.check();
  await page.keyboard.press('Escape');
  const saturday = page.getByRole('region', { name: /Sa 12\.9\./ });
  await expect(saturday).toHaveCount(0);
  await page.clock.fastForward(60_000);
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await expect(saturday).toBeFocused();
  await expectDayInCalendar(saturday);
  await expect(page.getByRole('region', { name: /So 13\.9\./ })).toHaveCount(0);
  await filter.click();
  await expect(weekends).toBeChecked();
  await weekends.uncheck();
  await weekends.check();
  await page.keyboard.press('Escape');
  await expect(saturday).toHaveCount(0);
  expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
});

test('the open Parkplatz retains stale cards without offering their actions until recovery', async ({
  page,
}) => {
  await openStart(page, '2026-09-08T10:00:00Z', 1280);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  await page.evaluate(() => {
    window.calendarContract.holdParked = true;
    window.calendarContract.emit('jobs');
  });
  await resolveCalendarRead(page, 1, 'Rohrprüfung');
  await expect.poll(() => page.evaluate(() => window.calendarContract.parkedReads)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveParked('Heizkörper tauschen'));
  await page.getByRole('button', { name: 'Parkplatz, 1 geparkter Auftrag' }).click();
  const panel = page.getByRole('complementary', { name: 'Parkplatz' });
  const card = panel.getByText('Heizkörper tauschen');
  await expect(card).toBeVisible();
  await page.evaluate(() => {
    window.calendarContract.rejectParked = true;
    window.calendarContract.emit('jobs');
  });
  await resolveCalendarRead(page, 2, 'Rohrprüfung');
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(card).toBeVisible();
  expect(await card.evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
});

test('repeated Heute keeps the desktop day timeline at its working-hour offset', async ({ page }) => {
  await openStart(page, '2026-09-08T10:00:00Z', 1280);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  await page.getByRole('tab', { name: 'Tag', exact: true }).click();
  await expect(page.getByRole('grid', { name: 'Tageskalender' })).toBeVisible();
  const scroller = page.getByRole('region', { name: 'Kalenderansicht' });
  const offset = () => scroller.evaluate((element) => element.scrollLeft);
  await expect.poll(offset).toBeGreaterThan(0);
  const opening = await offset();
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await page.keyboard.press('t');
  expect(await offset()).toBe(opening);
});

test('the placeholder the office sees first fits its column at 768 px, the calendar skeleton included', async ({
  page,
}) => {
  await openStart(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(
    page.getByTestId('office-start-placeholder').getByRole('status', { name: 'Kalender wird geladen' }),
  ).toBeVisible();
  await expectNoSidewaysOverflow(page, 'the office start placeholder at 768 px');
});

async function answerVisit(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean(window.answerDispatchRead))).toBe(true);
  await page.evaluate(() =>
    window.answerDispatchRead?.({
      success: true,
      overview: {
        occurrences: [
          {
            occurrenceId: 'visit',
            title: 'Wärmepumpe im Verwaltungsgebäude am Gewerbepark West einbauen',
            startDate: '2026-09-10',
            assignedEmployeeRecordIds: ['worker'],
          },
        ],
        openChallengeCount: 0,
        unscheduledJobs: [],
        travelNotes: [],
      },
    }),
  );
}

test('dispatch hides visits on first failure and keeps the last visits inert on a failed refresh', async ({
  page,
}) => {
  await openStart(page, '2026-09-08T10:00:00Z', 1280);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  await page.getByTestId('dispatch-panel-toggle').click();
  const panel = page.getByRole('complementary', { name: 'Einsätze' });
  const visit = panel.locator('[data-dispatch-occurrence]');
  const failRead = async () => {
    await expect.poll(() => page.evaluate(() => Boolean(window.answerDispatchRead))).toBe(true);
    await page.evaluate(() => window.answerDispatchRead?.({ success: false, error: 'load_failed' }));
  };
  await failRead();
  await expect(panel.getByRole('alert')).toContainText('Die Einsatzdaten konnten nicht geladen werden');
  await expect(panel.getByText(/^Geplante Besuche/)).toHaveCount(0);
  const retry = panel.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(retry).toBeDisabled();
  await answerVisit(page);
  await expect(visit).toBeVisible();
  await page.evaluate(() => window.calendarContract.emit('planning_dispatches'));
  await failRead();
  await expect(panel.locator('[data-stale] [inert]')).toContainText('Wärmepumpe');
  await expect(visit).toBeVisible();
  await expect(retry).toBeEnabled();
});

async function rowGeometry(row: Locator, text: Locator) {
  const box = await row.boundingBox();
  const label = await text.boundingBox();
  if (!box || !label) throw new Error('The row and its label must both be visible.');
  return { height: box.height, inset: label.x - box.x };
}

for (const width of [375, 1280]) {
  test(`dispatch visits and unknown readiness keep their icon slot and height at ${width}px`, async ({
    page,
  }) => {
    await openStart(page, '2026-09-08T10:00:00Z', width);
    await resolveCalendarRead(page, 0, 'Rohrprüfung');
    const toggle = page.getByTestId('dispatch-panel-toggle');
    await toggle.click();
    const panel = page.getByRole('complementary', { name: 'Einsätze' });
    const placeholder = firstLoadingRow(panel.getByRole('status').locator(':scope > div[aria-hidden]'));
    await expect(placeholder.row).toBeVisible();
    await panel.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    const pending = await rowGeometry(placeholder.row, placeholder.label);
    expect(pending.inset).toBe(22);
    if (width === 1280) {
      const calendar = await page.getByRole('region', { name: 'Kalenderansicht' }).boundingBox();
      const bounds = await panel.boundingBox();
      if (!calendar || !bounds) throw new Error('Missing calendar or panel');
      expect(calendar.x + calendar.width).toBeLessThanOrEqual(bounds.x);
    }
    await answerVisit(page);
    const visit = panel.locator('[data-dispatch-occurrence]');
    await expect(visit).toBeVisible();
    expect(await rowGeometry(visit, visit.getByText(/^Wärmepumpe/))).toEqual(pending);
    await visit.getByRole('button', { name: 'Einsatz senden' }).click();
    const dialog = page.getByRole('dialog', { name: 'Einsatz senden' });
    const waiting = firstLoadingRow(dialog.getByRole('listitem'));
    await expect(waiting.row).toBeVisible();
    await dialog.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    const readiness = await rowGeometry(waiting.row, waiting.label);
    expect(readiness.inset).toBe(22);
    await page.evaluate(() =>
      window.answerDispatchRead?.({
        success: true,
        readiness: {
          dimensions: [
            {
              key: 'tools',
              state: 'unknown',
              label: 'Werkzeuge',
              details: ['Werkzeugverfügbarkeit nicht bewertet.'],
            },
            { key: 'capacity', state: 'ok', label: 'Kapazität', details: ['Keine Konflikte.'] },
          ],
        },
      }),
    );
    const unknown = dialog.locator('[data-readiness-state="unknown"]');
    await expect(unknown).toContainText('nicht bewertet');
    expect(await rowGeometry(unknown, unknown.getByText(/^Werkzeuge/))).toEqual(readiness);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
  });
}

test('a failed first week still lets the phone open a day and retry the failed range', async ({ page }) => {
  await openStart(page, '2026-09-08T10:00:00Z', 375);
  await resolveCalendarRead(page, 0, '', false);
  const main = page.getByRole('main');
  const retry = main.getByRole('alert').getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await expect(main.getByRole('button', { name: 'Nächste Woche', exact: true })).toBeEnabled();
  const day = main.getByRole('button', { name: 'Mi 9.9.', exact: true });
  await expect(day).toBeEnabled();
  const dateBox = await day.boundingBox();
  const retryBox = await retry.boundingBox();
  if (!dateBox || !retryBox) throw new Error('Missing day strip or retry');
  expect(dateBox.y + dateBox.height).toBeLessThanOrEqual(retryBox.y);
  await day.click();
  await resolveCalendarRead(page, 1, 'Rohrprüfung');
  await expect(main.getByText('Mi 9.9. · KW 37')).toBeVisible();
  await expect(main.getByRole('tab', { name: 'Tag', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(retry).toHaveCount(0);
});

test('the phone strip selects an existing date, keeps today separate and does not read the week again', async ({
  page,
}) => {
  await openStart(page, '2026-09-08T10:00:00Z', 375);
  await resolveCalendarRead(page, 0, 'Rohrprüfung');
  const today = page.getByRole('button', { name: 'Heute, Di 8.9.', exact: true });
  const sunday = page.getByRole('button', { name: 'So 13.9.', exact: true });
  const main = page.getByRole('main');
  await expect(main.getByText('Mo 7.9.', { exact: true })).toHaveCount(2);
  await expect(main.getByText('heute Di 8.9.')).toBeVisible();
  await expect(today).toHaveAttribute('aria-current', 'date');
  await sunday.click();
  await expect(main.getByText('So 13.9.', { exact: true })).toHaveCount(2);
  await expect(sunday).toHaveAttribute('aria-pressed', 'true');
  await expect(today).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('region', { name: 'So 13.9.', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Heute', exact: true }).click();
  await expect(today).toHaveAttribute('aria-pressed', 'true');
  const date = page.getByRole('region', { name: 'Di 8.9.', exact: true });
  await expect(date).toBeFocused();
  const top = await date.boundingBox();
  const strip = await today.boundingBox();
  if (!top || !strip) throw new Error('Missing day strip or day section');
  expect(top.y).toBeGreaterThanOrEqual(strip.y + strip.height);
  await page.getByRole('button', { name: 'Do 10.9.', exact: true }).click();
  await page.getByRole('tab', { name: 'Tag', exact: true }).click();
  await expect(main.getByText('Do 10.9. · KW 37')).toBeVisible();
  expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
});
