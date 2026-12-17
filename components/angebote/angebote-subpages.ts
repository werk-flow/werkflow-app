import type { ListSubpageCopy } from '@/components/shared/list-subpage';

// The title rows of the Angebote lists. Each page and its skeleton read the same entry.
export const ANGEBOTE_SUBPAGES = {
  offers: {
    title: 'Angebote',
    description: 'Jedes Angebot mit Kunde, Rechnungsempfänger und Gültigkeit.',
    action: 'Angebot anlegen',
  },
  leistungen: {
    title: 'Leistungen',
    description:
      'Arbeitszeit, Anfahrt, Pauschalen, Gebühren und Fremdleistungen mit Preisen, die ab einem Tag gelten.',
    action: 'Leistung anlegen',
  },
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
