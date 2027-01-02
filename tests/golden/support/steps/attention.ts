import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed, expectGone } from './shared';
import { TASK_OVERVIEW_READ_TIMEOUT_MS } from '../timeouts';

// ============================================
// P1-07 — Shared attention pattern (/aufgaben)
// ============================================

const ATTENTION_COPY = {
  markAllRead: 'Alle als gelesen markieren',
  qualificationNoticeLink: 'Qualifikation ansehen',
  qualificationExpiresSoon: 'läuft bald ab',
} as const;

/** The attention copy that the approval journey asserts inside one task or notification row. */
export const ATTENTION_ROW_COPY = {
  assignedToMe: 'Mir zugewiesen',
  rejected: 'wurde abgelehnt.',
  cancelled: 'wurde storniert.',
} as const;

export async function openAufgaben(page: Page): Promise<void> {
  await page.goto('/aufgaben');
  await expect(
    page.locator('[data-testid="aufgaben-content"][data-loaded="true"]').filter({ visible: true }),
  ).toBeVisible({
    timeout: TASK_OVERVIEW_READ_TIMEOUT_MS,
  });
}

export async function showOwnRequests(page: Page): Promise<void> {
  const main = page.getByRole('main');
  const own = main.getByRole('tab', { name: /Meine Anträge/ });
  await ((await own.isVisible()) ? own : main.getByRole('tab', { name: /Zu erledigen/ })).click();
}

export async function showNotifications(page: Page): Promise<void> {
  const main = page.getByRole('main');
  await main.getByRole('tab', { name: /Benachrichtigungen|Mitteilungen/ }).click();
}

/** The start pages of /dashboard that show Aufgaben, by their heading (E8). */
const START_PAGE_HEADINGS = {
  office: 'Was jetzt ansteht',
  owner: 'Braucht deine Entscheidung',
} as const;

/** A start page on /dashboard: Büro's and Admin's „Was jetzt ansteht“, or Admin's „Braucht deine Entscheidung“. */
export function startPageRegion(page: Page, start: keyof typeof START_PAGE_HEADINGS): Locator {
  return page.getByRole('region', { name: START_PAGE_HEADINGS[start], exact: true });
}

/**
 * Waits until the shown start page holds a read of Aufgaben: the office start
 * marks its tasks usable only after a successful read, never while it loads or
 * failed. Admin's owner start renders from the same read.
 */
export async function expectStartPageRead(page: Page): Promise<void> {
  await expect(
    startPageRegion(page, 'office').locator(
      '[data-usable-content-name="office-start"][data-usable-content="ready"]',
    ),
  ).toBeAttached({ timeout: TASK_OVERVIEW_READ_TIMEOUT_MS });
}

// Task links carry stable German aria-labels that name their source. Counting
// via the accessible name doubles as the per-viewer deduplication assertion.
function attentionTaskLink(scope: Page | Locator, ariaLabel: string): Locator {
  return confirmed(scope.getByRole('link', { name: ariaLabel, exact: true }));
}

/** The task link of an open customer request (P1-02). */
export function requestTaskLink(scope: Page | Locator, requestNumber: string): Locator {
  return attentionTaskLink(scope, `Anfrage ${requestNumber} öffnen`);
}

/** The task link of an open request whose promised callback has passed (E8). */
export function callbackTaskLink(scope: Page | Locator, requestNumber: string): Locator {
  return attentionTaskLink(scope, `Rückruf zur Anfrage ${requestNumber} öffnen`);
}

/** The task link of a person's pending time approval. */
export function timeApprovalTaskLink(scope: Page | Locator, personName: string, when: string): Locator {
  return attentionTaskLink(scope, `Zeitfreigabe von ${personName} öffnen, ${when}`);
}

/** The task link of a person's pending vacation request (P1-06). */
export function vacationRequestTaskLink(scope: Page | Locator, personName: string): Locator {
  return attentionTaskLink(scope, `Urlaubsantrag von ${personName} öffnen`);
}

/** The task link of an owned customer follow-up (P1-10). */
export function followUpTaskLink(page: Page, title: string, customerName: string): Locator {
  return attentionTaskLink(page, `Nachfassaktion ${title} für ${customerName} öffnen`);
}

const WORK_ARTIFACT_TASKS = { review: 'Prüfung', correction: 'Korrektur' } as const;

/** The task link of an Arbeitsnachweis that waits for review or for correction (P1-15); matched by name. */
export function workArtifactTaskLink(
  page: Page,
  task: keyof typeof WORK_ARTIFACT_TASKS,
  title: string,
): Locator {
  return confirmed(page.getByRole('link', { name: `${WORK_ARTIFACT_TASKS[task]} für ${title} öffnen` }));
}

/** The task groups of /aufgaben, by their test id (components/aufgaben/aufgaben-task-section.tsx). */
const ATTENTION_TASK_GROUPS = {
  joinRequests: 'attention-join-request-tasks',
  requests: 'attention-request-tasks',
  dispatch: 'attention-dispatch-tasks',
  dispatchChallenges: 'attention-dispatch-challenge-tasks',
  parkingReviews: 'attention-parking-review-tasks',
  workHandovers: 'attention-work-handover-tasks',
  time: 'attention-time-tasks',
  vacation: 'attention-vacation-tasks',
  refusedPhoneWork: 'attention-refused-phone-tasks',
} as const;

type AttentionTaskGroup = keyof typeof ATTENTION_TASK_GROUPS;

/** One task group of /aufgaben in the page content. */
export function attentionTaskGroup(page: Page, group: AttentionTaskGroup): Locator {
  return page.getByRole('main').getByTestId(ATTENTION_TASK_GROUPS[group]);
}

