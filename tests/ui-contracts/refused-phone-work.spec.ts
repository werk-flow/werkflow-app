import { expect, test, type Locator, type Page } from '@playwright/test';
import type { AttentionTask } from '@/lib/attention/types';
import { settleTransitions, switchScheme } from '../../lib/testing/scheme';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

type RefusedPhoneTask = Extract<AttentionTask, { sourceType: 'field_sync_refusal' }>;

// „Vom Handy nicht übernommen“ in Aufgaben (werk-flow/werkflow-planning#721):
// the office opens an entry, sees why the work is missing and where to add
// it, and takes the entry off the list.

const LATE_TIME: RefusedPhoneTask = {
  sourceType: 'field_sync_refusal',
  sourceId: '00000000-0000-4000-8000-000000000701',
  personName: 'Max Mustermann',
  workName: 'Stempelzeit',
  reason: 'Die Zeit kam mehr als 24 Stunden nach dem Stempeln an. Dafür ist eine Zeitkorrektur nötig.',
  capturedAt: '2026-09-29T05:02:00Z',
  jobNumber: 'A-2026-014',
  jobTitle: 'Heizung warten',
  links: [
    { label: 'Zur Zeitkorrektur', href: '/zeiterfassung?tab=approvals' },
    { label: 'Zum Tag im Kalender', href: '/kalender?date=2026-09-29' },
    { label: 'Zum Auftrag', href: '/auftraege/A-2026-014' },
  ],
};

const MATERIAL: RefusedPhoneTask = {
  sourceType: 'field_sync_refusal',
  sourceId: '00000000-0000-4000-8000-000000000702',
  personName: 'Erika Musterfrau',
  workName: 'Materialbuchung',
  reason: 'Es war weniger Material entnommen oder verfügbar, als gebucht werden sollte.',
  capturedAt: '2026-09-30T12:40:00Z',
  jobNumber: null,
  jobTitle: null,
  links: [],
};

const CLOSED_MONTH: RefusedPhoneTask = {
  sourceType: 'field_sync_refusal',
  sourceId: '00000000-0000-4000-8000-000000000703',
  personName: 'Max Mustermann',
  workName: 'Zeitkorrektur',
  reason: 'Der Monat ist bereits abgeschlossen. Ein Admin muss ihn zuerst wieder öffnen.',
  capturedAt: '2026-09-30T15:10:00Z',
  jobNumber: null,
  jobTitle: null,
  links: [
    { label: 'Zu den Zeitkorrekturen', href: '/zeiterfassung?tab=history' },
    { label: 'Zu den Perioden', href: '/zeiterfassung/perioden' },
  ],
};

const CHANGED_TIME: RefusedPhoneTask = {
  sourceType: 'field_sync_refusal',
  sourceId: '00000000-0000-4000-8000-000000000704',
  personName: 'Erika Musterfrau',
  workName: 'Stempelzeit',
  reason:
    'Die Zeiterfassung war inzwischen auf einem anderen Stand, zum Beispiel durch eine Änderung im Büro oder auf einem anderen Gerät.',
  capturedAt: '2026-10-01T05:58:00Z',
  jobNumber: 'A-2026-021',
  jobTitle: 'Bad sanieren',
  links: [{ label: 'Zum Tag im Kalender', href: '/kalender?date=2026-10-01' }],
};

const LATER_TIME: RefusedPhoneTask = {
  ...CHANGED_TIME,
  sourceId: '00000000-0000-4000-8000-000000000705',
  personName: 'Jonas Beispiel',
  capturedAt: '2026-10-01T06:10:00Z',
};

/** More entries than the section shows at first, oldest first. */
const BACKLOG = [LATE_TIME, MATERIAL, CLOSED_MONTH, CHANGED_TIME, LATER_TIME];

const NOT_SETTLED =
  'Der Eintrag konnte nicht als erledigt markiert werden. Versuche es in einem Moment erneut.';

const CAPTURE_STYLE = { stylesheet: true, extraCss: `${appFonts()} main { padding: 16px; }` };

