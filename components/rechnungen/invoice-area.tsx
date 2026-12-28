import { AreaNav } from '@/components/shared/area-nav';

/** The links of the area „Rechnungen“. Every page of it is for Admin and Büro, so both see every link. */
export const INVOICE_AREA_NAV = (
  <AreaNav
    ariaLabel="Rechnungsbereiche"
    items={[
      // Exact: the other pages and an open invoice stand below its address.
      { href: '/rechnungen', label: 'Ausgang', exact: true },
      { href: '/rechnungen/eingang', label: 'Eingang' },
      { href: '/rechnungen/offene-posten', label: 'Offene Posten' },
      { href: '/rechnungen/buchhaltung', label: 'Buchhaltung' },
    ]}
  />
);

/** Shared heading for the two lists with a phone filter. */
export const OPEN_ITEMS_HEAD = {
  title: 'Rechnungen',
  nav: INVOICE_AREA_NAV,
  // On a phone the filter button stands beside the search, so the refresh goes to the summary line.
  phoneRefresh: { label: 'Liste aktualisieren' },
};

export const ACCOUNTING_MONTHS_HEAD = { title: 'Rechnungen', nav: INVOICE_AREA_NAV };

export const INCOMING_HEAD = { ...OPEN_ITEMS_HEAD, primary: { label: 'Rechnung hochladen', docked: true } };
