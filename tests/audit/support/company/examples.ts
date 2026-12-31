import { WORK_OPENERS } from '../dialog-openers/work';
import { customerRowActionsButton, customerRowEditItem } from '../../../golden/support/steps/customers';
import { openMenuItem } from '../../../golden/support/steps/shared';
import { maintenanceTab } from '../../../golden/support/steps/service';
import { payrollExportText } from '../../../golden/support/steps/time-periods';
import { CUSTOMERS_OPENERS } from '../dialog-openers/customers';
import { comparisonGrep } from '../../../../lib/testing/drift/compare-run';
import { prepareClosedMonth } from './month';
import { COMPANY_SCREENS, type CompanyScreen } from './screens';

// A second account or record of the same screen uses its existing layout and drift rules.
const examples: readonly (CompanyScreen & { screenId: string })[] = [
  {
    id: 'dialog-auftrag-erstellen-buero',
    screenId: 'dialog-auftrag-erstellen',
    role: 'buero',
    route: '/auftraege',
    dialog: WORK_OPENERS['work.create'],
    shows: ['Kunde und Ort', 'Auftrag anlegen'],
  },
  {
    id: 'buero-kunden',
    screenId: 'admin-kunden',
    role: 'buero',
    route: '/kunden',
    shows: ['Werkstatt Blaumeise'],
  },
  {
    id: 'buero-kunde',
    screenId: 'admin-kunde',
    role: 'buero',
    route: '/kunden/[clientId]',
    at: ({ records }) => `/kunden/${records.id('customer', 'weg')}`,
    shows: ['Thorsten Kessler', 'Anton Birkenbach'],
    empty: ['Noch keine Kundenkonditionen'],
  },
  {
    id: 'dialog-kunde-erstellen',
    screenId: 'admin-kunden',
    role: 'admin',
    route: '/kunden',
    dialog: CUSTOMERS_OPENERS['customers.create'],
    shows: ['Neuen Kunden anlegen'],
  },
  {
    id: 'dialog-kunde-bearbeiten',
    screenId: 'admin-kunden',
    role: 'admin',
    route: '/kunden',
    dialog: {
      ...CUSTOMERS_OPENERS['customers.edit'],
      trigger: ({ page }) =>
        openMenuItem(customerRowActionsButton(page, 'Familie Nowak'), customerRowEditItem(page)),
    },
    holds: ['Familie Nowak'],
  },
  {
    id: 'admin-rechnung-wartet',
    screenId: 'buero-rechnung-entwurf',
    role: 'admin',
    route: '/rechnungen/[invoiceId]',
    at: ({ records }) => `/rechnungen/${records.id('invoice', 'wartet')}`,
    shows: ['Zur Freigabe vorgelegt', 'Kindertagesstätte Siebenschläferwiese'],
  },
  {
    id: 'admin-abrechnung-auftrag',
    screenId: 'buero-abrechnung-auftrag',
    role: 'admin',
    route: '/auftraege/abrechnung/[targetType]/[targetId]',
    at: ({ records }) => `/auftraege/abrechnung/auftrag/${records.id('job', 'pumpe')}`,
    shows: ['Schritt 3', 'korrigiert Schritt 1'],
    empty: ['Noch kein Material verbraucht', 'Noch keine freigegebene Zeit'],
    reveal: 'Schritt 3',
  },
  {
    id: 'admin-wartung-plaene',
    screenId: 'admin-wartung',
    role: 'admin',
    route: '/service/wartung',
    prepare: (page) => maintenanceTab(page, 'plans').click(),
    shows: ['Jährliche Wartung Wärmeerzeuger', 'Lüftungsgerät Werkstatthalle'],
  },
  {
    id: 'admin-wartung-vertraege',
    screenId: 'admin-wartung',
    role: 'admin',
    route: '/service/wartung',
    prepare: (page) => maintenanceTab(page, 'coverages').click(),
    shows: ['W-0187'],
  },
  {
    id: 'admin-periode-abgeschlossen',
    screenId: 'admin-periode',
    role: 'admin',
    route: '/zeiterfassung/perioden/[periodId]',
    at: () => '/zeiterfassung/perioden',
    prepare: prepareClosedMonth,
    session: 'payroll',
    shows: [payrollExportText(1, 'ready')],
    empty: ['Keine Prüfhinweise'],
    reveal: payrollExportText(1, 'ready'),
  },
];

export function companyExamples(
  screens: readonly CompanyScreen[],
): { screen: CompanyScreen; screenId: string }[] {
  return [
    ...screens.map((screen) => ({ screen, screenId: screen.id })),
    ...examples.map((screen) => ({ screen, screenId: screen.screenId })),
  ];
}

/** Every company capture of a screen: its own and each second account or record. */
export function capturesOf(screenId: string): CompanyScreen[] {
  const captures = companyExamples(COMPANY_SCREENS).filter((example) => example.screenId === screenId);
  if (captures.length === 0)
    throw new Error(`The made-up company has no capture of the screen ${JSON.stringify(screenId)}.`);
  return captures.map(({ screen }) => screen);
}

/** Selects the captures a comparison of the screen takes, and nothing else. */
export const screenGrep = (screenId: string): string =>
  comparisonGrep(capturesOf(screenId).map(({ id }) => id));
