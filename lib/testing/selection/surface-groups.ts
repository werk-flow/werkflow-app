import { dialogAuditTargets, type DialogAuditTarget } from './dialog-inventory';
import {
  DYNAMIC_PHONE_ROUTES,
  EMPLOYEE_PHONE_ROUTES,
  EMPLOYEE_WORK_PACKS,
  MANAGER_PHONE_ROUTES,
  type InventoriedRoute,
  type SurfaceRole,
} from './mobile-route-inventory';
import { PAGE_TAB_SETS } from './page-tab-inventory';

/**
 * The audit groups that open every page of the route inventory with its tabs
 * and dialogs, one spec file each (`audit:layout:<group>`,
 * `tests/audit/layout/surfaces-<group>.spec.ts`). A group holds the pages of
 * one product area, so a change in that area selects it through its scopes;
 * the field worker's pages form their own groups. Each group stays within the
 * four-minute bound of the spec checklist in docs/technical/testing.md: a page
 * with many dialogs spreads them over several groups (`PART_GROUPS`).
 */
export const SURFACE_GROUPS = [
  'work',
  'job',
  'job-actions',
  'job-lifecycle',
  'requests',
  'templates',
  'customers',
  'planning',
  'planning-board',
  'time',
  'people',
  'personnel',
  'personnel-absence',
  'personnel-records',
  'settings',
  'documents',
  'inventory',
  'commercial',
  'service',
  'field',
  'field-time',
] as const;
export type SurfaceGroup = (typeof SURFACE_GROUPS)[number];

type FieldGroup = 'field' | 'field-time';

/** The manager pages by group. A `Record` over the inventory, so a new page needs a group to compile. */
const MANAGER_GROUPS: Readonly<Record<InventoriedRoute, Exclude<SurfaceGroup, FieldGroup>>> = {
  '/dashboard': 'settings',
  '/aufgaben': 'settings',
  '/automationen': 'settings',
  '/automationen/[caseId]': 'settings',
  '/kennzahlen': 'settings',
  '/ki': 'settings',
  '/ki/gedaechtnis': 'settings',
  '/kalender': 'planning',
  '/zeiterfassung': 'time',
  '/zeiterfassung/zeitkonto': 'time',
  '/zeiterfassung/perioden': 'time',
  '/zeiterfassung/einstellungen': 'time',
  '/zeiterfassung/perioden/[periodId]': 'time',
  '/qualifikationen': 'people',
  '/meldungen': 'settings',
  '/anfragen': 'requests',
  '/anfragen/[requestId]': 'requests',
  '/arbeitsvorlagen': 'templates',
  '/auftraege': 'work',
  '/auftraege/projekt/[projectNumber]': 'work',
  '/auftraege/projekt/[projectNumber]/uebergabe': 'work',
  '/auftraege/uebergaben/[targetType]/[targetId]': 'work',
  '/auftraege/abrechnung/[targetType]/[targetId]': 'work',
  '/auftraege/[jobNumber]': 'job',
  '/auftraege/[jobNumber]/uebergabe': 'job',
  '/auftraege/projekt/[projectNumber]/[jobNumber]': 'job',
  '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe': 'job',
  '/kunden': 'customers',
  '/kunden/[clientId]': 'customers',
  '/mitarbeiter': 'people',
  '/mitarbeiter/[userId]': 'personnel',
  '/dokumente': 'documents',
  '/inventar': 'inventory',
  '/inventar/zaehlung/[countId]': 'inventory',
  '/inventar/bestellungen/[orderId]': 'inventory',
  '/inventar/warenkoerbe/[basketId]': 'inventory',
  '/angebote': 'commercial',
  '/angebote/[offerId]': 'commercial',
  '/angebote/leistungen': 'commercial',
  '/angebote/leistungspakete': 'commercial',
  '/angebote/textbausteine': 'commercial',
  '/rechnungen': 'commercial',
  '/rechnungen/eingang/[supplierInvoiceId]': 'commercial',
  '/rechnungen/[invoiceId]': 'commercial',
  '/rechnungen/freigabe': 'commercial',
  '/rechnungen/buchhaltung': 'commercial',
  '/rechnungen/buchhaltung/[monat]': 'commercial',
  '/rechnungen/eingang': 'commercial',
  '/rechnungen/offene-posten': 'commercial',
  '/service/faelle': 'service',
  '/service/anlagen': 'service',
  '/service/wartung': 'service',
  '/service/bereitschaft': 'service',
  '/service/anlagen/[equipmentNumber]': 'service',
  '/service/faelle/[caseNumber]': 'service',
  '/service/wartung/vertraege/[coverageNumber]': 'service',
  '/einstellungen/profil': 'settings',
  '/einstellungen/zeiterfassung': 'settings',
  '/einstellungen/kunden': 'settings',
  '/einstellungen/datenexport': 'settings',
  '/einstellungen/dokumente': 'settings',
  '/einstellungen/rechnungen': 'settings',
  '/einstellungen/grosshaendler': 'settings',
  '/einstellungen/dashboard': 'settings',
  '/einstellungen/kalender': 'settings',
  '/einstellungen/konto-sicherheit': 'settings',
  '/einstellungen/organisation': 'settings',
  '/einstellungen/organisation/ki-wissen': 'settings',
  '/einstellungen/abonnement-abrechnung': 'settings',
  '/einstellungen/mitarbeiter': 'settings',
  '/einstellungen/auftraege-projekte': 'settings',
  '/einstellungen/buchhaltung': 'settings',
};

