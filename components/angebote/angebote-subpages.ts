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
  packages: {
    title: 'Leistungspakete',
    description:
      'Leistungen, Artikel und freie Positionen mit Mengen, die du mit einem Klick in einen Titel eines Angebots übernimmst.',
    primary: { label: 'Leistungspaket anlegen', docked: true },
    search: {
      label: 'Leistungspakete durchsuchen',
      refresh: 'Liste aktualisieren',
      placeholder: 'Name…',
    },
    views: { aktiv: 'Aktive Pakete', archiviert: 'Archivierte' },
  },
  textBlocks: {
    title: 'Textbausteine',
    description:
      'Wiederkehrende Einleitungen, Schlusstexte und Positionsbeschreibungen, die du in ein Angebot übernimmst.',
    primary: { label: 'Textbaustein anlegen', docked: true },
    search: {
      label: 'Textbausteine durchsuchen',
      refresh: 'Liste aktualisieren',
      placeholder: 'Name oder Text…',
    },
    views: { aktiv: 'Aktive Bausteine', archiviert: 'Archivierte' },
  },
} satisfies Record<string, CatalogCopy>;

/** A filter that narrows nothing. */
export const UNFILTERED = 'Alle';