/** Proves the task group exists nowhere in the DOM, hidden streaming containers included. */
export async function expectNoAttentionTaskGroup(page: Page, group: AttentionTaskGroup): Promise<void> {
  await expect(page.getByTestId(ATTENTION_TASK_GROUPS[group])).toHaveCount(0);
}

/** Proves no copy of the task group in the DOM holds this text. */
export async function expectAttentionTaskGroupWithout(
  page: Page,
  group: AttentionTaskGroup,
  text: string,
): Promise<void> {
  await expect(page.getByTestId(ATTENTION_TASK_GROUPS[group]).getByText(text)).toHaveCount(0);
}

/** The /aufgaben group of dispatch confirmations (P1-12). */
export function dispatchTaskGroup(page: Page): Locator {
  return attentionTaskGroup(page, 'dispatch');
}

/** The task link that confirms the dispatch of this job (P1-12). */
export function dispatchTaskLink(scope: Page | Locator, title: string): Locator {
  return attentionTaskLink(scope, `Einsatz für ${title} bestätigen`);
}

/** The task link of an open dispatch challenge (P1-12). */
export function challengeTaskLink(scope: Page | Locator, personName: string, title: string): Locator {
  return attentionTaskLink(scope, `Rückfrage von ${personName} zu ${title} öffnen`);
}

/** The task link of a due Parkplatz review (P1-12). */
export function parkingReviewTaskLink(scope: Page | Locator, title: string): Locator {
  return attentionTaskLink(scope, `Wiedervorlage für ${title} öffnen`);
}

/** One person's phone work of this kind that the server refused, on /aufgaben. */
export function refusedPhoneWorkEntry(page: Page, workName: string, personName: string): Locator {
  return confirmed(
    attentionTaskGroup(page, 'refusedPhoneWork').getByRole('button', {
      name: new RegExp(`^${workName} von ${personName} öffnen`),
    }),
  );
}

/** The opened entry of refused phone work, with its reason and its ways on. */
export function refusedPhoneWorkDialog(page: Page, workName: string, personName: string): Locator {
  return page.getByRole('dialog', { name: `${workName} von ${personName}`, exact: true });
}

/** The office's step that takes the opened entry off the list. */
export function settleRefusedPhoneWorkButton(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: 'Als erledigt markieren', exact: true });
}

/** The derived age on a task row, worded as the row words it. */
export function taskOpenSince(row: Locator, days: number): Locator {
  return row.getByText(days === 1 ? 'offen seit 1 Tag' : `offen seit ${days} Tagen`);
}

/** The responsible person as a task row names it: „Zuständig: Bea Büro“. */
export function taskResponsibleText(personName: string): string {
  return `Zuständig: ${personName}`;
}

/** The responsible person on a task row. */
export function taskResponsible(row: Locator, personName: string): Locator {
  return row.getByText(taskResponsibleText(personName));
}

export function attentionNotificationRow(page: Page, sourceId: string): Locator {
  return confirmed(page.locator(`[data-notification-source="${sourceId}"]`));
}

/** Every notification row still marked unread. */
export function unreadNotificationRows(page: Page): Locator {
  // The unread marker is persisted as a data attribute without a semantic role.
  return confirmed(page.locator('[data-unread="true"]'));
}

/** The phase text of a qualification expiry notice that has not expired yet. */
export function qualificationExpiresSoon(row: Locator): Locator {
  return row.getByText(ATTENTION_COPY.qualificationExpiresSoon);
}

/** The deep link from a qualification notice into the person's qualifications. */
export function qualificationNoticeLink(row: Locator): Locator {
  return row.getByRole('link', { name: ATTENTION_COPY.qualificationNoticeLink });
}

/** The decision reason on an own request or a decision notification. */
export function decisionReason(row: Locator, reason: string): Locator {
  return row.getByText(`Grund: ${reason}`);
}

/** The button of one notification row that marks it read. */
export function markNotificationReadButton(row: Locator): Locator {
  return row.getByRole('button', {
    name: /^Benachrichtigung vom .* als gelesen markieren$/,
  });
}

export async function markAttentionNotificationReadViaButton(page: Page, sourceId: string): Promise<void> {
  const row = attentionNotificationRow(page, sourceId);
  const button = markNotificationReadButton(row);
  await button.click();
  await expect(row).toHaveAttribute('data-unread', 'false');
  // The optimistic unread flag changes in the first frame. The action button
  // stays mounted while its Server Action is pending, so disappearance is the
  // durable completion boundary rather than the optimistic echo.
  await expect(button).toHaveCount(0);
}

export async function markAllAttentionNotificationsReadViaButton(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: ATTENTION_COPY.markAllRead });
  await button.click();
  await expectGone(unreadNotificationRows(page));
  // Keep the bulk control observable until the persisted write and reconcile
  // read settle; otherwise this helper can return on the optimistic echo.
  await expect(button).toHaveCount(0);
}

export type SidebarBadgeTarget = '/aufgaben' | '/zeiterfassung';

/**
 * A sidebar entry's count badge (desktop sidebar only; the mobile drawer is
 * unmounted while closed, so this locator never double-matches). The visible
 * badge has no accessible name because its text is aria-hidden.
 */
export function sidebarBadge(page: Page, href: SidebarBadgeTarget): Locator {
  return page.locator(`aside a[href="${href}"] [data-testid="sidebar-badge"]`);
}

/** A sidebar badge shows this count; at zero the badge is gone. */
export async function expectBadgeCount(badge: Locator, count: number): Promise<void> {
  if (count > 0) await expect(badge).toHaveText(String(count));
  else await expect(badge).toHaveCount(0);
}

export function aufgabenSidebarBadge(page: Page): Locator {
  return sidebarBadge(page, '/aufgaben');
}
