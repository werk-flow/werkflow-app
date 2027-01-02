import { formatPeriod } from '../../../lib/time-accounts/presentation';
import { expect, type Page } from '@playwright/test';
import type { InventoriedRoute } from '../../../lib/testing/selection/mobile-route-inventory';
import type { StandaloneRoute } from '../../../lib/testing/selection/standalone-route-inventory';
import { formatRefusalDate } from '../../../lib/calendar/messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { getSettingsRoute } from '../../../lib/settings/sections';
import { ROLE_NAMES } from '../../../lib/ui/nav-names';
import {
  CALENDAR_PAGE_TITLE,
  calendarStepButton,
  mondayOf,
  plantafel,
  shiftIsoDate,
} from '../../golden/support/plantafel';
import { DOCUMENT_LIBRARY_TITLE } from '../../golden/support/steps/documents';
import { SERVICE_AREA_HEADER } from '../../golden/support/steps/service-area';
import {
  periodPreparationButton,
  submitPeriodMonth,
  periodOpenLinks,
  TIME_AREA_HEADER,
} from '../../golden/support/steps/time-area';
import { ownedBerlinWeekAtOffset } from '../../golden/support/date-ownership';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { prepareMaintenanceContract } from './maintenance-contract-fixture';
import { AUDIT_BASKET_TITLE, AUDIT_ORDER_TITLE } from './order-fixtures';
import { AUDIT_INCOMING_SUPPLIER } from './incoming-pdf';
import { detailDestination } from './surface-routes';
import { prepareVisualCalendarWeek, VISUAL_NAMES, type VisualDetails } from './visual-fixtures';

// The page families of the visual references (tests/audit/visual/references.spec.ts):
// one reference per family, desktop and phone, each in light and dark mode. An app family's
// reference shows its page alone; the shell around it has its own few (`SHELL_REFERENCES`).
// A family stands for the inventory routes that render its page (`covers`);
// lib/testing/selection/visual-families.test.ts fails when a route of the
// inventories has no family or a family lacks one of its references.
// docs/technical/standards-audit.md owns the acceptance and update rules.

/** Seeds the populated calendar week once per world and returns its address. */
async function visualCalendarRoute(world: TestWorld): Promise<string> {
  // The member records start on the run day, so the week belongs to it: the first whole week on or after +165.
  const monday = ownedBerlinWeekAtOffset('visual-references', 165);
  await prepareVisualCalendarWeek(world, monday);
  return `/kalender?date=${monday}`;
}
/**
 * Steps a calendar that opens on today's week, as the office start's does, one week on: a week
 * without today's mark, every day of it inside the member records, which start on the run day,
 * and no visual fixture planned in it. The server opened its own today's week.
 */
export async function stepCalendarToNextWeek(page: Page): Promise<void> {
  const monday = shiftIsoDate(mondayOf(getBusinessTodayIso()), 7);
  await calendarStepButton(page, 'next').click();
  // The desktop board names each column by its date; the phone list labels each day.
  await expect(
    plantafel(page)
      .locator(`[data-board-column="${monday}"], [aria-label="Mo ${formatRefusalDate(monday)}"]`)
      .first(),
  ).toBeVisible();
}
/** The billing review of the visual job, which holds no order: its empty state. */
async function visualBillingRoute(world: TestWorld): Promise<string> {
  const { data } = await createAdminClient()
    .from('jobs')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('job_number', VISUAL_NAMES.jobNumber)
    .single();
  if (!data) throw new Error('The visual job is missing.');
  return `/auftraege/abrechnung/auftrag/${data.id}`;
}
/** A fixed month for the prepared period: before the seeded entry dates, so its result is constant. */
const PERIOD_MONTH = '2026-03';

