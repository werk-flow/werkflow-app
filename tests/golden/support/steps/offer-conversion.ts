import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed, escapeRegExp, expectGone } from './shared';

// Copy and structure of „In Arbeit übernehmen“ on an accepted offer
// (components/angebote/offer-conversion-dialog.tsx), the link to the work it
// became, and „Auftragsumfang“ on the work: priced for the office
// (work-orders-section.tsx), text, quantity and unit for the field and the
// project lead (field-scope-section.tsx).

const COPY = {
  convert: 'In Arbeit übernehmen',
  target: 'Übernehmen als',
  title: 'Titel',
  submit: 'Übernehmen',
  scope: 'Auftragsumfang',
} as const;

const TARGET_LABELS = { job: 'Neuer Auftrag', project: 'Neues Projekt' } as const;

/** Opens „In Arbeit übernehmen“, converts into new work titled `title` and waits for the dialog to close. */
export async function convertOfferInDialog(
  page: Page,
  target: 'job' | 'project',
  title: string,
): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: COPY.convert, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: COPY.convert, exact: true });
  await dialog.getByRole('combobox', { name: COPY.target }).click();
  await page.getByRole('option', { name: TARGET_LABELS[target], exact: true }).click();
  await dialog.getByRole('textbox', { name: COPY.title }).fill(title);
  await dialog.getByRole('button', { name: COPY.submit, exact: true }).click();
  await expectGone(dialog);
}

/** The accepted offer's link to the work it became, named by the work's number. */
export function offerWorkLink(page: Page, workNumber: string): Locator {
  return page.getByRole('main').getByRole('link', { name: new RegExp(`^${escapeRegExp(workNumber)} „`) });
}

/** „Auftragsumfang“ on a job or project page, for whichever role reads it. */
export function workScope(page: Page): Locator {
  return page.getByRole('main').getByRole('region', { name: COPY.scope, exact: true });
}

/** A line of the scope, a Position by its number and name or a text line, as one list item. */
export function scopeLine(scope: Locator, text: string): Locator {
  return confirmed(scope.getByRole('listitem').filter({ hasText: text }));
}

/** A Position of the scope as the field reads it, with its quantity and unit. */
export async function expectFieldScopePosition(
  scope: Locator,
  position: { number: string; name: string; quantity: string },
): Promise<void> {
  await expect(scopeLine(scope, `${position.number} ${position.name}`)).toContainText(position.quantity);
}

/**
 * Waits until the page's Realtime is past its readiness catch-up, so a change
 * another session makes next reaches the page as its own event.
 */
export async function untilLive(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-realtime-postgres-state', 'ready');
  await page.waitForLoadState('networkidle');
}
