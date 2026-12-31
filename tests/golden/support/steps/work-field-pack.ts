// The field worker's work pack.
import { expect, type Locator, type Page } from '@playwright/test';
import { escapeRegExp } from './shared';
import { addWorkBlocker, confirmLifecycleReason, parkWork, LIFECYCLE_COPY } from './work-lifecycle';

/** The contact card of the field work pack. */
export function fieldWorkPackContact(page: Page): Locator {
  return page.getByRole('main').getByTestId('field-work-pack-contact');
}

// P1-16: employee work-pack actions. These keep the audit and Golden specs on
// business language while the shared components retain their own selectors.
export async function openFieldWorkPack(
  page: Page,
  jobNumber: string,
  projectNumber?: string,
): Promise<Locator> {
  const path = projectNumber
    ? `/auftraege/projekt/${encodeURIComponent(projectNumber)}/${encodeURIComponent(jobNumber)}`
    : `/auftraege/${encodeURIComponent(jobNumber)}`;
  await page.goto(path);
  // Scope to the active application surface. During an RSC navigation Next.js
  // may retain a hidden transition copy outside <main>; a document-wide test-id
  // lookup would then fail strict mode despite one user-visible work pack.
  const pack = page.getByRole('main').getByTestId('field-work-pack');
  await expect(pack).toBeVisible();
  await expect(pack.getByTestId('field-work-pack-overview')).toHaveAttribute('data-realtime-ready', 'true');
  return pack;
}

export async function changeTimeOnWorkPack(page: Page, action: 'start' | 'stop' | 'switch'): Promise<void> {
  const pack = page.getByRole('main').getByTestId('field-work-pack');
  const label =
    action === 'start'
      ? 'Arbeitszeit starten'
      : action === 'stop'
        ? 'Arbeitszeit beenden'
        : 'Zu diesem Auftrag wechseln';
  await pack.getByRole('button', { name: label, exact: true }).click();
  const expected = action === 'stop' ? 'Arbeitszeit starten' : 'Arbeitszeit beenden';
  await expect(pack.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  await expect(pack.getByRole('button', { name: expected, exact: true })).toBeVisible();
}

export async function reportOwnBlockerOnJobPage(page: Page, details: string): Promise<void> {
  const dialog = await addWorkBlocker(page, { reason: 'site_access', details });
  await expect(dialog).toHaveCount(0);
}

export async function resolveOwnBlockerOnJobPage(page: Page, reason: string): Promise<void> {
  const dialog = await confirmLifecycleReason(page, 'resolveBlocker', reason);
  await expect(dialog).toHaveCount(0);
}

export async function parkJobOnJobPage(
  page: Page,
  jobNumber: string,
  details: string,
  responsibleName: string,
  reviewDate: string,
): Promise<void> {
  await page.goto(`/auftraege/${encodeURIComponent(jobNumber)}`);
  const dialog = await parkWork(page, { reason: 'material', details, responsibleName, reviewDate });
  await expect(dialog).toHaveCount(0);
}

const FIELD_PACK_COPY = {
  heading: { beforeVisit: 'Vor dem Einsatz' },
  button: {
    copyAddress: 'Adresse kopieren',
    upload: 'Hochladen',
    handoverDocument: 'Übergabedokument',
  },
  link: {
    reviewOpenPoints: 'Offene Punkte prüfen',
    inventory: 'Inventar',
  },
  tabs: { order: 'Auftrag', details: 'Details', work: 'Arbeitsnachweis' },
  timeAction: /Arbeitszeit (starten|beenden)/,
} as const;

/**
 * Words of office, commercial and later-slice surfaces that a field work pack
 * never shows, grouped as the absence checks name them.
 */
const FIELD_PACK_ABSENT_TERMS = {
  billing: /Abrechenbar/,
  prices: /Abrechenbar|Einkaufspreis|Verkaufspreis|Marge/,
  valuation: /Abrechenbar|Bewertung|Einkaufspreis|Verkaufspreis/,
  offline: /offline/i,
  laterSlices:
    /\bGPS\b|\bGoogle Maps\b|\bNachricht senden\b|\bKundenpaket\b|\bRechnung\b|\bServicehistorie\b/i,
} as const;

/** Text in the pack that matches one group of office-only terms; the checks expect none. */
export function fieldPackAbsentTerms(pack: Locator, terms: keyof typeof FIELD_PACK_ABSENT_TERMS): Locator {
  return pack.getByText(FIELD_PACK_ABSENT_TERMS[terms]);
}

/** The customer package, a P1-17 office artefact, by its name, for absence checks on the pack. */
export const CUSTOMER_PACKAGE_TERM = 'Kundenpaket';

/** The pack's section headings in the order the first viewport shows them. */
export const FIELD_PACK_SECTION_ORDER = [
  FIELD_PACK_COPY.heading.beforeVisit,
  LIFECYCLE_COPY.header,
  'Arbeitsschritte',
  'Arbeitsnachweise',
] as const;

/** The pack's primary next action, whichever control the product makes primary. */
export function fieldPrimaryNextAction(pack: Locator): Locator {
  return pack.getByTestId('field-primary-next-action');
}

/**
 * The pencil on the pack's Einsatzort that proposes a corrected access; with
 * an open proposal its name ends in the state the badge shows.
 */
export function fieldPackSiteAccessButton(scope: Locator | Page, state?: 'open'): Locator {
  return state === 'open'
    ? scope.getByRole('button', { name: 'Zugang korrigieren (Hinweis beim Büro)', exact: true })
    : scope.getByRole('button', { name: /^Zugang korrigieren/ });
}

/** The field worker's access proposal form. */
export function fieldPackSiteAccessDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Zugang korrigieren' });
}

