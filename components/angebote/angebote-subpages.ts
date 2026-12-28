import type { ListSubpageCopy } from '@/components/shared/list-subpage';

/** The offer list's words. The page and its skeleton read the same entry. */
export const OFFER_LIST = {
  title: 'Angebote',
  primary: { label: 'Angebot anlegen', docked: true },
  search: {
    label: 'Angebote durchsuchen',
    refresh: 'Liste aktualisieren',
    placeholder: 'Nummer, Titel, Kunde…',
  },
};

export type CatalogCopy = {
  title: string;
  /** What the catalog holds, in one sentence. */
  description: string;
  primary: { label: string; docked: boolean };
  search: { label: string; refresh: string; placeholder: string };
  /** The two choices of the filter „Ansicht“. */
  views: { aktiv: string; archiviert: string };
};

/** The words of the catalogs on the list frame. Each page and its skeleton read the same entry. */
export const ANGEBOTE_CATALOGS = {
  leistungen: {
    title: 'Leistungen',
    description:
      'Arbeitszeit, Anfahrt, Pauschalen, Gebühren und Fremdleistungen mit Preisen, die ab einem Tag gelten.',
    primary: { label: 'Leistung anlegen', docked: true },
    search: {
      label: 'Leistungen durchsuchen',
      refresh: 'Liste aktualisieren',
      placeholder: 'Nummer, Name, Beschreibung…',
    },
    views: { aktiv: 'Aktive Leistungen', archiviert: 'Archivierte' },
  },
} satisfies Record<string, CatalogCopy>;

// The title rows of the catalogs that still render content only.
export const ANGEBOTE_SUBPAGES = {
  packages: {
    title: 'Leistungspakete',
    description:
      'Leistungen, Artikel und freie Positionen mit Mengen, die du mit einem Klick in einen Titel eines Angebots übernimmst.',
    action: 'Leistungspaket anlegen',
  },
  textBlocks: {
    title: 'Textbausteine',
    description:
      'Wiederkehrende Einleitungen, Schlusstexte und Positionsbeschreibungen, die du in ein Angebot übernimmst.',
    action: 'Textbaustein anlegen',
  },
} satisfies Record<string, ListSubpageCopy>;