export type AppFamily = {
  /** Reference file prefix. */
  id: string;
  role: 'admin' | 'employee';
  /** The inventory routes whose page this family's reference shows. */
  covers: readonly InventoriedRoute[];
  /** The address, or a preparation that returns it. */
  route: (details: VisualDetails, page: Page, world: TestWorld) => string | Promise<string>;
  /** The page's level-one heading, so an error page never becomes a reference. A pattern where it names a year. */
  heading: string | RegExp;
  /** The record's own heading below an area heading. */
  title?: string;
  /** Visible body text that proves the region loaded successfully. */
  readyText?: RegExp;
  /**
   * The calendar of the populated week: its preparation plans the visual jobs,
   * so it runs after every other family (`APP_FAMILY_RUN_ORDER`), and its
   * references also replace the week's range, week number and day numbers.
   */
  calendarWeek?: true;
  /**
   * A calendar that opens on today's week, as on the office start: the capture steps it to the
   * next week (`stepCalendarToNextWeek`) and replaces that week's labels as `calendarWeek` does.
   * It plans nothing, so the family keeps its place in the run order.
   */
  embeddedCalendar?: true;
};

export type StandaloneFamily = {
  id: string;
  screen: StandaloneRoute;
  /** The screen's StandaloneTitle. */
  heading: string;
};

const fixed = (route: string) => (): string => route;

/** Prepares the period of the fixed month once per world and returns its address. */
async function visualPeriodRoute(page: Page): Promise<string> {
  await page.goto('/zeiterfassung/perioden');
  const content = page.getByRole('main').locator('[data-page-body]');
  await expect(periodPreparationButton(page)).toBeVisible();
  const open = periodOpenLinks(content);
  if ((await open.count()) === 0) {
    await submitPeriodMonth(page, PERIOD_MONTH);
    await expect(page).toHaveURL(/\/zeiterfassung\/perioden\/[0-9a-f-]{36}$/);
    return new URL(page.url()).pathname;
  }
  await expect(open).toHaveCount(1);
  const route = await open.getAttribute('href');
  if (!route) throw new Error('The prepared period exposes no detail route.');
  return route;
}

const SETTINGS_SECTIONS = [
  'profil',
  'organisation',
  'zeiterfassung',
  'kunden',
  'dashboard',
  'kalender',
  'konto-sicherheit',
  'abonnement-abrechnung',
  'mitarbeiter',
  'auftraege-projekte',
  'buchhaltung',
  'datenexport',
  'dokumente',
  'rechnungen',
  'grosshaendler',
] as const;

