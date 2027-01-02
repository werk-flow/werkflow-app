import { prepareAccountingMonths } from '../accounting-months-fixture';
import { maintenanceTab } from '../../../golden/support/steps/service';
import { periodOpenLinks } from '../../../golden/support/steps/time-area';
import { uploadInvoices, uploadLayer } from '../invoice-steps';
import { dismissDialog } from '../../../golden/support/steps/interaction';
import { WORK_OPENERS } from '../dialog-openers/work';
import { expect, type Locator, type Page } from '@playwright/test';
import type { DesignState } from '../../../../lib/testing/drift/screen-comparison';
import { inactiveKiSuggestions } from '../../../../lib/testing/drift/ki-suggestions';
import { expectKiHistory } from '../../../../lib/testing/drift/ki-history';
import { testBusinessDate } from '../../../../lib/testing/runner/business-date';
import { z } from '../../../../lib/zod';
import type { InventoriedRoute } from '../../../../lib/testing/selection/mobile-route-inventory';
import { inventoryPageHeading } from '../../../golden/support/steps/inventory-employee';
import { KI_REPLAY, kiPanel } from '../../../golden/support/steps/ki';
import { KI_FIELD_CHECK_NOTES } from '../../../../lib/ui/ki-notes';
import { kiOrganizationFor, type KiRole } from '../../../golden/support/db/ki';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestUser, TestWorld } from '../../../golden/support/world';
import type { StandaloneRoute } from '../../../../lib/testing/selection/standalone-route-inventory';
import { shellSettlePlan } from '../acceptance-settle-plan';
import type { DialogOpener } from '../dialog-opener';
import { openLayerAt } from '../open-layer';
import { settleShell } from '../settle-shell';
import { incomingRecordHref } from '../../../../lib/incoming-invoices/list';
import { AUDIT_INCOMING_SUPPLIER } from '../incoming-pdf';
import { assignedIncomingRecord } from '../assigned-incoming-record';
import { openSurface } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';
import { startRunningAnswer } from './assistant';
import { seedCompany } from './company';
import { prepareMonth } from './month';
import { memberAccount } from './people';
import { CompanyRecords } from './records';

/** What an address needs: the run's business date and the ids of the company's rows. */
type Company = { today: string; records: CompanyRecords };

type CompanyRoute = InventoriedRoute | StandaloneRoute;

/** The employees the seed added whose screens differ from Kim's: Mehmet has no chats, Tobias's answer runs. */
type CompanyMember = 'mehmet' | 'tobias';

/** A screen of the company: who opens it, and the words on it that only its own data puts there. */
export type CompanyScreen = {
  id: string;
  session?: 'payroll';
  route: CompanyRoute;
  /** A wide capture in addition to the desktop and phone pair. */
  captureWidths?: readonly [1920, 1280, 375];
  /** The address behind the route's pattern, or a tab of the page. */
  at?: (company: Company) => string;
  /** What the opened page still needs, such as a month only the page can calculate. */
  prepare?: (page: Page, world: TestWorld) => Promise<void>;
  check?: (page: Page, view: { width: number; scheme: 'light' | 'dark' }) => Promise<void>;
  shows?: readonly (string | RegExp)[];
  /** The same for data that stands in the fields of a form. */
  holds?: readonly string[];
  /** The words in the middle of the image, when the data sits below the first view of a long page. */
  reveal?: string;
  /** The titles of the regions that stay empty on this screen, because the company has nothing there. */
  empty?: readonly string[];
  /** The title of the one region that fails on this screen, because its data comes from a service no test calls. */
  failed?: RegExp;
  /** A member the seed added who opens the screen in place of the role's founding member. */
  member?: CompanyMember;
  /** The page's loading view, held while its server render waits (acceptance-states.ts), in place of its data. */
  state?: 'loading';
  /** The state of the design this screen is compared with, where it is not the page with its data. */
  designState?: DesignState;
  /** The words of an answer that runs on purpose: its one line stays busy, and nothing else on the page may. */
  running?: RegExp;
} & ({ role: KiRole; dialog?: DialogOpener } | { role: 'support'; dialog?: never });

async function checkKiStart(page: Page): Promise<void> {
  expect(await inactiveKiSuggestions(page), 'only actions use the suggestion fill').toEqual([]);
}

const incomingFile = 'Wareneingang-451.xml';
async function withIncomingInvoice(page: Page, world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'company.incoming', async () => {
    await uploadInvoices(page, [incomingFile]);
    const layer = uploadLayer(page);
    await expect(layer).toContainText('1 Rechnung ist aufgenommen.');
    await dismissDialog(layer);
    return incomingFile;
  });
}

async function withIncomingRecord(page: Page, world: TestWorld): Promise<void> {
  const { organizationId, users } = await kiOrganizationFor(world);
  const record = await assignedIncomingRecord(world, organizationId, users.admin.id);
  await openSurface(page, {
    route: incomingRecordHref(record.supplier_invoice_id),
    heading: AUDIT_INCOMING_SUPPLIER,
  });
}

const withMonth = async (page: Page, world: TestWorld): Promise<void> => {
  await prepareMonth(page, world);
  await page.reload();
};

const withAccountingMonths = async (page: Page, world: TestWorld): Promise<void> => {
  const { organizationId, users } = await kiOrganizationFor(world);
  prepareAccountingMonths(organizationId, users.admin.id);
  await page.reload();
};

