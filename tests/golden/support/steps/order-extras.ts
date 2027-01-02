import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed } from './shared';

// Copy and structure of the office's „Nachträge“ on a job
// (components/auftraege/job-detail/work-extras-section.tsx) and of the step
// dialog each card opens (order-extra-dialog.tsx).

const COPY = {
  offer: 'Nachtragsangebot erstellen',
  reason: 'Begründung',
} as const;

/** Each step: the card's button, the dialog's title and submit, and the badge the step leaves. */
const STEPS = {
  time_and_material: {
    button: 'Nach Aufwand vereinbaren',
    dialog: 'Nach Aufwand vereinbaren',
    badge: 'Mit dem Kunden vereinbart',
  },
  released: { button: 'Freigeben', dialog: 'Nachtrag freigeben', badge: 'Freigegeben' },
  disputed: { button: 'Als strittig markieren', dialog: 'Als strittig markieren', badge: 'Strittig' },
} as const;

/** The office's card of the Nachtrag whose Nachweis is titled `title`. */
export function extraCard(page: Page, title: string): Locator {
  return confirmed(page.getByRole('main').getByRole('article', { name: title, exact: true }));
}

/**
 * Takes the office's step on the Nachtrag through its dialog, with the reason
 * a dispute needs, and waits until its card shows the state the step left.
 */
export async function takeExtraStep(
  page: Page,
  title: string,
  step: keyof typeof STEPS,
  reason?: string,
): Promise<void> {
  const { button, dialog: dialogTitle, badge } = STEPS[step];
  const card = extraCard(page, title);
  await card.getByRole('button', { name: button, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: dialogTitle, exact: true });
  if (reason) await dialog.getByRole('textbox', { name: new RegExp(COPY.reason) }).fill(reason);
  await dialog.getByRole('button', { name: dialogTitle, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText(badge);
}

/** „Nachtragsangebot erstellen“ on the card; waits until the draft opens in the offer editor. */
export async function createExtraOfferFromCard(page: Page, title: string): Promise<void> {
  await extraCard(page, title).getByRole('button', { name: COPY.offer, exact: true }).click();
  await expect(page).toHaveURL(/\/angebote\/[0-9a-f-]{36}$/);
}

/** The office's heading of a change to the order (work-orders-section.tsx). */
export function officeChangeHeading(title: string): string {
  return `Nachtrag: ${title}`;
}

export const EXTRA_LABELS = {
  onRecord: 'Nachtrag',
  releasedTotal: 'Mit freigegebenen Nachträgen',
} as const;

/** How the field and the lead read a released change agreed „nach Aufwand“ (field-scope-section.tsx). */
export const FIELD_TIME_AND_MATERIAL_CHANGE = 'Nachtrag nach Aufwand · freigegeben';
