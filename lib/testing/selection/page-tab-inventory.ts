import type { InventoriedRoute, SurfaceRole } from './mobile-route-inventory';

/**
 * One in-page tab set (the registry `Tabs`) on an inventoried page, for one
 * role. The rendered audit opens every tab at every width and measures it like
 * the default view; `page-tab-inventory.test.ts` scans the product source and
 * fails when a `TabsTrigger` value is missing here. Tab sets inside a dialog
 * belong to the dialog's entry in `dialog-inventory.ts`.
 */
export type PageTabSet = {
  /** The component that renders the `TabsTrigger`s. */
  component: string;
  route: InventoriedRoute;
  role: SurfaceRole;
  /** Every tab by its stable `value`; the first is the default view the route audit already measures. */
  tabs: readonly string[];
};

export const PAGE_TAB_SETS = [
  {
    component: 'components/arbeitsvorlagen/template-list-frame.tsx',
    route: '/arbeitsvorlagen',
    role: 'admin',
    tabs: ['active', 'draft', 'published', 'archived'],
  },
  {
    // The customer page shows the same tabs; its own entry below opens the history's.
    component: 'components/auftraege/list/work-status-tabs.tsx',
    route: '/mitarbeiter/[userId]',
    role: 'admin',
    tabs: ['alle', 'not_started', 'in_progress', 'interrupted'],
  },
  {
    component: 'components/aufgaben/aufgaben-tabs.tsx',
    route: '/aufgaben',
    role: 'admin',
    tabs: ['tasks', 'Alle', 'Team', 'Ausführung', 'Verkauf', 'Betrieb', 'notes', 'own'],
  },
  {
    component: 'components/anfragen/request-list-frame.tsx',
    route: '/anfragen',
    role: 'admin',
    tabs: ['aktiv', 'umgewandelt', 'geschlossen', 'alle'],
  },
  {
    component: 'components/auftraege/list/job-list-frame.tsx',
    route: '/auftraege',
    role: 'admin',
    tabs: ['alle', 'not_started', 'in_progress', 'interrupted'],
  },
  {
    component: 'components/dashboard/office-start-layout.tsx',
    route: '/dashboard',
    role: 'admin',
    tabs: ['calendar', 'tasks'],
  },
  {
    component: 'components/inventar/inventory-parts.tsx',
    route: '/inventar',
    role: 'admin',
    tabs: ['all', 'locations', 'planned', 'movements', 'orders'],
  },
  {
    component: 'components/kalender/calendar-view-tabs.tsx',
    route: '/kalender',
    role: 'admin',
    tabs: ['week', 'day', 'month'],
  },
  {
    component: 'components/kalender/calendar-view-tabs.tsx',
    route: '/kalender',
    role: 'employee',
    tabs: ['week', 'day', 'month'],
  },
  {
    component: 'components/kunden/clients-table-frame.tsx',
    route: '/kunden',
    role: 'admin',
    tabs: ['aktiv', 'archiviert'],
  },
  {
    component: 'components/kunden/customer-timeline-section.tsx',
    route: '/kunden/[clientId]',
    role: 'admin',
    tabs: ['all', 'work', 'documents', 'internal'],
  },
  {
    component: 'components/mitarbeiter/mitarbeiter-tabs-bar.tsx',
    route: '/mitarbeiter',
    role: 'admin',
    tabs: ['members', 'invitations', 'teams', 'qualifications'],
  },
  {
    component: 'components/rechnungen/invoices-columns.tsx',
    route: '/rechnungen',
    role: 'admin',
    tabs: ['alle', 'entwurf', 'zur_freigabe', 'ausgestellt', 'storniert'],
  },
  {
    component: 'components/service/maintenance-tabs-shell.tsx',
    route: '/service/wartung',
    role: 'admin',
    tabs: ['due', 'plans', 'coverages', 'billing'],
  },
  {
    component: 'components/zeiterfassung/time-view-tabs.tsx',
    route: '/zeiterfassung',
    role: 'admin',
    tabs: ['overview', 'approvals', 'history'],
  },
  {
    component: 'components/zeiterfassung/time-view-tabs.tsx',
    route: '/zeiterfassung',
    role: 'employee',
    tabs: ['overview', 'history'],
  },
] as const satisfies readonly PageTabSet[];

/** The in-page tab sets of the screens outside the app shell. No audit opens these tabs yet. */
export const STANDALONE_TAB_SETS: readonly Pick<PageTabSet, 'component' | 'tabs'>[] = [
  {
    component: 'components/support/support-queue-columns.tsx',
    tabs: ['offen', 'eingegangen', 'in_bearbeitung', 'erledigt', 'abgelehnt', 'alle'],
  },
];