export const APP_FAMILIES: readonly AppFamily[] = [
  {
    id: 'dashboard',
    role: 'admin',
    covers: ['/dashboard'],
    route: fixed('/dashboard'),
    heading: /^Start: Guten (Morgen|Tag|Abend)/,
    embeddedCalendar: true,
  },
  { id: 'aufgaben', role: 'admin', covers: ['/aufgaben'], route: fixed('/aufgaben'), heading: 'Aufgaben' },
  { id: 'auftraege', role: 'admin', covers: ['/auftraege'], route: fixed('/auftraege'), heading: 'Aufträge' },
  {
    id: 'auftrag',
    role: 'admin',
    // The project-scoped job detail renders the same page.
    covers: ['/auftraege/[jobNumber]', '/auftraege/projekt/[projectNumber]/[jobNumber]'],
    route: fixed(`/auftraege/${VISUAL_NAMES.jobNumber}`),
    heading: VISUAL_NAMES.job,
  },
  {
    id: 'uebergabe',
    role: 'admin',
    // Every handover route renders WorkHandoverPage for its job or project.
    covers: [
      '/auftraege/[jobNumber]/uebergabe',
      '/auftraege/projekt/[projectNumber]/uebergabe',
      '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe',
      '/auftraege/uebergaben/[targetType]/[targetId]',
    ],
    route: fixed(`/auftraege/${VISUAL_NAMES.jobNumber}/uebergabe`),
    heading: VISUAL_NAMES.job,
  },
  {
    id: 'abrechnung',
    role: 'admin',
    covers: ['/auftraege/abrechnung/[targetType]/[targetId]'],
    route: (_details, _page, world) => visualBillingRoute(world),
    heading: VISUAL_NAMES.job,
  },
  {
    id: 'projekt',
    role: 'admin',
    covers: ['/auftraege/projekt/[projectNumber]'],
    route: fixed(`/auftraege/projekt/${VISUAL_NAMES.projectNumber}`),
    heading: VISUAL_NAMES.project,
  },
  { id: 'kunden', role: 'admin', covers: ['/kunden'], route: fixed('/kunden'), heading: 'Kunden' },
  {
    id: 'kunde',
    role: 'admin',
    covers: ['/kunden/[clientId]'],
    route: (details) => `/kunden/${details.familyClientId}`,
    heading: VISUAL_NAMES.family,
  },
  { id: 'anfragen', role: 'admin', covers: ['/anfragen'], route: fixed('/anfragen'), heading: 'Anfragen' },
  {
    id: 'anfrage',
    role: 'admin',
    covers: ['/anfragen/[requestId]'],
    route: (details) => `/anfragen/${details.requestId}`,
    heading: VISUAL_NAMES.request,
  },
  {
    id: 'dokumente',
    role: 'admin',
    covers: ['/dokumente'],
    route: fixed('/dokumente'),
    heading: DOCUMENT_LIBRARY_TITLE,
  },
  { id: 'inventar', role: 'admin', covers: ['/inventar'], route: fixed('/inventar'), heading: 'Inventar' },
  {
    id: 'zaehlung',
    role: 'admin',
    covers: ['/inventar/zaehlung/[countId]'],
    route: async (_details, page, world) =>
      (await detailDestination('/inventar/zaehlung/[countId]', page, world, '')).route,
    heading: 'Zählung: Hauptlager',
  },
  {
    id: 'bestellung',
    role: 'admin',
    covers: ['/inventar/bestellungen/[orderId]'],
    route: async (_details, page, world) =>
      (await detailDestination('/inventar/bestellungen/[orderId]', page, world, '')).route,
    heading: AUDIT_ORDER_TITLE,
  },
  {
    id: 'warenkorb',
    role: 'admin',
    covers: ['/inventar/warenkoerbe/[basketId]'],
    route: async (_details, page, world) =>
      (await detailDestination('/inventar/warenkoerbe/[basketId]', page, world, '')).route,
    heading: AUDIT_BASKET_TITLE,
  },
  {
    id: 'angebote',
    role: 'admin',
    covers: ['/angebote'],
    route: fixed('/angebote'),
    heading: 'Angebote',
  },
  {
    id: 'angebot',
    role: 'admin',
    covers: ['/angebote/[offerId]'],
    route: (details) => `/angebote/${details.offerId}`,
    heading: VISUAL_NAMES.offer,
  },
  {
    id: 'rechnungen',
    role: 'admin',
    covers: ['/rechnungen'],
    route: fixed('/rechnungen'),
    heading: 'Rechnungen',
  },
  {
    id: 'rechnung',
    role: 'admin',
    covers: ['/rechnungen/[invoiceId]'],
    route: (details) => `/rechnungen/${details.invoiceId}`,
    heading: 'Rechnungsentwurf',
  },
  {
    id: 'rechnungen-freigabe',
    role: 'admin',
    covers: ['/rechnungen/freigabe'],
    route: fixed('/rechnungen/freigabe'),
    heading: 'Freigabe',
    readyText: /^(Keine Rechnung wartet auf Freigabe|Unauffällig)$/,
  },
  {
    id: 'rechnungen-eingang',
    role: 'admin',
    covers: ['/rechnungen/eingang'],
    route: fixed('/rechnungen/eingang'),
    heading: 'Rechnungen',
  },
  {
    id: 'rechnungen-buchhaltung-monat',
    role: 'admin',
    covers: ['/rechnungen/buchhaltung/[monat]'],
    route: fixed('/rechnungen/buchhaltung/2025-11'),
    heading: 'November 2025',
    readyText: /^In diesem Monat gibt es nichts zu übergeben\.$/,
  },
  {
    id: 'rechnungen-buchhaltung',
    role: 'admin',
    covers: ['/rechnungen/buchhaltung'],
    route: fixed('/rechnungen/buchhaltung'),
    heading: 'Rechnungen',
    readyText: /^Noch keine Konten eingetragen$/,
  },
  {
    id: 'rechnungen-offene-posten',
    role: 'admin',
    covers: ['/rechnungen/offene-posten'],
    route: fixed('/rechnungen/offene-posten'),
    heading: 'Rechnungen',
  },
  {
    id: 'angebote-leistungen',
    role: 'admin',
    covers: ['/angebote/leistungen'],
    route: fixed('/angebote/leistungen'),
    heading: 'Leistungen',
  },
  {
    id: 'angebote-leistungspakete',
    role: 'admin',
    covers: ['/angebote/leistungspakete'],
    route: fixed('/angebote/leistungspakete'),
    heading: 'Leistungspakete',
  },
  {
    id: 'angebote-textbausteine',
    role: 'admin',
    covers: ['/angebote/textbausteine'],
    route: fixed('/angebote/textbausteine'),
    heading: 'Textbausteine',
  },
  {
    id: 'qualifikationen',
    role: 'admin',
    covers: ['/qualifikationen'],
    route: fixed('/qualifikationen'),
    heading: 'Qualifikationen',
  },
  {
    id: 'kennzahlen',
    role: 'admin',
    // Its 12 week labels move with the run day; the clock stand-ins replace them whole
    // (lib/testing/spec-support/visual-reference-text.test.ts), so no calendarWeek.
    covers: ['/kennzahlen'],
    route: fixed('/kennzahlen'),
    heading: 'Wochenzahlen',
  },
  {
    // The audit world's organization is not released for WerkFlow KI, so each of its pages says so. It has no
    // automations either: `/automationen` is not found there, and audit:layout opens its pages with their data.
    id: 'ki',
    role: 'admin',
    covers: [
      '/ki',
      '/ki/gedaechtnis',
      '/einstellungen/organisation/ki-wissen',
      '/automationen',
      '/automationen/[caseId]',
    ],
    route: fixed('/ki'),
    heading: 'WerkFlow KI',
  },
  {
    id: 'meldungen',
    role: 'admin',
    covers: ['/meldungen'],
    route: fixed('/meldungen'),
    heading: 'Meine Meldungen',
  },
  {
    id: 'arbeitsvorlagen',
    role: 'admin',
    covers: ['/arbeitsvorlagen'],
    route: fixed('/arbeitsvorlagen'),
    heading: 'Arbeitsvorlagen',
  },
  {
    id: 'mitarbeiter',
    role: 'admin',
    covers: ['/mitarbeiter'],
    route: fixed('/mitarbeiter'),
    heading: 'Mitarbeiter',
  },
  {
    id: 'mitarbeiter-detail',
    role: 'admin',
    covers: ['/mitarbeiter/[userId]'],
    route: (_details, _page, world) => `/mitarbeiter/${world.users.employee.id}`,
    heading: 'Kevin Schmid',
  },
  {
    id: 'service-faelle',
    role: 'admin',
    covers: ['/service/faelle'],
    route: fixed('/service/faelle'),
    heading: SERVICE_AREA_HEADER.title,
  },
  {
    id: 'service-fall',
    role: 'admin',
    covers: ['/service/faelle/[caseNumber]'],
    route: (details) => `/service/faelle/${details.caseNumber}`,
    heading: VISUAL_NAMES.serviceCase,
  },
  {
    id: 'service-anlagen',
    role: 'admin',
    covers: ['/service/anlagen'],
    route: fixed('/service/anlagen'),
    heading: SERVICE_AREA_HEADER.title,
  },
  {
    id: 'service-anlage',
    role: 'admin',
    covers: ['/service/anlagen/[equipmentNumber]'],
    route: (details) => `/service/anlagen/${details.equipmentNumber}`,
    heading: VISUAL_NAMES.equipment,
  },
  {
    id: 'service-wartung',
    role: 'admin',
    covers: ['/service/wartung'],
    route: fixed('/service/wartung'),
    heading: SERVICE_AREA_HEADER.title,
  },
  {
    id: 'service-vertrag',
    role: 'admin',
    covers: ['/service/wartung/vertraege/[coverageNumber]'],
    route: async (_details, _page, world) =>
      `/service/wartung/vertraege/${(await prepareMaintenanceContract(world)).coverageNumber}`,
    heading: /^Wartungsvertrag WDV-/,
  },
  {
    id: 'service-bereitschaft',
    role: 'admin',
    covers: ['/service/bereitschaft'],
    // A fixed Monday, so the week's range in the reference never moves with the clock.
    route: fixed('/service/bereitschaft?woche=2026-03-02'),
    heading: SERVICE_AREA_HEADER.title,
  },
  {
    id: 'zeiterfassung',
    role: 'admin',
    covers: ['/zeiterfassung'],
    route: fixed('/zeiterfassung'),
    heading: TIME_AREA_HEADER.title,
  },
  {
    id: 'zeitkonto',
    role: 'admin',
    covers: ['/zeiterfassung/zeitkonto'],
    route: fixed('/zeiterfassung/zeitkonto'),
    heading: TIME_AREA_HEADER.title,
  },
  {
    id: 'perioden',
    role: 'admin',
    covers: ['/zeiterfassung/perioden'],
    route: fixed('/zeiterfassung/perioden'),
    heading: TIME_AREA_HEADER.title,
  },
  {
    id: 'zeiterfassung-einstellungen',
    role: 'admin',
    covers: ['/zeiterfassung/einstellungen'],
    route: fixed('/zeiterfassung/einstellungen'),
    heading: TIME_AREA_HEADER.title,
  },
  ...SETTINGS_SECTIONS.map((slug): AppFamily => {
    const path = `/einstellungen/${slug}` as const;
    const { section, ownsFrame } = getSettingsRoute(path);
    return {
      id: `einstellungen-${slug}`,
      role: 'admin',
      covers: [path],
      route: fixed(path),
      heading: ownsFrame ? section.label : 'Einstellungen',
    };
  }),
  {
    // Uploading this invoice changes Eingang and blocks organization deletion in the account settings.
    id: 'eingangsrechnung',
    role: 'admin',
    covers: ['/rechnungen/eingang/[supplierInvoiceId]'],
    route: async (_details, page, world) =>
      (await detailDestination('/rechnungen/eingang/[supplierInvoiceId]', page, world, '')).route,
    heading: AUDIT_INCOMING_SUPPLIER,
  },
  {
    id: 'kalender',
    role: 'admin',
    covers: ['/kalender'],
    route: (_details, _page, world) => visualCalendarRoute(world),
    heading: CALENDAR_PAGE_TITLE,
    calendarWeek: true,
  },
  {
    // Last: the preparation adds the period that the list above would show.
    id: 'periode',
    role: 'admin',
    covers: ['/zeiterfassung/perioden/[periodId]'],
    route: (_details, page) => visualPeriodRoute(page),
    heading: formatPeriod(PERIOD_MONTH + '-01'),
  },
  // The field worker's own view: the lowest bar for clarity, so it has its own references.
  {
    id: 'handwerker-dashboard',
    role: 'employee',
    covers: ['/dashboard'],
    route: fixed('/dashboard'),
    heading: ROLE_NAMES['/dashboard'].field,
  },
  {
    id: 'handwerker-inventar',
    role: 'employee',
    covers: ['/inventar'],
    route: fixed('/inventar'),
    heading: ROLE_NAMES['/inventar'].field,
  },
  {
    id: 'handwerker-auftrag',
    role: 'employee',
    covers: ['/auftraege/[jobNumber]', '/auftraege/projekt/[projectNumber]/[jobNumber]'],
    route: fixed(`/auftraege/${VISUAL_NAMES.jobNumber}`),
    heading: VISUAL_NAMES.job,
  },
  {
    id: 'handwerker-aufgaben',
    role: 'employee',
    covers: ['/aufgaben'],
    route: fixed('/aufgaben'),
    heading: 'Aufgaben',
  },
  {
    id: 'handwerker-kalender',
    role: 'employee',
    covers: ['/kalender'],
    route: (_details, _page, world) => visualCalendarRoute(world),
    heading: CALENDAR_PAGE_TITLE,
    calendarWeek: true,
  },
  {
    id: 'handwerker-zeiterfassung',
    role: 'employee',
    covers: ['/zeiterfassung'],
    route: fixed('/zeiterfassung'),
    heading: TIME_AREA_HEADER.title,
  },
  {
    id: 'handwerker-auftraege',
    role: 'employee',
    covers: ['/auftraege'],
    route: fixed('/auftraege'),
    heading: ROLE_NAMES['/auftraege'].field,
  },
  {
    id: 'handwerker-qualifikationen',
    role: 'employee',
    covers: ['/qualifikationen'],
    route: fixed('/qualifikationen'),
    heading: 'Qualifikationen',
  },
  {
    id: 'handwerker-meldungen',
    role: 'employee',
    covers: ['/meldungen'],
    route: fixed('/meldungen'),
    heading: 'Meine Meldungen',
  },
  {
    id: 'handwerker-einstellungen-profil',
    role: 'employee',
    covers: ['/einstellungen/profil'],
    route: fixed('/einstellungen/profil'),
    heading: 'Profil',
  },
];

