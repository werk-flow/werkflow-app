import { expect, type Locator, type Page } from '@playwright/test';
import {
  TIME_ACTIVITY_LABELS,
  type TimeSegmentKind,
  type TimeStandbyContext,
  type TimeTravelRole,
  type TimeTravelRoute,
} from '../../../../lib/time-tracking/types';
import { escapeRegExp, SHARED_COPY } from './shared';
import { dialogWithHeading } from './time-area';
import {
  clockInLauncher,
  clockStatus,
  runningClockLauncher,
  selectJobInPicker,
  clockSheet,
  openRunningClockSheet,
} from './time-clock';

/** What a clock switches to: activities with their qualifiers, breaks and other jobs. */

const ACTIVITY_COPY = {
  moreActivities: 'Weitere Aktivitäten …',
  switchActivity: 'Aktivität wechseln',
  chooseActivity: 'Aktivität wählen',
  startActivity: 'Starten',
  otherJob: 'Anderer Auftrag …',
  continueWork: 'Arbeit fortsetzen',
  continueAction: 'Fortsetzen',
  /** The sheet's one-tap resume after a break („Weiter mit …“). */
  resume: /^Weiter/,
  switchJobAction: /^Auftrag (wechseln|zuordnen) …$/,
  switchJob: 'Auftrag wechseln',
  switchAction: 'Wechseln',
  jobChoice: /Ohne Auftrag|Auftrag ausgewählt/,
  jobPickerHeading: /Einstempeln|Auftrag wechseln/,
  jobPickerConfirm: /Einstempeln|Wechseln/,
  travelRoute: 'Strecke',
  travelRole: 'Rolle',
  standbyContext: 'Bereitschaft',
} as const;

const TRAVEL_ROUTE_LABELS = {
  company_to_site: 'Betrieb → Einsatzort',
  home_to_site: 'Zuhause → Einsatzort',
  site_to_site: 'Einsatzort → Einsatzort',
  site_to_company: 'Einsatzort → Betrieb',
  other: 'Andere Strecke',
  unspecified: 'Nicht angegeben',
} as const satisfies Record<TimeTravelRoute, string>;

const TRAVEL_ROLE_LABELS = {
  driver: 'Selbst gefahren',
  passenger: 'Mitgefahren',
  unspecified: 'Nicht angegeben',
} as const satisfies Record<TimeTravelRole, string>;

const STANDBY_CONTEXT_LABELS = {
  on_site: 'Vor Ort',
  remote: 'Extern',
  unspecified: 'Nicht angegeben',
} as const satisfies Record<TimeStandbyContext, string>;

