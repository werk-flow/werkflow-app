import { expect, test, type Locator, type Page } from '@playwright/test';
import type { AttentionTask } from '@/lib/attention/types';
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
  jobLabel: 'A-2026-014 · Heizung warten',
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
  jobLabel: null,
  links: [],
};

const NOT_SETTLED =
  'Der Eintrag konnte nicht als erledigt markiert werden. Versuche es in einem Moment erneut.';

async function openAufgaben(page: Page, tasks: AttentionTask[], rejectRead = false): Promise<void> {
  await page.addInitScript(
    (answer) => {
      window.uiContractAttentionRead = answer;
      // The person has no own personnel actions, so their section stays away.
      window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [] } };
    },
    { rejectRead, tasks },
  );
  await openContractFixture(page, 'aufgaben');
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
  await openAufgaben(page, [LATE_TIME, MATERIAL]);
  await expect(section(page).getByRole('heading', { name: 'Vom Handy nicht übernommen' })).toBeVisible();
  await expect(section(page).getByRole('button')).toHaveCount(2);
  await expect(entry(page, LATE_TIME)).toContainText('Max Mustermann · Stempelzeit');
  await expect(entry(page, LATE_TIME)).toContainText(LATE_TIME.reason);
  await expect(entry(page, LATE_TIME)).toContainText('29.09.2026');
  await expect(entry(page, LATE_TIME)).toContainText('A-2026-014 · Heizung warten');

  await entry(page, LATE_TIME).click();
  const dialog = openedEntry(page, LATE_TIME);
  await expect(dialog).toContainText(LATE_TIME.reason);
  await expect(dialog).toContainText('Frag bei der Person nach');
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
  await expect(section(page).getByRole('button')).toHaveText([/^Max Mustermann/, /^Erika Musterfrau/]);

  await settle(page, LATE_TIME);
  await expectHeldWrite(page, 'settle-refused-phone-work', 'settle-refused-phone-work');
  await expect(section(page).getByRole('alert')).toHaveCount(0);
  await expect(entry(page, LATE_TIME)).toHaveCount(0);
});

test('the last settled entry leaves the finished list', async ({ page }) => {
  await openAufgaben(page, [MATERIAL]);
  await settle(page, MATERIAL);
  await expect(section(page)).toHaveCount(0);
  await expect(page.getByTestId('aufgaben-content').getByText('Alles erledigt.')).toBeVisible();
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