export const STANDALONE_FAMILIES: readonly StandaloneFamily[] = [
  { id: 'login', screen: '/login', heading: 'Willkommen zurück' },
  { id: 'signup', screen: '/signup', heading: 'Erstelle dein Konto' },
  { id: 'passwort-vergessen', screen: '/forgot-password', heading: 'Passwort zurücksetzen' },
  { id: 'passwort-neu', screen: '/reset-password', heading: 'Neues Passwort festlegen' },
  { id: 'verifizierung', screen: '/verify', heading: 'Verifizierungscode eingeben' },
  { id: 'einladung-fehler', screen: '/invite-error', heading: 'Einladung abgelaufen' },
  {
    id: 'anmeldung-nicht-erreichbar',
    screen: '/auth/unavailable',
    heading: 'Anmeldung gerade nicht erreichbar',
  },
  { id: 'kein-netz', screen: '/offline', heading: 'Gerade kein Netz' },
  { id: 'fotos-code', screen: '/fotos', heading: 'Geben Sie Ihren Code ein' },
  { id: 'fotos-datenschutz', screen: '/fotos/datenschutz', heading: 'Datenschutz' },
  { id: 'nicht-gefunden', screen: 'not-found', heading: 'Seite nicht gefunden' },
  { id: 'onboarding-start', screen: '/onboarding/start', heading: 'Willkommen bei WerkFlow' },
  { id: 'onboarding-beitreten', screen: '/onboarding/join-organization', heading: 'Organisation beitreten' },
  { id: 'upgrade', screen: '/upgrade', heading: 'WerkFlow abonnieren' },
  { id: 'zahlung-abgebrochen', screen: '/upgrade/abgebrochen', heading: 'Neue Organisation erstellen' },
  {
    id: 'onboarding-organisation',
    screen: '/onboarding/create-organization',
    heading: 'Lass uns deine Organisation erstellen',
  },
  { id: 'onboarding-vorstart', screen: '/onboarding/meine-aufgaben', heading: 'Dein Start bei WerkFlow' },
  { id: 'support-meldungen', screen: '/support', heading: 'Meldungen' },
  { id: 'support-aufnehmen', screen: '/support/aufnehmen', heading: 'Meldung aufnehmen' },
  { id: 'support-meldung', screen: '/support/meldungen/[reportId]', heading: 'Meldung Nr. 1' },
];