/** Tobias asks his next question just before the image, so the answer still runs (assistant.ts). */
const withRunningAnswer = async (page: Page, world: TestWorld): Promise<void> => {
  const [{ organizationId }, { records, today }] = await Promise.all([
    kiOrganizationFor(world),
    companyFor(world),
  ]);
  await startRunningAnswer({ admin: createAdminClient(), organizationId, records, today });
  await page.reload();
};

const year = (company: Company): string => company.today.slice(0, 4);
const job = (number: string) => (company: Company) => `/auftraege/AUF-${year(company)}-${number}`;
const chat = (key: string) => (company: Company) => `/ki?chat=${company.records.id('chat', key)}`;
const project = (path: string) => (company: Company) =>
  `/auftraege/projekt/PRJ-${year(company)}-${path.replace('#', `AUF-${year(company)}-`)}`;

/** These regions are good news when they are empty: nothing holds the work up. */
const NOTHING_HOLDS_UP = ['Keine offenen Blocker', 'Keine zusätzlichen Voraussetzungen'];

/** These jobs hold photos and no other file, and the field worker's job page lists the two apart. */
const NO_JOB_DOCUMENTS = 'Noch keine Dokumente vorhanden';

export const COMPANY_SCREENS: readonly CompanyScreen[] = [
  {
    id: 'admin-start',
    captureWidths: [1920, 1280, 375],
    role: 'admin',
    route: '/dashboard',
    shows: ['Luft-Wasser-Wärmepumpen aufstellen und hydraulisch anbinden'],
  },
  {
    id: 'buero-start',
    captureWidths: [1920, 1280, 375],
    role: 'buero',
    route: '/dashboard',
    shows: ['Luft-Wasser-Wärmepumpen aufstellen und hydraulisch anbinden'],
  },
  {
    id: 'employee-start',
    captureWidths: [1920, 1280, 375],
    role: 'employee',
    route: '/dashboard',
    shows: ['Bäckerei & Konditorei Wiesner GmbH'],
  },
  { id: 'admin-aufgaben', role: 'admin', route: '/aufgaben', shows: ['Mehmet Yıldırım'] },
  {
    id: 'buero-aufgaben',
    role: 'buero',
    route: '/aufgaben',
    shows: ['Mehmet Yıldırım', 'Vorschlag für das Wissen des Betriebs: Regeln'],
  },
  {
    id: 'employee-aufgaben',
    role: 'employee',
    route: '/aufgaben',
    shows: ['Trinkwasserstränge Haus 3 erneuern'],
  },
  { id: 'admin-kalender', role: 'admin', route: '/kalender', shows: ['Trinkwasserstränge Haus 3 erneuern'] },
  {
    id: 'employee-kalender',
    role: 'employee',
    route: '/kalender',
    shows: ['Trinkwasserstränge Haus 3 erneuern'],
  },
  {
    id: 'dialog-auftrag-erstellen',
    role: 'admin',
    route: '/auftraege',
    dialog: WORK_OPENERS['work.create'],
    shows: ['Kunde und Ort', 'Auftrag anlegen'],
  },
  {
    id: 'admin-auftraege',
    role: 'admin',
    route: '/auftraege',
    shows: ['Lüftungsgerät der Werkstatthalle instand setzen'],
  },
  {
    id: 'employee-auftraege',
    role: 'employee',
    route: '/auftraege',
    shows: [
      'Umwälzpumpe im Heizungskeller tauschen',
      'Lüftungsgerät der Werkstatthalle instand setzen',
      'Heizkörper im Kinderzimmer versetzen',
    ],
  },
  {
    id: 'admin-auftrag',
    role: 'admin',
    route: '/auftraege/[jobNumber]',
    at: job('122'),
    shows: ['Geruchsverschluss tauschen'],
    empty: [
      ...NOTHING_HOLDS_UP,
      'Keine Abrechnungsgrundlage erfasst',
      'Noch keine Projektleitung',
      'Keine Qualifikationen verlangt',
    ],
  },
  {
    id: 'employee-auftrag',
    role: 'employee',
    route: '/auftraege/[jobNumber]',
    at: job('122'),
    shows: ['Geruchsverschluss tauschen'],
    empty: [...NOTHING_HOLDS_UP, NO_JOB_DOCUMENTS],
  },
  {
    id: 'admin-projekt',
    role: 'admin',
    route: '/auftraege/projekt/[projectNumber]',
    at: project('007'),
    shows: ['Trinkwasserstränge Haus 4 und 5 erneuern'],
    empty: [
      ...NOTHING_HOLDS_UP,
      'Keine Abrechnungsgrundlage erfasst',
      'Keine Qualifikationen geplant',
      'Noch keine Arbeitsnachweise erfasst',
      'Noch keine Änderung protokolliert',
    ],
  },
  {
    id: 'admin-projektauftrag',
    role: 'admin',
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]',
    at: project('007/#103'),
    shows: ['Strang 3 tauschen und spülen'],
    empty: [...NOTHING_HOLDS_UP, 'Keine Abrechnungsgrundlage erfasst', 'Keine Qualifikationen verlangt'],
  },
  {
    id: 'employee-projektauftrag',
    role: 'employee',
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]',
    at: project('007/#103'),
    shows: ['Strang 3 tauschen und spülen'],
    empty: [...NOTHING_HOLDS_UP, NO_JOB_DOCUMENTS],
  },
  {
    id: 'employee-projekt',
    role: 'employee',
    route: '/auftraege/projekt/[projectNumber]',
    at: project('007'),
    shows: [/AUF-\d{4}-103 · Trinkwasserstränge Haus 3 erneuern/],
    empty: [...NOTHING_HOLDS_UP, 'Noch keine Arbeitsnachweise erfasst'],
  },
  ...(['admin', 'buero'] as const).map((role) => ({
    id: `${role}-automationen`,
    role,
    route: '/automationen' as const,
    captureWidths: [1920, 1280, 375] as const,
    at: () => '/automationen?schritt=bereit',
    shows: ['Familie Musterbach', 'Seite 1 von 2'],
  })),
  { id: 'admin-anfragen', role: 'admin', route: '/anfragen', shows: ['Friederike Albrecht-Sommer'] },
  {
    id: 'buero-anfrage',
    role: 'buero',
    route: '/anfragen/[requestId]',
    at: ({ records }) => `/anfragen/${records.id('request', 'wasserfleck')}`,
    shows: ['Herr Pütz hat den Fleck heute früh entdeckt', 'Wasserfleck im Treppenhaus, Haus 6.png'],
  },
  {
    id: 'admin-angebote',
    role: 'admin',
    route: '/angebote',
    shows: ['Austausch der Umwälzpumpen und hydraulischer Abgleich'],
  },
  {
    id: 'buero-angebot-entwurf',
    role: 'buero',
    route: '/angebote/[offerId]',
    at: ({ records }) => `/angebote/${records.id('offer', 'entwurf')}`,
    shows: ['Luft-Wasser-Wärmepumpe 9 kW'],
  },
  {
    id: 'buero-angebot-positionen',
    role: 'buero',
    route: '/angebote/[offerId]',
    at: ({ records }) => `/angebote/${records.id('offer', 'entwurf')}`,
    shows: ['Luft-Wasser-Wärmepumpe 9 kW'],
    reveal: 'Alternativposition zu 2.1, Minderpreis 1.350,00 €. Nicht in der Summe.',
  },
  {
    id: 'admin-angebot-versendet',
    role: 'admin',
    route: '/angebote/[offerId]',
    at: ({ records }) => `/angebote/${records.id('offer', 'versendet')}`,
    shows: ['An Thorsten Kessler'],
  },
  {
    id: 'admin-leistungen',
    role: 'admin',
    route: '/angebote/leistungen',
    shows: ['Wartung Gas-Brennwertgerät bis 25 kW mit Messprotokoll'],
  },
  {
    id: 'admin-leistungspakete',
    role: 'admin',
    route: '/angebote/leistungspakete',
    shows: ['Austausch Gastherme gegen Brennwertgerät, Etagenwohnung'],
  },
  {
    id: 'admin-textbausteine',
    role: 'admin',
    route: '/angebote/textbausteine',
    shows: ['Bauseitige Leistungen'],
  },
  { id: 'admin-rechnungen', role: 'admin', route: '/rechnungen', shows: ['Familie Hartmann-Lindner'] },
  { id: 'buero-rechnungen', role: 'buero', route: '/rechnungen', shows: ['Familie Hartmann-Lindner'] },
  {
    id: 'buero-rechnung-entwurf',
    role: 'buero',
    route: '/rechnungen/[invoiceId]',
    at: ({ records }) => `/rechnungen/${records.id('invoice', 'entwurf')}`,
    shows: ['USt. 19 % auf 325,90 €'],
  },
  {
    id: 'admin-rechnung-gestellt',
    role: 'admin',
    route: '/rechnungen/[invoiceId]',
    at: ({ records }) => `/rechnungen/${records.id('invoice', 'gestellt')}`,
    shows: ['Per Post an Familie Hartmann-Lindner.', 'USt. 19 % auf 3.468,00 €'],
    empty: ['Noch keine Zahlung'],
  },
  {
    id: 'admin-rechnung-wartet',
    role: 'admin',
    route: '/rechnungen/[invoiceId]',
    at: ({ records }) => `/rechnungen/${records.id('invoice', 'wartet')}`,
    shows: ['Zur Freigabe vorgelegt', 'Kindertagesstätte Siebenschläferwiese'],
  },
  {
    id: 'admin-buchhaltung-monat',
    role: 'admin',
    route: '/rechnungen/buchhaltung/[monat]',
    at: () => '/rechnungen/buchhaltung/2025-11',
    state: 'loading',
    designState: 'laedt',
    shows: ['Kontrollsummen'],
  },
  {
    id: 'buero-buchhaltung-monat',
    role: 'buero',
    route: '/rechnungen/buchhaltung/[monat]',
    at: () => '/rechnungen/buchhaltung/2025-11',
    state: 'loading',
    designState: 'laedt',
    shows: ['Kontrollsummen'],
  },
  {
    id: 'admin-buchhaltung',
    role: 'admin',
    route: '/rechnungen/buchhaltung',
    prepare: withAccountingMonths,
    shows: ['Oktober 2025'],
  },
  {
    id: 'admin-eingang',
    role: 'admin',
    route: '/rechnungen/eingang',
    prepare: withIncomingInvoice,
    shows: [incomingFile],
  },
  {
    id: 'buero-eingang',
    role: 'buero',
    route: '/rechnungen/eingang',
    prepare: withIncomingInvoice,
    shows: [incomingFile],
  },
  {
    id: 'admin-eingangsrechnung',
    role: 'admin',
    route: '/rechnungen/eingang/[supplierInvoiceId]',
    at: () => '/rechnungen/eingang',
    prepare: withIncomingRecord,
    shows: ['Freigeben', 'Positionen', 'Verlauf'],
  },
  {
    id: 'buero-eingangsrechnung',
    role: 'buero',
    route: '/rechnungen/eingang/[supplierInvoiceId]',
    at: () => '/rechnungen/eingang',
    prepare: withIncomingRecord,
    shows: ['Freigeben', 'Positionen', 'Verlauf'],
  },
  {
    id: 'admin-offene-posten',
    role: 'admin',
    route: '/rechnungen/offene-posten',
    shows: ['Familie Hartmann-Lindner'],
  },
  {
    id: 'buero-buchhaltung',
    role: 'buero',
    route: '/rechnungen/buchhaltung',
    prepare: withAccountingMonths,
    shows: ['Oktober 2025'],
  },
  {
    id: 'buero-offene-posten',
    role: 'buero',
    route: '/rechnungen/offene-posten',
    shows: ['Familie Hartmann-Lindner'],
  },
  {
    id: 'admin-rechnungen-freigabe',
    role: 'admin',
    route: '/rechnungen/freigabe',
    shows: ['Jakob Brandstetter', 'Kindertagesstätte Siebenschläferwiese e. V.'],
  },
  {
    id: 'buero-abrechnung-auftrag',
    role: 'buero',
    route: '/auftraege/abrechnung/[targetType]/[targetId]',
    at: ({ records }) => `/auftraege/abrechnung/auftrag/${records.id('job', 'rohrbruch')}`,
    shows: ['Arbeitszeit · Tobias Engelhardt', 'Kugelhahn 28 mm mit Entleerung'],
    empty: ['Noch kein Abrechnungsschritt gespeichert'],
  },
  { id: 'admin-kunden', role: 'admin', route: '/kunden', shows: ['Autohaus Reinhold Fischer GmbH & Co. KG'] },
  {
    id: 'admin-kunde',
    role: 'admin',
    route: '/kunden/[clientId]',
    at: ({ records }) => `/kunden/${records.id('customer', 'sonnenhang')}`,
    shows: ['Beate Overmann'],
    empty: ['Keine Angebote', 'Noch keine Kontaktvorgaben hinterlegt'],
  },
  {
    id: 'admin-mitarbeiter',
    role: 'admin',
    route: '/mitarbeiter',
    shows: ['Jan-Philipp Hohenberger-Schuster'],
  },
  {
    id: 'admin-mitarbeiterin',
    role: 'admin',
    route: '/mitarbeiter/[userId]',
    at: ({ records }) => `/mitarbeiter/${records.id('user', 'aleksandra')}`,
    shows: ['K-006'],
    empty: [
      'Keine Krankmeldungen erfasst',
      // Aleksandra has worked here for years.
      'Noch kein Einarbeitungsplan',
      'Keine geschützten Personalunterlagen vorhanden',
      'Noch keine Dokumente vorhanden',
    ],
  },
  { id: 'admin-zeiterfassung', role: 'admin', route: '/zeiterfassung', shows: ['Davon Arbeit'] },
  {
    id: 'buero-zeiterfassung-antraege',
    role: 'buero',
    route: '/zeiterfassung',
    at: () => '/zeiterfassung?tab=approvals',
    shows: ['Mehmet Yıldırım', 'Tobias Engelhardt', 'Aleksandra Wojciechowska', 'Alle genehmigen'],
  },
  {
    id: 'employee-zeiterfassung',
    role: 'employee',
    route: '/zeiterfassung',
    shows: ['Du arbeitest gerade.'],
  },
  {
    id: 'employee-zeiterfassung-verlauf',
    role: 'employee',
    route: '/zeiterfassung',
    at: () => '/zeiterfassung?tab=history',
    shows: ['Trinkwasserstränge Haus 3 erneuern', 'Material aus dem Lager geholt'],
  },
  {
    id: 'admin-zeitkonto',
    role: 'admin',
    route: '/zeiterfassung/zeitkonto',
    prepare: withMonth,
    shows: ['Übernahme aus der bisherigen Stundenliste'],
  },
  {
    id: 'employee-zeitkonto',
    role: 'employee',
    route: '/zeiterfassung/zeitkonto',
    prepare: withMonth,
    shows: ['Übernahme aus der bisherigen Stundenliste'],
  },
  {
    id: 'admin-perioden',
    role: 'admin',
    route: '/zeiterfassung/perioden',
    prepare: withMonth,
    shows: ['Vorbereitet'],
  },
  {
    id: 'admin-periode',
    role: 'admin',
    route: '/zeiterfassung/perioden/[periodId]',
    // The month has no address before the page prepared it, so the list opens first.
    at: () => '/zeiterfassung/perioden',
    prepare: async (page, world) => {
      await withMonth(page, world);
      await periodOpenLinks(page.getByRole('main')).click();
      await page.waitForURL(/\/zeiterfassung\/perioden\/[0-9a-f-]{36}$/);
    },
    shows: ['Aleksandra Wojciechowska'],
  },
  {
    id: 'admin-zeiterfassung-einstellungen',
    role: 'admin',
    route: '/zeiterfassung/einstellungen',
    shows: ['Gilt heute'],
  },
  {
    id: 'buero-zeiterfassung-einstellungen',
    role: 'buero',
    route: '/zeiterfassung/einstellungen',
    shows: ['Aleksandra Wojciechowska'],
  },
  {
    id: 'admin-ki-auftrag',
    role: 'admin',
    route: '/auftraege/[jobNumber]',
    at: job('122'),
    dialog: {
      trigger: async ({ page }) => page.getByRole('button', { name: KI_REPLAY.panelButton, exact: true }),
      layer: kiPanel,
    },
    shows: [KI_REPLAY.panelTask],
    check: checkKiStart,
  },
  {
    id: 'buero-ki',
    role: 'buero',
    route: '/ki',
    at: chat('buero'),
    shows: ['Ist die Trinkwasserprobe in der Praxis Vollmer schon genommen?'],
  },
  ...(['admin', 'buero', 'employee'] as const).map(
    (role): CompanyScreen => ({
      id: role + '-ki-start',
      role,
      route: '/ki',
      shows: [/^Guten (Morgen|Tag|Abend)\b/],
      check: async (page, { width }) => {
        await checkKiStart(page);
        if (width === 375) await expectKiHistory(page, role);
      },
    }),
  ),
  ...(['admin', 'buero', 'employee'] as const).map(
    (role): CompanyScreen => ({
      id: role + '-ki-start-laedt',
      role,
      route: '/ki',
      state: 'loading',
      designState: 'laedt',
      // The greeting needs no read, so it stands while the chats and cards load.
      shows: [/^Guten (Morgen|Tag|Abend)\b/],
    }),
  ),
  {
    id: 'employee-ki-start-leer',
    role: 'employee',
    member: 'mehmet',
    route: '/ki',
    shows: [/^Guten (Morgen|Tag|Abend)\b/],
    check: checkKiStart,
    // Mehmet has not asked WerkFlow KI anything yet.
    empty: ['Noch keine Chats'],
    designState: 'leer',
  },
  {
    id: 'employee-ki-chat-laedt',
    role: 'employee',
    member: 'tobias',
    route: '/ki',
    at: chat('laeuft'),
    prepare: withRunningAnswer,
    shows: ['Was steht im Auftrag für Haus 4 und 5 noch aus?'],
    running: /Liest Auftrag AUF-\d{4}-104/,
    designState: 'laedt',
  },
  {
    id: 'admin-ki',
    role: 'admin',
    route: '/ki',
    at: chat('tag'),
    shows: ['Wann willst du beim Elektriker nachfragen?'],
  },
  {
    id: 'admin-ki-freigabe',
    role: 'admin',
    route: '/ki',
    at: chat('freigabe'),
    // The waiting card stands inline with its note to check the caller's number.
    shows: [KI_FIELD_CHECK_NOTES.phone],
  },
  {
    id: 'admin-ki-fehler',
    role: 'admin',
    route: '/ki',
    at: chat('fehler'),
    designState: 'fehler',
    shows: [
      'Wie ist unsere Auslastung im nächsten Monat',
      'Die Antwort konnte nicht fertig werden',
      'Erneut senden',
      'Die Verbindung zu WerkFlow KI ist abgebrochen. Deine Frage ist gespeichert, und es wurde nichts angelegt.',
    ],
  },
  {
    id: 'employee-ki',
    role: 'employee',
    route: '/ki',
    at: chat('feld'),
    shows: ['Wer ist vor Ort mein Ansprechpartner?'],
  },
  { id: 'admin-ki-gedaechtnis', role: 'admin', route: '/ki/gedaechtnis', shows: ['Montags vor 8 Uhr'] },
  {
    id: 'buero-ki-gedaechtnis',
    role: 'buero',
    route: '/ki/gedaechtnis',
    shows: ['Rückrufe lege ich mir auf den Nachmittag.'],
  },
  { id: 'employee-ki-gedaechtnis', role: 'employee', route: '/ki/gedaechtnis', shows: ['Kälteschein'] },
  {
    id: 'admin-ki-wissen',
    role: 'admin',
    route: '/einstellungen/organisation/ki-wissen',
    shows: ['Bei Gasthermen immer zuerst die Abgasmessung machen.'],
  },
  {
    id: 'admin-dokumente',
    role: 'admin',
    route: '/dokumente',
    shows: ['Rahmenvertrag Wohnungsbaugenossenschaft Sonnenhang.pdf'],
  },
  {
    id: 'admin-qualifikationen',
    role: 'admin',
    route: '/qualifikationen',
    shows: ['Arbeiten an Gasinstallationen nach TRGI'],
    // The owner is on no team.
    empty: ['Kein Team'],
  },
  {
    id: 'admin-mitarbeiter-qualifikationen',
    role: 'admin',
    route: '/mitarbeiter',
    prepare: (page) => page.getByRole('main').getByRole('tab', { name: 'Qualifikationen' }).click(),
    shows: ['Trinkwasserhygiene, Probenahme an Entnahmestellen'],
  },
  {
    id: 'employee-qualifikationen',
    role: 'employee',
    route: '/qualifikationen',
    shows: ['Kundendienst', 'Sachkunde Kältemittel, Kategorie I', 'Noch nicht gültig'],
  },
  {
    id: 'admin-meldungen',
    role: 'admin',
    route: '/meldungen',
    shows: ['Zwischensumme je Titel', 'Der Kalender zeigt beim Drucken', 'Noch keine Antwort'],
  },
  {
    id: 'employee-meldungen',
    role: 'employee',
    route: '/meldungen',
    shows: ['Beim Aufmaß springt die Seite', 'Pausen werden jetzt auch ohne Netz gespeichert', 'Erledigt'],
  },
  {
    id: 'admin-arbeitsvorlagen',
    role: 'admin',
    route: '/arbeitsvorlagen',
    shows: ['Wartung Gas-Brennwertgerät'],
  },
  {
    id: 'admin-kennzahlen',
    role: 'admin',
    route: '/kennzahlen',
    // The finished jobs of a past week, and how many of them have a report.
    shows: [/^1 von 2$/, /^2 von 2$/],
  },
  {
    id: 'buero-uebergabe-auftrag',
    role: 'buero',
    route: '/auftraege/uebergaben/[targetType]/[targetId]',
    at: ({ records }) => `/auftraege/uebergaben/auftrag/${records.id('job', 'oelheizung')}`,
    shows: ['Wartung Ölheizung'],
  },
  {
    id: 'buero-uebergabe-projekt',
    role: 'buero',
    route: '/auftraege/uebergaben/[targetType]/[targetId]',
    at: ({ records }) => `/auftraege/uebergaben/projekt/${records.id('project', 'waschraum')}`,
    shows: ['Abnahme Kinderwaschraum'],
  },
  {
    id: 'admin-auftrag-uebergabe',
    role: 'admin',
    route: '/auftraege/[jobNumber]/uebergabe',
    at: (company) => `${job('125')(company)}/uebergabe`,
    shows: ['Notdienst Rohrbruch'],
  },
  {
    id: 'admin-projekt-uebergabe',
    role: 'admin',
    route: '/auftraege/projekt/[projectNumber]/uebergabe',
    at: project('004/uebergabe'),
    shows: ['Abnahme Kinderwaschraum'],
  },
  {
    id: 'admin-projektauftrag-uebergabe',
    role: 'admin',
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe',
    at: project('004/#098/uebergabe'),
    shows: ['Waschrinnen angeschlossen'],
  },
  {
    id: 'admin-servicefaelle',
    role: 'admin',
    route: '/service/faelle',
    shows: ['Lüftungsgerät läuft laut und schaltet ab'],
  },
  {
    id: 'buero-servicefall',
    role: 'buero',
    route: '/service/faelle/[caseNumber]',
    at: ({ records }) => `/service/faelle/${records.id('case number', 'lueftung')}`,
    shows: ['Seit Montag brummt die Lüftung in der Halle', 'Ersatzteilblatt Ventilatorlager LW 4000.pdf'],
    // The repair waits for its part, and the case stands for itself.
    empty: ['Noch kein Arbeitsnachweis verknüpft', 'Noch keine verwandten Servicefälle'],
  },
  {
    id: 'admin-anlagen',
    role: 'admin',
    route: '/service/anlagen',
    shows: ['Wärmepumpenkaskade auf dem Dach, Haus 3 bis 7'],
  },
  {
    id: 'admin-anlage',
    role: 'admin',
    route: '/service/anlagen/[equipmentNumber]',
    at: ({ records }) => `/service/anlagen/${records.id('equipment number', 'therme')}`,
    shows: ['TB19-2291-0047', 'Abgasprotokoll der letzten Wartung.pdf'],
  },
  {
    id: 'admin-wartung',
    role: 'admin',
    route: '/service/wartung',
    captureWidths: [1920, 1280, 375],
    shows: ['Lüftungsgerät Werkstatthalle'],
  },
  {
    id: 'admin-wartung-plaene',
    role: 'admin',
    route: '/service/wartung',
    captureWidths: [1920, 1280, 375],
    prepare: (page) => maintenanceTab(page, 'plans').click(),
    shows: ['Jährliche Wartung Wärmeerzeuger', 'Lüftungsgerät Werkstatthalle'],
  },
  {
    id: 'admin-wartung-vertraege',
    role: 'admin',
    route: '/service/wartung',
    captureWidths: [1920, 1280, 375],
    prepare: (page) => maintenanceTab(page, 'coverages').click(),
    shows: ['W-0187'],
  },
  {
    id: 'admin-wartung-abrechnung',
    role: 'admin',
    route: '/service/wartung',
    captureWidths: [1920, 1280, 375],
    prepare: (page) => maintenanceTab(page, 'billing').click(),
    shows: ['In Sykasoft abgerechnet'],
  },
  {
    id: 'admin-wartungsvertrag',
    role: 'admin',
    route: '/service/wartung/vertraege/[coverageNumber]',
    at: ({ records }) => `/service/wartung/vertraege/${records.id('coverage number', 'nowak')}`,
    shows: ['Termin immer vormittags.'],
    empty: ['Noch keine Dokumente vorhanden'],
  },
  {
    id: 'admin-bereitschaft',
    role: 'admin',
    route: '/service/bereitschaft',
    shows: ['Notdienst', 'Mehmet Yıldırım'],
  },
  {
    id: 'admin-inventar',
    role: 'admin',
    route: '/inventar',
    shows: ['Hocheffizienzpumpe 25/6, Baulänge 180 mm'],
  },
  {
    id: 'admin-inventar-lager',
    role: 'admin',
    route: '/inventar',
    at: () => '/inventar?tab=locations',
    shows: ['Bus 2 (Kundendienst und Notdienst)'],
  },
  {
    id: 'admin-inventar-geplant',
    role: 'admin',
    route: '/inventar',
    at: () => '/inventar?tab=planned',
    shows: ['Thermostatventil 15 mm, voreinstellbar'],
  },
  {
    id: 'admin-inventar-bewegungen',
    role: 'admin',
    route: '/inventar',
    at: () => '/inventar?tab=movements',
    shows: ['Kugelhahn 28 mm mit Entleerung'],
  },
  {
    id: 'admin-inventar-bestellungen',
    role: 'admin',
    route: '/inventar',
    at: () => '/inventar?tab=orders',
    shows: ['GM-20418'],
  },
  {
    id: 'employee-inventar',
    role: 'employee',
    route: '/inventar',
    at: () => '/inventar?tab=orders',
    shows: ['Bus 1 (Kim und Mehmet)'],
    check: async (page, { width }) => {
      if (width === 375) await expect(inventoryPageHeading(page)).toBeVisible();
    },
  },
  {
    id: 'buero-zaehlung',
    role: 'buero',
    route: '/inventar/zaehlung/[countId]',
    at: ({ records }) => `/inventar/zaehlung/${records.id('count', 'lager')}`,
    shows: ['Edelstahlrohr 28 mm, Stange 6 m'],
  },
  {
    id: 'buero-bestellung',
    role: 'buero',
    route: '/inventar/bestellungen/[orderId]',
    at: ({ records }) => `/inventar/bestellungen/${records.id('order', 'ventile')}`,
    shows: ['Thermostatventil 15 mm, voreinstellbar'],
  },
  {
    id: 'buero-warenkorb',
    role: 'buero',
    route: '/inventar/warenkoerbe/[basketId]',
    at: ({ records }) => `/inventar/warenkoerbe/${records.id('basket', 'lager')}`,
    shows: ['Wandmontageplatte für Vorwandelement, verzinkt'],
  },
  { id: 'admin-profil', role: 'admin', route: '/einstellungen/profil', holds: ['Karla'] },
  { id: 'employee-profil', role: 'employee', route: '/einstellungen/profil', holds: ['Kim'] },
  {
    id: 'admin-einstellungen-sicherheit',
    role: 'admin',
    route: '/einstellungen/konto-sicherheit',
    shows: [/ki-admin-/],
  },
  {
    id: 'employee-einstellungen-sicherheit',
    role: 'employee',
    route: '/einstellungen/konto-sicherheit',
    shows: [/ki-employee-/],
  },
  {
    id: 'admin-einstellungen-organisation',
    role: 'admin',
    route: '/einstellungen/organisation',
    holds: ['Golden Test SHK Kirsch & Kirsch Wasser und Wärme'],
  },
  {
    id: 'admin-einstellungen-dokumente',
    role: 'admin',
    route: '/einstellungen/dokumente',
    holds: ['Kirsch & Kirsch Wasser und Wärme GmbH'],
  },
  {
    id: 'admin-einstellungen-rechnungen',
    role: 'admin',
    route: '/einstellungen/rechnungen',
    // 001 was delivered, 002 awaits delivery, 003 was cancelled and 004 is its cancellation.
    shows: [/RE-\d{4}-005/],
  },
  {
    id: 'admin-einstellungen-zeiterfassung',
    role: 'admin',
    route: '/einstellungen/zeiterfassung',
    shows: ['Betriebsversammlung'],
  },
  {
    id: 'admin-einstellungen-mitarbeiter',
    role: 'admin',
    route: '/einstellungen/mitarbeiter',
    shows: ['Neu im Kundendienst', /Vertreten durch Konrad Kirsch/],
    // Only the leave approval and the work reports have a substitute.
    empty: ['Keine Vertretung eingetragen'],
  },
  {
    id: 'employee-einstellungen-mitarbeiter',
    role: 'employee',
    route: '/einstellungen/mitarbeiter',
    shows: [/Vertretung für Karla Kirsch/],
  },
  {
    id: 'admin-einstellungen-auftraege',
    role: 'admin',
    route: '/einstellungen/auftraege-projekte',
    shows: ['Golden Test SHK Kirsch & Kirsch Wasser und Wärme'],
  },
  {
    id: 'employee-einstellungen-auftraege',
    role: 'employee',
    route: '/einstellungen/auftraege-projekte',
    shows: ['Golden Test SHK Kirsch & Kirsch Wasser und Wärme'],
  },
  // Nordrohr has a login and Westrohr has none.
  {
    id: 'admin-einstellungen-grosshaendler',
    role: 'admin',
    route: '/einstellungen/grosshaendler',
    shows: [/Großhandel Nordrohr\s*Zugang eingerichtet/, /Großhandel Westrohr\s*Nicht eingerichtet/],
    holds: ['sonnenberg', '40711'],
  },
  {
    id: 'buero-einstellungen-grosshaendler',
    role: 'buero',
    route: '/einstellungen/grosshaendler',
    shows: [
      /Großhandel Nordrohr\s*Zugang eingerichtet: ja/,
      /Großhandel Westrohr\s*Zugang eingerichtet: nein/,
    ],
  },
  {
    id: 'admin-einstellungen-datenexport',
    role: 'admin',
    route: '/einstellungen/datenexport',
    shows: ['Bereit bis'],
  },
  {
    id: 'admin-einstellungen-abonnement',
    role: 'admin',
    route: '/einstellungen/abonnement-abrechnung',
    shows: [/Dein WerkFlow-Abo\s*Aktiv/, /Nr\. MUSTER-\w+-0011/],
    // Tests have no Stripe key, so the page answers without a request (`resolveStripeGateway`).
    failed: /Nächste Zahlung konnte nicht geladen werden/,
  },
  {
    id: 'support-meldungen',
    role: 'support',
    route: '/support',
    shows: ['Der Kalender zeigt beim Drucken nur vier Mitarbeitende.'],
  },
  {
    id: 'support-meldung',
    role: 'support',
    route: '/support/meldungen/[reportId]',
    at: ({ records }) => `/support/meldungen/${records.id('report', 'kim')}`,
    shows: ['Beim Aufmaß springt die Seite nach dem Speichern wieder ganz nach oben.'],
  },
  {
    id: 'support-aufnehmen',
    role: 'support',
    route: '/support/aufnehmen',
    at: ({ records }) => `/support/aufnehmen?organisation=${records.id('organization', 'company')}`,
    shows: ['Golden Test SHK Kirsch & Kirsch Wasser und Wärme'],
  },
];

