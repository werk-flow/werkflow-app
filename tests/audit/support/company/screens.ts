import { expect, type Locator, type Page } from '@playwright/test';
import { testBusinessDate } from '../../../../lib/testing/runner/business-date';
import { z } from '../../../../lib/zod';
import type { InventoriedRoute } from '../../../../lib/testing/selection/mobile-route-inventory';
import type { KiRole } from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { openSurface } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';
import { seedCompany } from './company';
import { prepareMonth } from './month';
import { CompanyRecords } from './records';

/** What an address needs: the run's business date and the ids of the company's rows. */
type Company = { today: string; records: CompanyRecords };

/** A screen of the company: who opens it, and the words on it that only its own data puts there. */
export type CompanyScreen = {
  id: string;
  role: KiRole;
  route: InventoriedRoute;
  /** The address behind the route's pattern, or a tab of the page. */
  at?: (company: Company) => string;
  /** What the opened page still needs, such as a month only the page can calculate. */
  prepare?: (page: Page, world: TestWorld) => Promise<void>;
  shows: readonly [string, ...string[]];
  /** The titles of the regions that stay empty on this screen, because the company has nothing there. */
  empty?: readonly string[];
};

const withMonth = async (page: Page, world: TestWorld): Promise<void> => {
  await prepareMonth(page, world);
  await page.reload();
};

const year = (company: Company): string => company.today.slice(0, 4);
const job = (number: string) => (company: Company) => `/auftraege/AUF-${year(company)}-${number}`;
const project = (path: string) => (company: Company) =>
  `/auftraege/projekt/PRJ-${year(company)}-${path.replace('#', `AUF-${year(company)}-`)}`;

/** What no job or project of the company has yet. The first two say that nothing holds the work up. */
const WORK_STAYS_EMPTY = [
  'Keine offenen Blocker',
  'Keine zusätzlichen Voraussetzungen',
  'Noch keine Arbeitsnachweise erfasst',
  'Noch keine Dokumente vorhanden',
];

export const COMPANY_SCREENS: readonly CompanyScreen[] = [
  {
    id: 'admin-start',
    role: 'admin',
    route: '/dashboard',
    shows: ['Luft-Wasser-Wärmepumpen aufstellen und hydraulisch anbinden'],
  },
  {
    id: 'buero-start',
    role: 'buero',
    route: '/dashboard',
    shows: ['Luft-Wasser-Wärmepumpen aufstellen und hydraulisch anbinden'],
  },
  {
    id: 'employee-start',
    role: 'employee',
    route: '/dashboard',
    shows: ['Bäckerei & Konditorei Wiesner GmbH'],
  },
  { id: 'admin-aufgaben', role: 'admin', route: '/aufgaben', shows: ['Mehmet Yıldırım'] },
  { id: 'buero-aufgaben', role: 'buero', route: '/aufgaben', shows: ['Mehmet Yıldırım'] },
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
    id: 'admin-auftraege',
    role: 'admin',
    route: '/auftraege',
    shows: ['Lüftungsgerät der Werkstatthalle instand setzen'],
  },
  {
    id: 'employee-auftraege',
    role: 'employee',
    route: '/auftraege',
    shows: ['Umwälzpumpe im Heizungskeller tauschen'],
  },
  {
    id: 'admin-auftrag',
    role: 'admin',
    route: '/auftraege/[jobNumber]',
    at: job('122'),
    shows: ['Geruchsverschluss tauschen'],
    empty: [
      ...WORK_STAYS_EMPTY,
      'Keine Abrechnungsgrundlage erfasst',
      'Noch keine Projektleitung',
      'Noch kein Material erfasst',
    ],
  },
  {
    id: 'employee-auftrag',
    role: 'employee',
    route: '/auftraege/[jobNumber]',
    at: job('122'),
    shows: ['Geruchsverschluss tauschen'],
    empty: [...WORK_STAYS_EMPTY, 'Noch kein Material erfasst'],
  },
  {
    id: 'admin-projekt',
    role: 'admin',
    route: '/auftraege/projekt/[projectNumber]',
    at: project('007'),
    shows: ['Trinkwasserstränge Haus 4 und 5 erneuern'],
    empty: [
      ...WORK_STAYS_EMPTY,
      'Keine Abrechnungsgrundlage erfasst',
      'Keine Qualifikationen geplant',
      'Noch kein direktes Projektmaterial erfasst',
    ],
  },
  {
    id: 'admin-projektauftrag',
    role: 'admin',
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]',
    at: project('007/#103'),
    shows: ['Strang 3 tauschen und spülen'],
    empty: [...WORK_STAYS_EMPTY, 'Keine Abrechnungsgrundlage erfasst', 'Noch kein Material erfasst'],
  },
  {
    id: 'employee-projektauftrag',
    role: 'employee',
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]',
    at: project('007/#103'),
    shows: ['Strang 3 tauschen und spülen'],
    empty: [...WORK_STAYS_EMPTY, 'Noch kein Material erfasst'],
  },
  { id: 'admin-kunden', role: 'admin', route: '/kunden', shows: ['Autohaus Reinhold Fischer GmbH & Co. KG'] },
  {
    id: 'admin-kunde',
    role: 'admin',
    route: '/kunden/[clientId]',
    at: ({ records }) => `/kunden/${records.id('customer', 'sonnenhang')}`,
    shows: ['Beate Overmann'],
    empty: ['Noch keine Dokumente vorhanden', 'Keine Angebote', 'Noch keine Kundenkonditionen'],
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
      'Keine Qualifikationen hinterlegt',
      'Keine geschützten Personalunterlagen vorhanden',
      'Noch keine Änderungen festgehalten',
      'Noch keine Dokumente vorhanden',
    ],
  },
  { id: 'admin-zeiterfassung', role: 'admin', route: '/zeiterfassung', shows: ['Davon Arbeit'] },
  {
    id: 'buero-zeiterfassung-antraege',
    role: 'buero',
    route: '/zeiterfassung',
    at: () => '/zeiterfassung?tab=approvals',
    shows: ['Mehmet Yıldırım', 'Tobias Engelhardt', 'Aleksandra Wojciechowska'],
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
      await page.getByRole('main').getByRole('link', { name: 'Öffnen', exact: true }).click();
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
];

const savedRecords = z.record(z.string(), z.string());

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
): Promise<Locator> {
  const company = await companyFor(world);
  await openSurface(page, { route: screen.at?.(company) ?? screen.route });
  await screen.prepare?.(page, world);
  const scope = page.getByRole('main').locator('[data-page-body]');
  await expectData(scope, screen);
  return scope;
}

/** The screen shows the company's data, and no region is empty but the ones the screen names. */
async function expectData(scope: Locator, { shows, empty = [] }: CompanyScreen): Promise<void> {
  for (const text of shows)
    await expect(scope.getByText(text).filter({ visible: true }).first(), `shows „${text}“`).toBeVisible();
  let regions = scope.locator('[data-slot="empty-state"]').filter({ visible: true });
  for (const title of empty) {
    await expect(regions.filter({ hasText: title }), `„${title}“ is still empty`).not.toHaveCount(0);
    regions = regions.filter({ hasNotText: title });
  }
  await expect(regions, 'no other region of the screen is empty').toHaveCount(0);
}
