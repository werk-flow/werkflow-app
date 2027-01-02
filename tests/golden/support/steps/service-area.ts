import type { Locator, Page } from '@playwright/test';
import { SHARED_COPY } from './shared';

/**
 * The service area's shared header and its create dialogs, as the phone layout
 * audit measures them. Nearly every audit group reads this file, so it holds
 * only what those groups share: a change here selects them all. The journeys
 * and dialogs of the area live in service.ts.
 */

/** The header uses the noun. The dialog names the action. */
const SERVICE_CASE_ACTION = 'Servicefall';
export const SERVICE_CASE_CREATE = 'Servicefall erfassen';

export const EQUIPMENT_FORM_COPY = {
  action: 'Anlage',
  create: 'Anlage erfassen',
  technicalSection: 'Technische Angaben und Kennungen',
  lifecycleSection: 'Installation, Inbetriebnahme und Gewährleistung',
} as const;

export const MAINTENANCE_FORM_COPY = {
  createCoverage: 'Wartungsvertrag erfassen',
  saveCoverage: 'Vertrag speichern',
  createPlan: 'Wartungsplan anlegen',
} as const;

/** The service area's header: title and subpage navigation. */
export const SERVICE_AREA_HEADER = {
  title: 'Service',
  navigation: 'Servicebereiche',
} as const;

export function equipmentListSearch(page: Page): Locator {
  return page.getByRole('textbox', {
    name: 'Anlagen nach Nummer, Name, Hersteller, Modell, Kunde oder Kennung durchsuchen',
    exact: true,
  });
}

/** A create dialog of the service area, its first input and its submit. */
type ServiceDialogForm = {
  open: string;
  /** The header keeps it behind „Weitere Aktionen“. */
  inMenu?: true;
  title: string;
  input: string;
  save: string;
  /** Collapsed sections the audit opens so the dialog body must scroll. */
  collapsedSections: readonly string[];
};

const SERVICE_DIALOG_FORMS: Record<string, readonly ServiceDialogForm[]> = {
  '/service/faelle': [
    {
      open: SERVICE_CASE_ACTION,
      title: SERVICE_CASE_CREATE,
      input: '#service-summary',
      save: SHARED_COPY.action.save,
      collapsedSections: [],
    },
  ],
  '/service/anlagen': [
    {
      open: EQUIPMENT_FORM_COPY.action,
      title: EQUIPMENT_FORM_COPY.create,
      input: '#equipment-name',
      save: SHARED_COPY.action.save,
      collapsedSections: [EQUIPMENT_FORM_COPY.technicalSection, EQUIPMENT_FORM_COPY.lifecycleSection],
    },
  ],
  '/service/wartung': [
    {
      open: MAINTENANCE_FORM_COPY.createCoverage,
      inMenu: true,
      title: MAINTENANCE_FORM_COPY.createCoverage,
      input: '#coverage-reference',
      save: MAINTENANCE_FORM_COPY.saveCoverage,
      collapsedSections: [],
    },
    {
      open: MAINTENANCE_FORM_COPY.createPlan,
      title: MAINTENANCE_FORM_COPY.createPlan,
      input: '#maintenance-interval',
      save: MAINTENANCE_FORM_COPY.createPlan,
      collapsedSections: [],
    },
  ],
};

const SERVICE_FORM_COPY = {
  customer: 'Kunde',
  customerRequired: 'Bitte wähle einen Kunden.',
} as const;

/** The service create dialogs a route offers; none outside the service lists. */
export function serviceDialogForms(route: string): readonly ServiceDialogForm[] {
  return SERVICE_DIALOG_FORMS[route] ?? [];
}

/** The create button in the service case list header. */
export function serviceCaseCaptureButton(scope: Page | Locator): Locator {
  return scope.getByRole('button', { name: SERVICE_CASE_ACTION, exact: true });
}

/** The „Weitere Aktionen“ menu of the page header; the rows of a list have their own. */
export function serviceHeaderMenu(page: Page): Locator {
  return page.locator('header').getByRole('button', { name: 'Weitere Aktionen', exact: true });
}

/** The menu entry that records a contract, with the header's menu open. */
export async function maintenanceCoverageCreateEntry(page: Page): Promise<Locator> {
  await serviceHeaderMenu(page).click();
  return page.getByRole('menuitem', { name: MAINTENANCE_FORM_COPY.createCoverage, exact: true });
}

export async function openServiceForm(page: Page, form: ServiceDialogForm): Promise<void> {
  if (form.inMenu) await serviceHeaderMenu(page).click();
  await page.getByRole(form.inMenu ? 'menuitem' : 'button', { name: form.open, exact: true }).click();
}

export function serviceFormDialog(page: Page, form: ServiceDialogForm): Locator {
  return page.getByRole('dialog', { name: form.title, exact: true });
}

export function serviceFormHeading(dialog: Locator, form: ServiceDialogForm): Locator {
  return dialog.getByRole('heading', { name: form.title, exact: true });
}

export function serviceFormSave(dialog: Locator, form: ServiceDialogForm): Locator {
  return dialog.getByRole('button', { name: form.save, exact: true });
}

/** The required-customer error a service dialog shows after an empty submit. */
export function serviceFormCustomerRequired(dialog: Locator): Locator {
  return dialog.getByText(SERVICE_FORM_COPY.customerRequired, { exact: true });
}

export function serviceFormCustomerPicker(dialog: Locator): Locator {
  return dialog.getByRole('combobox', { name: SERVICE_FORM_COPY.customer, exact: true });
}

/** Opens the dialog's collapsed sections, in order. */
export async function expandServiceFormSections(dialog: Locator, form: ServiceDialogForm): Promise<void> {
  for (const section of form.collapsedSections)
    await dialog.getByRole('button', { name: section, exact: true }).click();
}