const NO_OPTIONS = 'The section has no options yet, so it holds nothing a company could fill.';
const NO_COMPANY =
  'The visitor has no company yet. The group `audit:visual:acceptance:standalone` opens the screen with its own session.';

/** The inventoried screens no company can fill, each with its reason. */
export const SCREENS_WITHOUT_DATA: Readonly<Partial<Record<CompanyRoute, string>>> = {
  '/automationen/[caseId]': 'The set `automationen-2026-12-25` opens a case in every state.',
  '/einstellungen/dashboard': NO_OPTIONS,
  '/einstellungen/kalender': NO_OPTIONS,
  '/einstellungen/kunden': NO_OPTIONS,
  '/einstellungen/buchhaltung':
    'The accountant mapping of the company stands for its month list and holds no accounts. The accounting settings contract supplies a version with accounts.',
  '/login': NO_COMPANY,
  '/signup': NO_COMPANY,
  '/forgot-password': NO_COMPANY,
  '/reset-password': NO_COMPANY,
  '/verify': NO_COMPANY,
  '/invite-error': NO_COMPANY,
  '/auth/unavailable': NO_COMPANY,
  '/offline': NO_COMPANY,
  'not-found': NO_COMPANY,
  '/fotos':
    'Its visitor is a customer without an account. The capture set `automationen-2026-12-25` opens every step behind a link.',
  '/fotos/datenschutz':
    'It is a fixed text; only the business above it comes from a link, which the company does not hold.',
  '/onboarding/start': NO_COMPANY,
  '/onboarding/join-organization': NO_COMPANY,
  '/onboarding/create-organization': NO_COMPANY,
  '/onboarding/meine-aufgaben':
    'Its visitor may not enter the company yet. The group `audit:visual:acceptance:standalone` opens it for a new member with an open task.',
  '/upgrade': NO_COMPANY,
  '/upgrade/abgebrochen': NO_COMPANY,
};

