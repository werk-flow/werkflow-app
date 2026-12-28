import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The parts of the time area that every audit group reads (docs/technical/testing.md,
 * "Write a spec that stands alone"): a change here selects nearly all of them. A feature's
 * own journeys live in `time-clock.ts`, `time-activities.ts`, `time-entries.ts`, `time-corrections.ts`,
 * `time-accounts.ts` and `time-periods.ts`.
 */

/** The time area's header: title, subpage navigation and the time account subpage heading. */
export const TIME_AREA_HEADER = {
  title: 'Zeiterfassung',
  navigation: 'Arbeitszeitmanagement',
  subpageHeading: 'Monatswerte',
} as const;

/** Copy of the period list and of the monthly results. */
export const PERIOD_COPY = {
  dialog: 'Monat vorbereiten oder neu berechnen',
  month: 'Monat',
  preparePeriod: 'Periode vorbereiten',
  monthlyResults: 'Monatswerte',
} as const;

/** On a phone the action sits below the scroll area. */
export function periodPreparationButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: PERIOD_COPY.preparePeriod, exact: true });
}
export function periodPreparationDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: PERIOD_COPY.dialog, exact: true });
}

/** The picker accepts ISO month input and commits the German form on blur. */
export async function submitPeriodMonth(page: Page, month: string): Promise<void> {
  await periodPreparationButton(page).click();
  const dialog = periodPreparationDialog(page);
  const field = dialog.getByRole('textbox', { name: PERIOD_COPY.month, exact: true });
  await expect(field).toHaveValue(/^\d{2}\.\d{4}$/);
  await field.fill(month);
  await field.blur();
  await expect(field).toHaveValue(`${month.slice(5)}.${month.slice(0, 4)}`);
  await dialog.getByRole('button', { name: PERIOD_COPY.preparePeriod, exact: true }).click();
}

/** The links that open one period of the list. */
export function periodOpenLinks(content: Locator): Locator {
  return content.getByRole('link', { name: /^[A-ZÄÖÜ][a-zäöü]+ \d{4}$/u });
}

/** The time area's navigation links that depend on responsibility and role. */
export function timeAccountNavigation(page: Page): { periods: Locator; rules: Locator } {
  return {
    periods: page.getByRole('link', { name: 'Perioden' }),
    rules: page.getByRole('link', { name: 'Regeln & Export' }),
  };
}

/** The main region of /zeiterfassung/einstellungen, identified by its account section for both office roles. */
export function timeAccountSettings(page: Page): Locator {
  return page
    .getByRole('main')
    .filter({ has: page.getByRole('heading', { name: 'Zeitkonten', exact: true }) });
}

/** The open dialog with this heading. */
export function dialogWithHeading(page: Page, heading: string | RegExp): Locator {
  return page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: heading }) });
}