/**
 * The groups that run a manager page with many dialogs, one entry per `DIALOGS_PER_GROUP` dialogs in order.
 * The first group also runs the default view and the tabs, so it owns the page.
 */
const PART_GROUPS: Readonly<Partial<Record<InventoriedRoute, readonly SurfaceGroup[]>>> = {
  '/auftraege/[jobNumber]': ['job', 'job-actions', 'job-lifecycle'],
  '/kalender': ['planning', 'planning-board'],
  '/mitarbeiter/[userId]': ['personnel', 'personnel-absence', 'personnel-records'],
};

/** The field worker's pages by group; every other employee page is in `field`. */
const FIELD_GROUPS: Readonly<Partial<Record<InventoriedRoute, FieldGroup>>> = {
  '/zeiterfassung': 'field-time',
};

/** The group that owns a page for a role: it audits the default view, the tabs and the first dialogs. */
function surfaceGroupOf(route: InventoriedRoute, role: SurfaceRole): SurfaceGroup {
  if (role === 'employee') return FIELD_GROUPS[route] ?? 'field';
  return PART_GROUPS[route]?.[0] ?? MANAGER_GROUPS[route];
}

/** One page of a surface group with the tabs and dialogs the group opens on it. */
export type SurfaceTarget = {
  route: InventoriedRoute;
  role: SurfaceRole;
  /** The page's tabs by value; empty when the page has none. */
  tabs: readonly string[];
  dialogs: readonly DialogAuditTarget[];
};

/**
 * The pages of a group in inventory order, each with its tabs and dialogs:
 * every manager page of the route inventory for the admin, every field-worker
 * page and work pack for the employee.
 */
export function surfaceTargets(group: SurfaceGroup): SurfaceTarget[] {
  const targets = new Map<string, SurfaceTarget>();
  const pages: [InventoriedRoute, SurfaceRole][] = [
    ...[...MANAGER_PHONE_ROUTES, ...DYNAMIC_PHONE_ROUTES].map((route): [InventoriedRoute, SurfaceRole] => [
      route,
      'admin',
    ]),
    ...[...EMPLOYEE_PHONE_ROUTES, ...EMPLOYEE_WORK_PACKS].map((route): [InventoriedRoute, SurfaceRole] => [
      route,
      'employee',
    ]),
  ];
  for (const [route, role] of pages)
    if (surfaceGroupOf(route, role) === group)
      targets.set(`${role} ${route}`, { route, role, tabs: [], dialogs: [] });
  const page = (route: InventoriedRoute, role: SurfaceRole): SurfaceTarget => {
    const existing = targets.get(`${role} ${route}`);
    if (!existing) throw new Error(`${role} ${route} is not an inventoried page of its role.`);
    return existing;
  };
  for (const set of PAGE_TAB_SETS) {
    if (surfaceGroupOf(set.route, set.role) !== group) continue;
    targets.set(`${set.role} ${set.route}`, { ...page(set.route, set.role), tabs: set.tabs });
  }
  for (const dialog of dialogAuditTargets()) {
    if (surfaceGroupOf(dialog.route, dialog.role) !== group) continue;
    const owner = page(dialog.route, dialog.role);
    targets.set(`${dialog.role} ${dialog.route}`, { ...owner, dialogs: [...owner.dialogs, dialog] });
  }
  return [...targets.values()];
}