/** Opens the full activity dialog from the running sheet ("Weitere Aktivitäten …"). */
async function openActivityDialogFromSheet(page: Page): Promise<Locator> {
  const sheet = await openRunningClockSheet(page);
  await sheet.getByRole('button', { name: ACTIVITY_COPY.moreActivities }).click();
  const dialog = dialogWithHeading(page, ACTIVITY_COPY.switchActivity);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** One activity kind of the full activity dialog. */
export function activityKindButton(dialog: Locator, kind: TimeSegmentKind): Locator {
  return dialog.getByRole('button', { name: TIME_ACTIVITY_LABELS[kind], exact: true });
}

/** Switches the running clock to another activity through the full activity dialog. */
export async function switchClockActivity(page: Page, kind: TimeSegmentKind): Promise<void> {
  const dialog = await openActivityDialogFromSheet(page);
  await activityKindButton(dialog, kind).click();
  await dialog.getByRole('button', { name: ACTIVITY_COPY.switchActivity, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/**
 * Opens the full activity dialog from a stopped or a running clock and returns
 * it with its confirm button („Starten“ or „Aktivität wechseln“).
 */
export async function openFullActivityDialog(page: Page): Promise<{ dialog: Locator; confirm: Locator }> {
  const openButton = runningClockLauncher(page);
  const startButton = clockInLauncher(page);
  const clockControl = openButton.or(startButton);
  await expect(clockControl).toHaveCount(1);
  await expect(clockControl).toBeVisible();
  // The button is disabled and labelled "starten" until the background clock
  // read lands; the real label is only known once it is enabled.
  await expect(clockControl).toBeEnabled();
  const isOpen = await openButton.isVisible();
  await (isOpen ? openButton : startButton).click();
  // The button opens the sheet of next actions; the full activity dialog with
  // every kind and qualifier sits behind "Weitere Aktivitäten …".
  await clockSheet(page, isOpen).getByRole('button', { name: ACTIVITY_COPY.moreActivities }).click();
  const dialog = dialogWithHeading(
    page,
    isOpen ? ACTIVITY_COPY.switchActivity : ACTIVITY_COPY.chooseActivity,
  );
  return {
    dialog,
    confirm: dialog.getByRole('button', {
      name: isOpen ? ACTIVITY_COPY.switchActivity : ACTIVITY_COPY.startActivity,
      exact: true,
    }),
  };
}

/** Allocates the activity of the full dialog to a job through the job picker. */
export async function chooseActivityJob(page: Page, dialog: Locator, jobTitle: string): Promise<void> {
  await dialog.getByRole('button', { name: ACTIVITY_COPY.jobChoice }).click();
  const picker = dialogWithHeading(page, ACTIVITY_COPY.jobPickerHeading);
  await picker.getByPlaceholder(SHARED_COPY.picker.searchJob).fill(jobTitle);
  await picker.getByRole('radio', { name: new RegExp(escapeRegExp(jobTitle)) }).click();
  await picker.getByRole('button', { name: ACTIVITY_COPY.jobPickerConfirm, exact: true }).click();
}

/** Sets the route and the role of a travel activity. */
export async function chooseTravelQualifiers(
  page: Page,
  dialog: Locator,
  qualifiers: { route: TimeTravelRoute; role: TimeTravelRole },
): Promise<void> {
  await dialog.getByLabel(ACTIVITY_COPY.travelRoute).click();
  await page.getByRole('option', { name: TRAVEL_ROUTE_LABELS[qualifiers.route] }).click();
  await dialog.getByLabel(ACTIVITY_COPY.travelRole).click();
  await page.getByRole('option', { name: TRAVEL_ROLE_LABELS[qualifiers.role] }).click();
}

/** Sets the context of a standby activity. */
export async function chooseStandbyContext(
  page: Page,
  dialog: Locator,
  context: TimeStandbyContext,
): Promise<void> {
  await dialog.getByLabel(ACTIVITY_COPY.standbyContext).click();
  await page.getByRole('option', { name: STANDBY_CONTEXT_LABELS[context] }).click();
}

export async function startClockBreak(page: Page): Promise<void> {
  const sheet = await openRunningClockSheet(page);
  await sheet.getByRole('button', { name: TIME_ACTIVITY_LABELS.break, exact: true }).click();
  await expect(sheet).toHaveCount(0);
  // The clock dock's status line names the running break.
  await expect(clockStatus(page)).toHaveText(new RegExp(`^${TIME_ACTIVITY_LABELS.break}`));
}

export async function endClockBreak(page: Page, jobTitle?: string): Promise<void> {
  const sheet = await openRunningClockSheet(page);
  if (jobTitle) {
    await sheet.getByRole('button', { name: ACTIVITY_COPY.otherJob }).click();
    const picker = dialogWithHeading(page, ACTIVITY_COPY.continueWork);
    await selectJobInPicker(picker, jobTitle);
    await picker.getByRole('button', { name: ACTIVITY_COPY.continueAction, exact: true }).click();
  } else {
    await sheet.getByRole('button', { name: ACTIVITY_COPY.resume }).first().click();
  }
  await expect(sheet).toHaveCount(0);
}

export async function switchClockJob(page: Page, jobTitle: string): Promise<void> {
  const sheet = await openRunningClockSheet(page);
  await sheet.getByRole('button', { name: ACTIVITY_COPY.switchJobAction }).click();
  const picker = dialogWithHeading(page, ACTIVITY_COPY.switchJob);
  await selectJobInPicker(picker, jobTitle);
  await picker.getByRole('button', { name: ACTIVITY_COPY.switchAction, exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

/** The sheet's action that opens the full activity dialog („Weitere Aktivitäten …“). */
export function clockSheetMoreActivities(sheet: Locator): Locator {
  return sheet.getByRole('button', { name: ACTIVITY_COPY.moreActivities, exact: true });
}

/** The full activity dialog of a stopped clock („Aktivität wählen“). */
export function chooseActivityDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: ACTIVITY_COPY.chooseActivity, exact: true });
}