async function openAufgaben(
  page: Page,
  tasks: AttentionTask[] | null,
  rejectRead = false,
  options: Parameters<typeof openContractFixture>[2] = {},
): Promise<void> {
  await page.addInitScript(
    (answer) => {
      if (answer.tasks)
        window.uiContractAttentionRead = { rejectRead: answer.rejectRead, tasks: answer.tasks };
      // The person has no own personnel actions, so their section stays away.
      window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [] } };
    },
    { rejectRead, tasks },
  );
  await openContractFixture(page, 'aufgaben', options);
}

const section = (page: Page): Locator => page.getByTestId('attention-refused-phone-tasks');
const entry = (page: Page, task: RefusedPhoneTask): Locator =>
  section(page).getByRole('button', { name: new RegExp(`^${task.workName} von ${task.personName} öffnen`) });
const openedEntry = (page: Page, task: RefusedPhoneTask): Locator =>
  page.getByRole('dialog', { name: `${task.workName} von ${task.personName}`, exact: true });

/** Opens the entry and takes it off the list; the write stays held. */
async function settle(page: Page, task: RefusedPhoneTask): Promise<void> {
  await entry(page, task).click();
  await openedEntry(page, task).getByRole('button', { name: 'Als erledigt markieren', exact: true }).click();
}