const savedRecords = z.record(z.string(), z.string());

/**
 * Seeds the company of this run on the first call, then hands `open` the account that opens the screen: a member
 * the seed added, else the role's founding member.
 */
export async function asScreenAccount(
  world: TestWorld,
  screen: CompanyScreen,
  founder: TestUser,
  open: (user: TestUser) => Promise<void>,
): Promise<void> {
  const { records } = await companyFor(world);
  await open(screen.member ? memberAccount(world, records, screen.member) : founder);
}

/** The company of this run, seeded on the first call. */
async function companyFor(world: TestWorld): Promise<Company> {
  const saved = await surfaceFixture(world, 'company.records', async () => {
    const records = new CompanyRecords();
    await seedCompany(world, records);
    return JSON.stringify(records);
  });
  return { today: testBusinessDate(), records: new CompanyRecords(savedRecords.parse(JSON.parse(saved))) };
}

/** Opens the screen on a page its person is signed in to, and proves that it shows the company's data. */
export async function openCompanyScreen(
  page: Page,
  world: TestWorld,
  screen: CompanyScreen,
  width: number,
): Promise<Locator> {
  const company = await companyFor(world);
  const route = screen.at?.(company) ?? screen.route;
  await openSurface(page, { route });
  await screen.prepare?.(page, world);
  let scope = page.getByRole('main').locator('[data-page-body]');
  if (screen.dialog) {
    const context = { page, world, role: screen.role, businessDate: company.today, route };
    const { layer } = await openLayerAt(context, screen.dialog, width, {
      fresh: false,
      beforeOpen: () => settleShell(page, shellSettlePlan('dialog').beforeOpen),
    });
    scope = layer;
  }
  // A page's data may stand beside its body, such as the KI page's column of chats on a desktop.
  await expectData(screen.dialog ? scope : page.getByRole('main'), screen);
  return scope;
}

/** The screen shows the company's data, and no region is empty but the ones the screen names. */
/** The screen shows its own data, and no region but the ones it names stays empty. */
export async function expectData(
  scope: Locator,
  { shows = [], holds = [], empty = [] }: CompanyScreen,
): Promise<void> {
  for (const text of shows)
    await expect(scope.getByText(text).filter({ visible: true }).first(), `shows „${text}“`).toBeVisible();
  const fields = scope.locator('input, textarea').filter({ visible: true });
  for (const value of holds)
    await expect
      .poll(() => fields.evaluateAll((all) => all.map((field) => ('value' in field ? field.value : ''))), {
        message: `a field holds „${value}“`,
      })
      .toContain(value);
  let regions = scope.locator('[data-slot="empty-state"]').filter({ visible: true });
  for (const title of empty) {
    await expect(regions.filter({ hasText: title }), `„${title}“ is still empty`).not.toHaveCount(0);
    regions = regions.filter({ hasNotText: title });
  }
  await expect(regions, 'no other region of the screen is empty').toHaveCount(0);
}