/** Sends the office a corrected access contact and access notes from the pack's Einsatzort. */
export async function proposeSiteAccessFromFieldPack(
  page: Page,
  pack: Locator,
  values: { contactName: string; accessNotes: string },
): Promise<void> {
  await fieldPackSiteAccessButton(pack).click();
  const dialog = fieldPackSiteAccessDialog(page);
  await dialog.getByLabel('Wer lässt dich rein?').fill(values.contactName);
  await dialog.getByLabel('Wie kommst du rein?').fill(values.accessNotes);
  await dialog.getByRole('button', { name: 'An Büro senden' }).click();
  await expect(dialog).toBeHidden();
  await expect(fieldPackSiteAccessButton(pack, 'open')).toBeVisible();
}

export function fieldPackTab(pack: Locator, tab: keyof typeof FIELD_PACK_COPY.tabs): Locator {
  return pack.getByRole('tab', { name: FIELD_PACK_COPY.tabs[tab], exact: true });
}

export function fieldPackButton(pack: Locator, button: keyof typeof FIELD_PACK_COPY.button): Locator {
  return pack.getByRole('button', { name: FIELD_PACK_COPY.button[button] });
}

export function fieldPackLink(pack: Locator, link: keyof typeof FIELD_PACK_COPY.link): Locator {
  return pack.getByRole('link', { name: FIELD_PACK_COPY.link[link] });
}

/** The pack's time button, whether it starts or ends the work time. */
export function fieldPackTimeAction(pack: Locator): Locator {
  return pack.getByRole('button', { name: FIELD_PACK_COPY.timeAction });
}

/** The phone link for this contact; pass the pack, or the page for the job page's contact. */
export function fieldPackCallLink(scope: Page | Locator, contactName: string): Locator {
  return scope.getByRole('link', { name: `${contactName} anrufen` });
}

/** The access note line of a job's site. */
export function siteAccessText(accessNotes: string): string {
  return `Zugang: ${accessNotes}`;
}

/** The empty state of a job's time card and the project's hour total. */
export const WORK_TIME_TEXT = {
  noJobTime: 'Noch keine Arbeitszeiten für diesen Auftrag erfasst.',
  projectTotalHours: 'Gesamtstunden (alle Aufträge)',
} as const;

/** The navigation link for an address that starts with this street. */
export function fieldPackNavigationLink(pack: Locator, street: string): Locator {
  return pack.getByRole('link', { name: new RegExp(`Navigation zu ${escapeRegExp(street)}`) });
}
