// Every authenticated page must have an executable phone case or a verified redirect.
// Keep variants explicit: shared components can receive different data and role branches.
export const MANAGER_PHONE_ROUTES = [
  '/dashboard',
  '/aufgaben',
  '/kalender',
  '/zeiterfassung',
  '/zeiterfassung/zeitkonto',
  '/zeiterfassung/perioden',
  '/zeiterfassung/einstellungen',
  '/qualifikationen',
  '/meldungen',
  '/anfragen',
  '/auftraege',
  '/kunden',
  '/mitarbeiter',
  '/arbeitsvorlagen',
  '/dokumente',
  '/inventar',
  '/angebote',
  '/angebote/leistungen',
  '/angebote/leistungspakete',
  '/angebote/textbausteine',
  '/rechnungen',
  '/rechnungen/freigabe',
  '/rechnungen/buchhaltung',
  '/rechnungen/eingang',
  '/rechnungen/offene-posten',
  '/service/faelle',
  '/service/anlagen',
  '/service/wartung',
  '/service/bereitschaft',
  '/einstellungen/profil',
  '/einstellungen/zeiterfassung',
  '/einstellungen/kunden',
  '/einstellungen/datenexport',
  '/einstellungen/dokumente',
  '/einstellungen/rechnungen',
  '/einstellungen/grosshaendler',
  '/einstellungen/dashboard',
  '/einstellungen/kalender',
  '/einstellungen/konto-sicherheit',
  '/einstellungen/organisation',
  '/einstellungen/organisation/ki-wissen',
  '/einstellungen/abonnement-abrechnung',
  '/einstellungen/mitarbeiter',
  '/einstellungen/auftraege-projekte',
  '/einstellungen/buchhaltung',
  '/automationen',
  '/kennzahlen',
  '/ki',
  '/ki/gedaechtnis',
] as const;

export const DYNAMIC_PHONE_ROUTES = [
  '/automationen/[caseId]',
  '/kunden/[clientId]',
  '/anfragen/[requestId]',
  '/angebote/[offerId]',
  '/rechnungen/eingang/[supplierInvoiceId]',
  '/rechnungen/[invoiceId]',
  '/rechnungen/buchhaltung/[monat]',
  '/auftraege/[jobNumber]',
  '/mitarbeiter/[userId]',
  '/auftraege/[jobNumber]/uebergabe',
  '/auftraege/projekt/[projectNumber]',
  '/auftraege/projekt/[projectNumber]/uebergabe',
  '/auftraege/projekt/[projectNumber]/[jobNumber]',
  '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe',
  '/auftraege/uebergaben/[targetType]/[targetId]',
  '/auftraege/abrechnung/[targetType]/[targetId]',
  '/service/anlagen/[equipmentNumber]',
  '/service/faelle/[caseNumber]',
  '/service/wartung/vertraege/[coverageNumber]',
  '/zeiterfassung/perioden/[periodId]',
  '/inventar/zaehlung/[countId]',
  '/inventar/bestellungen/[orderId]',
  '/inventar/warenkoerbe/[basketId]',
] as const;

export const PHONE_REDIRECTS = [
  { route: '/service', destination: '/service/faelle' },
  { route: '/einstellungen', destination: '/einstellungen/profil' },
] as const;

/**
 * The pages a field worker opens, audited with the employee session at 375 px
 * (the sidebar shows them to every role). The work pack is the employee view
 * of the job detail patterns above.
 */
export const EMPLOYEE_PHONE_ROUTES = [
  '/dashboard',
  '/aufgaben',
  '/kalender',
  '/zeiterfassung',
  '/auftraege',
  '/inventar',
  '/qualifikationen',
  '/meldungen',
  '/einstellungen/profil',
] as const satisfies readonly (typeof MANAGER_PHONE_ROUTES)[number][];

/** The detail patterns a field worker opens as the work pack. */
export const EMPLOYEE_WORK_PACKS = [
  '/auftraege/[jobNumber]',
  '/auftraege/projekt/[projectNumber]/[jobNumber]',
] as const satisfies readonly (typeof DYNAMIC_PHONE_ROUTES)[number][];

export type DynamicPhoneRoute = (typeof DYNAMIC_PHONE_ROUTES)[number];

/** A page of the inventory: a static route or a detail pattern. */
export type InventoriedRoute = (typeof MANAGER_PHONE_ROUTES)[number] | DynamicPhoneRoute;

/** The sessions the rendered audit opens pages with. */
export type SurfaceRole = 'admin' | 'employee';