test('an entry names person, work, reason and origin, and opens with its ways on', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAufgaben(page, [LATE_TIME, MATERIAL]);
  await expect(entry(page, LATE_TIME).getByText('Vom Handy nicht übernommen')).toBeVisible();
  await expect(section(page).getByRole('button')).toHaveCount(2);
  const detail = page.getByRole('main').locator('[data-pattern-region="detail"]');
  await expect(detail).toContainText(LATE_TIME.reason);
  await expect(detail.getByRole('link', { name: 'Zur Zeitkorrektur' })).toHaveClass(/bg-primary/);
  await entry(page, MATERIAL).hover();
  await expect(detail).toContainText(MATERIAL.reason);
  await expect(entry(page, LATE_TIME)).toContainText('Max Mustermann · Stempelzeit');
  await expect(entry(page, LATE_TIME)).toContainText(LATE_TIME.reason);
  await expect(entry(page, LATE_TIME)).toContainText('29.09.2026');
  await expect(entry(page, LATE_TIME)).toContainText('A-2026-014 · Heizung warten');

  await entry(page, LATE_TIME).click();
  const dialog = openedEntry(page, LATE_TIME);
  await expect(dialog).toContainText(`${LATE_TIME.reason}WerkFlow kennt den Inhalt der Eingabe nicht.`);
  const links = dialog.getByRole('link');
  await expect(links).toHaveText(LATE_TIME.links.map((link) => link.label));
  expect(await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(
    LATE_TIME.links.map((link) => link.href),
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(entry(page, LATE_TIME)).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('a settled entry leaves before the server answers, without a message, and focus goes on to the next one', async ({
  page,
}) => {
  await openAufgaben(page, [LATE_TIME, MATERIAL]);
  await settle(page, LATE_TIME);
  await expectHeldWrite(page, 'settle-refused-phone-work');
  await expect(entry(page, LATE_TIME)).toHaveCount(0);
  await expect(entry(page, MATERIAL)).toBeFocused();

  await answerHeldWrite(page, null);
  await expect.poll(() => page.evaluate(() => window.uiContractAttentionRead?.tasks.length)).toBe(1);
  await expect(entry(page, LATE_TIME)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([
    { kind: 'settle-refused-phone-work', input: LATE_TIME.sourceId },
  ]);
});

test('an entry whose settlement failed comes back to its place with the reason, until the next try', async ({
  page,
}) => {
  await openAufgaben(page, [LATE_TIME, MATERIAL]);
  await settle(page, LATE_TIME);
  await expectHeldWrite(page, 'settle-refused-phone-work');
  await expect(entry(page, LATE_TIME)).toHaveCount(0);
  await answerHeldWrite(page, 'settle_failed');

  await expect(section(page).getByRole('alert')).toHaveText([NOT_SETTLED]);
  await expect(
    section(page)
      .getByRole('button')
      .getByText(/ · (Stempelzeit|Materialbuchung)$/),
  ).toHaveText(['Max Mustermann · Stempelzeit', 'Erika Musterfrau · Materialbuchung']);

  await settle(page, LATE_TIME);
  await expectHeldWrite(page, 'settle-refused-phone-work', 'settle-refused-phone-work');
  await expect(section(page).getByRole('alert')).toHaveCount(0);
  await expect(entry(page, LATE_TIME)).toHaveCount(0);
});

test('a long list shows its three oldest entries; the next one moves up with the focus', async ({ page }) => {
  await openAufgaben(page, BACKLOG);
  await expect(section(page)).toHaveAccessibleName('Vom Handy nicht übernommen (5)');
  await expect(section(page).getByText('Die 3 ältesten von 5')).toBeVisible();
  await expect(entry(page, CLOSED_MONTH)).toBeVisible();
  await expect(entry(page, CHANGED_TIME)).toHaveCount(0);

  await settle(page, CLOSED_MONTH);
  await expect(entry(page, CLOSED_MONTH)).toHaveCount(0);
  await expect(entry(page, CHANGED_TIME)).toBeFocused();
  await expect(section(page).getByText('Die 3 ältesten von 4')).toBeVisible();
});

test('the last entry of the opened list hands its focus to the one before it', async ({ page }) => {
  await openAufgaben(page, BACKLOG);
  await section(page).getByRole('button', { name: 'Alle anzeigen' }).click();
  await settle(page, LATER_TIME);
  await expect(entry(page, LATER_TIME)).toHaveCount(0);
  await expect(entry(page, CHANGED_TIME)).toBeFocused();
});

test('an entry settled from the opened list comes back in sight, also after the list was closed', async ({
  page,
}) => {
  await openAufgaben(page, BACKLOG);
  await section(page).getByRole('button', { name: 'Alle anzeigen' }).click();
  await settle(page, LATER_TIME);
  await expectHeldWrite(page, 'settle-refused-phone-work');
  await section(page).getByRole('button', { name: 'Weniger anzeigen' }).click();
  await expect(entry(page, CHANGED_TIME)).toHaveCount(0);

  await answerHeldWrite(page, 'settle_failed');
  await expect(entry(page, LATER_TIME)).toBeVisible();
  await expect(section(page).getByRole('alert')).toHaveText([NOT_SETTLED]);
  await expect(entry(page, CHANGED_TIME)).toHaveCount(0);
});

test('a returned entry of the closed list hands its focus to a row in sight when its next try gets through', async ({
  page,
}) => {
  const rest = [6, 7, 8, 9, 10].map(
    (n): RefusedPhoneTask => ({
      ...CHANGED_TIME,
      sourceId: `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`,
      personName: `Monteur ${n}`,
    }),
  );
  const tasks = [...BACKLOG, ...rest];
  const eighth = rest[2];
  if (!eighth) throw new Error('The list has no eighth entry.');
  await openAufgaben(page, tasks);
  await section(page).getByRole('button', { name: 'Alle anzeigen' }).click();
  await settle(page, eighth);
  await expectHeldWrite(page, 'settle-refused-phone-work');
  await section(page).getByRole('button', { name: 'Weniger anzeigen' }).click();
  await answerHeldWrite(page, 'settle_failed');
  await expect(entry(page, eighth)).toBeVisible();

  await settle(page, eighth);
  await expect(entry(page, eighth)).toHaveCount(0);
  await expect(entry(page, CLOSED_MONTH)).toBeFocused();
});

test('an open entry stays open when an older one returns above it', async ({ page }) => {
  await openAufgaben(page, BACKLOG);
  await section(page).getByRole('button', { name: 'Alle anzeigen' }).click();
  await settle(page, LATE_TIME);
  await expectHeldWrite(page, 'settle-refused-phone-work');
  await entry(page, CHANGED_TIME).click();
  await expect(openedEntry(page, CHANGED_TIME)).toBeVisible();
  await answerHeldWrite(page, 'settle_failed');
  await expect(section(page).getByText(NOT_SETTLED)).toBeVisible();
  await expect(openedEntry(page, CHANGED_TIME)).toBeVisible();
});

test('a job number stays on one line on the phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openAufgaben(page, [LATE_TIME], false, CAPTURE_STYLE);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const linesOf = (surface: Locator) =>
    surface.getByText('A-2026-014', { exact: true }).evaluate((node) => node.getClientRects().length);
  expect(await linesOf(entry(page, LATE_TIME))).toBe(1);
  await entry(page, LATE_TIME).click();
  await expect(openedEntry(page, LATE_TIME)).toBeVisible();
  expect(await linesOf(openedEntry(page, LATE_TIME))).toBe(1);
});

test('the last settled entry leaves the finished list', async ({ page }) => {
  await openAufgaben(page, [MATERIAL]);
  await settle(page, MATERIAL);
  await expect(section(page)).toHaveCount(0);
  await expect(page.getByTestId('aufgaben-content').getByText('Alles erledigt.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Offene Aufgaben' })).toBeFocused();
});

test('a failed read says so instead of an empty list, and its retry shows the entries', async ({ page }) => {
  await openAufgaben(page, [LATE_TIME], true);
  await expect(page.getByRole('alert')).toContainText('Die Aufgaben konnten nicht geladen werden');
  await expect(section(page)).toHaveCount(0);
  await page.evaluate(() => {
    if (window.uiContractAttentionRead) window.uiContractAttentionRead.rejectRead = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(entry(page, LATE_TIME)).toBeVisible();
});

/** Saves one state once its colours have settled; no state scrolls sideways. */
async function captureState(page: Page, target: Page | Locator, file: string): Promise<void> {
  await settleTransitions(page);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
  await target.screenshot({ path: test.info().outputPath(file) });
}

// Captures of the section's states on the phone and the desktop, light and dark.
for (const width of [375, 1280]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`captures of refused phone work at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await switchScheme(page, colorScheme);
      const content = page.getByRole('main');
      const capture = (name: string, target: Page | Locator = content) =>
        captureState(page, target, `${name}-${width}-${colorScheme}.png`);
      await openAufgaben(page, BACKLOG, false, CAPTURE_STYLE);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expect(section(page).getByText('Die 3 ältesten von 5')).toBeVisible();
      await capture('liste');
      await entry(page, LATE_TIME).click();
      await expect(openedEntry(page, LATE_TIME)).toBeVisible();
      await capture('eintrag', page);
      await openedEntry(page, LATE_TIME)
        .getByRole('button', { name: 'Als erledigt markieren', exact: true })
        .click();
      await expectHeldWrite(page, 'settle-refused-phone-work');
      await answerHeldWrite(page, 'settle_failed');
      await expect(section(page).getByRole('alert')).toHaveText([NOT_SETTLED]);
      await capture('zurueck');
    });

    test(`captures of Aufgaben without entries at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await switchScheme(page, colorScheme);
      const content = page.getByRole('main');
      const capture = (name: string) => captureState(page, content, `${name}-${width}-${colorScheme}.png`);
      // Without its own answer, the first read waits until the spec releases it, and is empty.
      await openAufgaben(page, null, false, CAPTURE_STYLE);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expect
        .poll(() => page.evaluate(() => window.uiContractAufgaben.releaseOverview !== null))
        .toBe(true);
      await capture('laden');
      await page.evaluate(() => window.uiContractAufgaben.releaseOverview?.());
      await expect(content.getByText('Alles erledigt.')).toBeVisible();
      await capture('leer');
    });

    test(`captures of a failed read of Aufgaben at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await switchScheme(page, colorScheme);
      const content = page.getByRole('main');
      await openAufgaben(page, [], true, CAPTURE_STYLE);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expect(content.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
      await captureState(page, content, `fehler-${width}-${colorScheme}.png`);
    });
  }
}