/** One browser test of a surface group: a page, and the part of its audit this test runs. */
export type SurfaceTest = {
  title: string;
  route: InventoriedRoute;
  role: SurfaceRole;
  /** The first test of a page also audits its default view. */
  defaultView: boolean;
  tabs: readonly string[];
  dialogs: readonly DialogAuditTarget[];
};

/** A page in `PART_GROUPS` gives each of its groups this many dialogs. */
const DIALOGS_PER_GROUP = 8;

/**
 * The tabs and dialogs one test opens, a dialog's own tabs included. Each takes about 8 s on a CI runner,
 * and a slow Boat machine takes more than twice as long, so a test keeps a wide margin to the audit
 * lane's per-test timeout.
 */
const STEPS_PER_TEST = 4;

/** A page's dialogs by the group that runs them; its first entry also runs the default view and the tabs. */
function dialogsByGroup(target: SurfaceTarget): [SurfaceGroup, readonly DialogAuditTarget[]][] {
  const groups = target.role === 'admin' ? PART_GROUPS[target.route] : undefined;
  if (!groups) return [[surfaceGroupOf(target.route, target.role), target.dialogs]];
  const needed = Math.max(1, Math.ceil(target.dialogs.length / DIALOGS_PER_GROUP));
  if (groups.length !== needed)
    throw new Error(
      `${target.route} has ${target.dialogs.length} dialogs; PART_GROUPS must name ${needed} groups (it names ${groups.length}).`,
    );
  return groups.map((group, index) => [
    group,
    target.dialogs.slice(index * DIALOGS_PER_GROUP, (index + 1) * DIALOGS_PER_GROUP),
  ]);
}

type Piece = { tabs: string[]; dialogs: DialogAuditTarget[] };

/** Splits tabs and dialogs in order into pieces of at most `STEPS_PER_TEST`; a dialog and its own tabs stay together. */
function piecesOf(tabs: readonly string[], dialogs: readonly DialogAuditTarget[]): Piece[] {
  let piece: Piece = { tabs: [], dialogs: [] };
  let steps = 0;
  const pieces = [piece];
  const room = (needed: number): Piece => {
    if (steps > 0 && steps + needed > STEPS_PER_TEST) {
      piece = { tabs: [], dialogs: [] };
      steps = 0;
      pieces.push(piece);
    }
    steps += needed;
    return piece;
  };
  for (const tab of tabs) room(1).tabs.push(tab);
  for (const dialog of dialogs) room(1 + (dialog.tabs?.length ?? 0)).dialogs.push(dialog);
  return pieces;
}

/**
 * The tests of a group. Each page's tabs and dialogs split into tests of at
 * most `STEPS_PER_TEST`; the first test of a page audits its default view as well.
 */
export function surfaceTests(group: SurfaceGroup): SurfaceTest[] {
  return SURFACE_GROUPS.flatMap((owner) => surfaceTargets(owner)).flatMap((target) => {
    const pieces = dialogsByGroup(target).flatMap(([owner, dialogs], entry) =>
      piecesOf(entry === 0 ? target.tabs : [], dialogs).map((piece) => ({ owner, ...piece })),
    );
    return pieces.flatMap(({ owner, tabs, dialogs }, index): SurfaceTest[] =>
      owner === group
        ? [
            {
              title:
                pieces.length === 1
                  ? `${target.role} ${target.route}`
                  : `${target.role} ${target.route} part ${index + 1} of ${pieces.length}`,
              route: target.route,
              role: target.role,
              defaultView: index === 0,
              tabs,
              dialogs,
            },
          ]
        : [],
    );
  });
}