/**
 * The navigation entry the shell marks on a page, by the first segment of its address: the entry of
 * that name, unless it stands here (`null`: none); the rail marks the account card on „Meine
 * Meldungen“, and the gear in the settings and on the own qualifications, which their own shell
 * references show.
 */
const ENTRY_OF_AREA: Readonly<Record<string, string | null>> = {
  arbeitsvorlagen: '/auftraege',
  service: '/service/faelle',
  kennzahlen: '/dashboard',
  // The audit world's organization is not released for these two, so its navigation lacks them.
  ki: null,
  automationen: null,
  meldungen: null,
  einstellungen: null,
  qualifikationen: null,
};

/** The first segment of an app address. */
const areaOf = (route: string): string => /^\/([a-z-]+)/.exec(route)?.[1] ?? '';

export function currentEntryOf(route: string): string | null {
  const area = areaOf(route);
  return area in ENTRY_OF_AREA ? (ENTRY_OF_AREA[area] ?? null) : `/${area}`;
}

/**
 * The states of the app shell with a reference of their own, each with the page that shows it: an
 * entry current with its count, the account card current, the gear current, and nothing current. The
 * phone shows neither card nor gear.
 */
const SHELL_STATES = {
  aufgaben: '/aufgaben',
  meldungen: '/meldungen',
  einstellungen: '/einstellungen/profil',
  ruhe: '/kalender',
} as const;
export type ShellState = keyof typeof SHELL_STATES;
export type ShellDevice = 'desktop' | 'phone';

