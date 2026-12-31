// The Aufträge list: search, filters, row actions and column settings.
import { expect, type Locator, type Page } from '@playwright/test';
import { WORK_EXECUTION_LABELS, type WorkExecutionState } from '../../../../lib/work-lifecycle/types';
import { dismissDialog } from './interaction';
import { confirmed, escapeRegExp, listPager, SHARED_COPY, visibleMatchingText, visibleText } from './shared';

/** A state tab of the Aufträge list with its count, as „Unterbrochen 1“. */
export function workListStateFilter(page: Page, state: WorkExecutionState, count: number): Locator {
  return page.getByRole('tab', {
    name: new RegExp(`^${escapeRegExp(WORK_EXECUTION_LABELS[state])}\\s+${count}$`),
  });
}

// the per-user column settings.

const WORK_LIST_COPY = {
  section: 'Aktuelle Aufträge und Projekte',
  pager: 'Aktuelle Aufträge',
  search: 'Titel, Nummer, Kunde, Ort …',
  phoneFilter: 'Filter',
  filter: { worker: 'Monteur', date: 'Termin', customer: 'Kunde', type: 'Typ' },
  onlyProjects: 'Nur Projekte',
  undated: 'Ohne Termin',
  resetFilters: 'Alle zurücksetzen',
  group: { parking: /Parkplatz/, archive: /Archiv/ },
  column: { customer: 'Kunde' },
  columnSettings: { save: 'Ansicht speichern', saved: 'Deine Aufträge-Spalten wurden gespeichert.' },
} as const;

/** The sortable column headings of the list, in display order. */
export const WORK_LIST_SORT_COLUMNS = ['Auftrag', 'Nr', 'Kunde', 'Status', 'Priorität', 'Datum'] as const;

/** The list's „Aktuelle Aufträge und Projekte“ section. */
export function workListSection(page: Page): Locator {
  return page.getByRole('region', { name: WORK_LIST_COPY.section, exact: true });
}

/** The pagination navigation of the list's active section. */
export function workListPager(page: Page): Locator {
  return listPager(page, WORK_LIST_COPY.pager);
}

/** The list's search; desktop and mobile render the same search, so this is the visible copy. */
export function visibleJobSearch(page: Page): Locator {
  return page.getByPlaceholder(WORK_LIST_COPY.search).filter({ visible: true }).first();
}

/** A sort button of the list's column headers; responsive headers duplicate it, so this is the visible one. */
export function visibleSortButton(
  section: Locator,
  column: (typeof WORK_LIST_SORT_COLUMNS)[number],
): Locator {
  return section.getByRole('button', { name: column, exact: true }).filter({ visible: true }).first();
}

/** The phone's button that opens the filter sheet of a list, with its active count. */
export function workListFilterToggle(list: Locator): Locator {
  // „Filter“ with its active count, never an empty list's „Filter zurücksetzen“.
  return list.getByRole('button', { name: new RegExp(`^${WORK_LIST_COPY.phoneFilter}(?:\\s*\\d+)?$`) });
}

type WorkListFilter = keyof typeof WORK_LIST_COPY.filter;

/** Opens one filter of the section's desktop row and returns its popover. */
export async function openWorkListFilter(
  page: Page,
  section: Locator,
  filter: WorkListFilter,
): Promise<Locator> {
  const label = WORK_LIST_COPY.filter[filter];
  // The filter's own button, never its chip „… entfernen“.
  await section.getByRole('button', { name: new RegExp(`^${label}: (?!.* entfernen$)`) }).click();
  const popover = page.getByRole('dialog', { name: label, exact: true });
  await expect(popover).toBeVisible();
  return popover;
}

/** The removable chip of an active filter. */
export function workListFilterChip(section: Locator, filter: WorkListFilter, value: string): Locator {
  return section.getByRole('button', {
    name: `${WORK_LIST_COPY.filter[filter]}: ${value} entfernen`,
    exact: true,
  });
}

/**
 * Picks one record in the customer or worker filter and closes it. Customers are searched on the server
 * one page at a time, so the name is typed before the option is chosen.
 */
export async function chooseWorkListRecord(
  page: Page,
  section: Locator,
  filter: 'customer' | 'worker',
  name: string,
): Promise<void> {
  const popover = await openWorkListFilter(page, section, filter);
  await popover.getByRole('combobox', { name: WORK_LIST_COPY.filter[filter] }).click();
  const listbox = page.getByRole('listbox').filter({ visible: true });
  await expect(listbox).toBeVisible();
  await listbox.locator('..').getByRole('textbox').fill(name);
  await listbox.getByRole('option', { name, exact: true }).click();
  await dismissDialog(listbox);
  await dismissDialog(popover);
}

/** Shows projects only and closes the type filter. */
export async function showOnlyProjects(page: Page, section: Locator): Promise<void> {
  const popover = await openWorkListFilter(page, section, 'type');
  await popover.getByRole('radio', { name: WORK_LIST_COPY.onlyProjects, exact: true }).check();
  await dismissDialog(popover);
}

/** The date filter's choice of work without a date. */
export function undatedWorkChoice(dateFilter: Locator): Locator {
  return dateFilter.getByRole('button', { name: WORK_LIST_COPY.undated, exact: true });
}

export function workListResetFilters(section: Locator): Locator {
  return section.getByRole('button', { name: WORK_LIST_COPY.resetFilters });
}

/** The filter sheet a list's filter button opens on a phone. */
export function workListFilterSheet(page: Page): Locator {
  return page.getByRole('dialog', { name: WORK_LIST_COPY.phoneFilter, exact: true });
}

/** The actions menu button of the job or project with this number: its table row, or its card on a phone. */
export function workListRowActionsButton(page: Page, number: string): Locator {
  const section = workListSection(page);
  return confirmed(
    section
      .getByRole('row')
      .or(section.locator('div:has(> [data-slot="list-row"])'))
      .filter({ has: page.getByText(number, { exact: true }), visible: true }),
  ).getByRole('button', {
    name: SHARED_COPY.action.openActions,
    exact: true,
  });
}

/** The delete item of an open list row menu. */
export function workListRowDeleteItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: SHARED_COPY.action.delete, exact: true });
}

/** The first visible text of the parking or archive group. */
export function workListGroupText(page: Page, group: keyof typeof WORK_LIST_COPY.group): Locator {
  return visibleMatchingText(page, WORK_LIST_COPY.group[group]);
}

export function workListColumnHeader(page: Page, column: keyof typeof WORK_LIST_COPY.column): Locator {
  return workListSection(page).getByRole('columnheader', { name: WORK_LIST_COPY.column[column] });
}

/** The column checkbox of the per-user Aufträge column settings. */
export function workColumnSetting(page: Page, column: keyof typeof WORK_LIST_COPY.column): Locator {
  return page.getByRole('checkbox', { name: WORK_LIST_COPY.column[column], exact: true });
}

/** Saves the column settings and waits for their confirmation. */
export async function saveWorkColumnSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: WORK_LIST_COPY.columnSettings.save }).click();
  await expect(visibleText(page, WORK_LIST_COPY.columnSettings.saved)).toBeVisible();
}