/** The state the shell shows on a page once its current entry is drawn like the others. */
export function shellStateOf(route: string, device: ShellDevice): ShellState {
  const area = areaOf(route);
  if (area === 'aufgaben') return 'aufgaben';
  if (device === 'phone') return 'ruhe';
  if (area === 'qualifikationen') return 'einstellungen';
  return area === 'meldungen' || area === 'einstellungen' ? area : 'ruhe';
}

/** Every reference of the app shell. No family shows the Büro's shell, so its navigation needs one state. */
export const SHELL_REFERENCES = (['admin', 'buero', 'employee'] as const).flatMap((role) =>
  (['desktop', 'phone'] as const).flatMap((device) =>
    (['aufgaben', 'meldungen', 'einstellungen', 'ruhe'] as const)
      .filter((state) => role !== 'buero' || state === 'aufgaben')
      .filter((state) => shellStateOf(SHELL_STATES[state], device) === state)
      .map((state) => ({ role, device, state, route: SHELL_STATES[state] })),
  ),
);

export function shellReferenceName(
  role: 'admin' | 'buero' | 'employee',
  device: ShellDevice,
  state: ShellState,
  scheme: 'light' | 'dark',
): string {
  return `shell-${role}-${device}-${state}-${scheme}`;
}

/**
 * The order the spec runs the app families in: a calendar family plans the
 * visual jobs, so every family that shows a job renders before it, in a whole
 * run and in a focused one alike.
 */
export const APP_FAMILY_RUN_ORDER: readonly AppFamily[] = [
  ...APP_FAMILIES.filter((family) => !family.calendarWeek),
  ...APP_FAMILIES.filter((family) => family.calendarWeek),
];

/** Every reference name of a family: the desktop and the phone, each in both schemes. */
export function familyReferenceNames(id: string): readonly string[] {
  return [`${id}-desktop-light`, `${id}-desktop-dark`, `${id}-phone-light`, `${id}-phone-dark`];
}
