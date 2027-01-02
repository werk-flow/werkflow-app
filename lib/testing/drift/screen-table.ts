import { z } from '../../zod';
import { CONVERTED_PAGES } from './converted';
import rawUnconverted from './unconverted-screens.json';

// What each screen of the made-up company (tests/audit/support/company/screens.ts) is held to (#848, "No
// drift"): Grundlagen for the basics, and for the arrangement the mockup of the signed-off design that shows
// it, named by its id in the design archive. A screen without a mockup of its own takes its pattern's.
// The lead approves every change to this table.

type Mockup =
  | 'aufgaben'
  | 'auftraege'
  | 'auftrag'
  | 'auswertung'
  | 'einsatz'
  | 'formular'
  | 'heute'
  | 'kalender'
  | 'ki-chat'
  | 'ki-start';

/** The part a screen renders as its root (#998). */
type PagePattern = 'list-page' | 'record-page' | 'form' | 'dialog' | 'chat-page' | 'chat-panel';

/** A screen without a mockup of its own takes its pattern's. */
const PATTERN_MOCKUP: Readonly<Record<PagePattern, Mockup>> = {
  'list-page': 'auftraege',
  'record-page': 'auftrag',
  form: 'formular',
  dialog: 'formular',
  'chat-page': 'ki-chat',
  'chat-panel': 'ki-start',
};

type Row = {
  pattern: PagePattern;
  mockup?: Mockup;
  /** The capture opens with rows selected, so a part shown only then shows (lib/testing/drift/layouts.ts). */
  selected?: true;
};

const list = (mockup?: Mockup): Row => (mockup ? { pattern: 'list-page', mockup } : { pattern: 'list-page' });
const record = (mockup?: Mockup): Row =>
  mockup ? { pattern: 'record-page', mockup } : { pattern: 'record-page' };
const form: Row = { pattern: 'form' };
const chat: Row = { pattern: 'chat-page' };
const chatStart: Row = { pattern: 'chat-page', mockup: 'ki-start' };

export const SCREEN_TABLE: Readonly<Record<string, Row>> = {
  'admin-start': list(),
  'buero-start': list(),
  'employee-start': list('heute'),
  'admin-aufgaben': list('aufgaben'),
  'buero-aufgaben': list('aufgaben'),
  'employee-aufgaben': list('aufgaben'),
  'admin-kalender': list('kalender'),
  'employee-kalender': list('kalender'),
  'admin-auftraege': list('auftraege'),
  'dialog-auftrag-erstellen': { pattern: 'dialog' },
  'employee-auftraege': list('auftraege'),
  'admin-auftrag': record('auftrag'),
  'employee-auftrag': record('einsatz'),
  'admin-projekt': record(),
  'admin-projektauftrag': record('auftrag'),
  'employee-projektauftrag': record('einsatz'),
  'employee-projekt': record(),
  'admin-automationen': list(),
  'buero-automationen': list(),
  'admin-anfragen': list(),
  'buero-anfrage': record(),
  'admin-angebote': list(),
  'buero-angebot-entwurf': form,
  'buero-angebot-positionen': form,
  'admin-angebot-versendet': record(),
  'admin-leistungen': list(),
  'admin-leistungspakete': list(),
  'admin-textbausteine': list(),
  'admin-rechnungen': list(),
  'buero-rechnungen': list(),
  'admin-buchhaltung': list(),
  'admin-buchhaltung-monat': record(),
  'buero-buchhaltung-monat': record(),
  'admin-eingang': list(),
  'admin-eingangsrechnung': record(),
  'buero-eingangsrechnung': record(),
  'admin-offene-posten': list(),
  'buero-buchhaltung': list(),
  'buero-eingang': list(),
  'buero-offene-posten': list(),
  'buero-rechnung-entwurf': form,
  'admin-rechnung-gestellt': record(),
  'admin-rechnung-wartet': record(),
  'admin-rechnungen-freigabe': list(),
  'buero-abrechnung-auftrag': record(),
  'admin-kunden': list(),
  'admin-kunde': record(),
  'admin-mitarbeiter': list(),
  'admin-mitarbeiterin': record(),
  'admin-zeiterfassung': list(),
  'buero-zeiterfassung-antraege': list(),
  'employee-zeiterfassung': list(),
  'employee-zeiterfassung-verlauf': list(),
  'admin-zeitkonto': list(),
  'employee-zeitkonto': list(),
  'admin-perioden': list(),
  'admin-periode': record(),
  'admin-zeiterfassung-einstellungen': list('formular'),
  'buero-zeiterfassung-einstellungen': list('formular'),
  'admin-ki-start': chatStart,
  'buero-ki-start': chatStart,
  'employee-ki-start': chatStart,
  'admin-ki-start-laedt': chatStart,
  'buero-ki-start-laedt': chatStart,
  'employee-ki-start-laedt': chatStart,
  'employee-ki-start-leer': chatStart,
  'employee-ki-chat-laedt': chat,
  'admin-ki': chat,
  'admin-ki-auftrag': { pattern: 'chat-panel' },
  'buero-ki': chat,
  'admin-ki-freigabe': chat,
  'admin-ki-fehler': chat,
  'employee-ki': chat,
  'admin-ki-gedaechtnis': form,
  'buero-ki-gedaechtnis': form,
  'employee-ki-gedaechtnis': form,
  'admin-ki-wissen': list(),
  'admin-dokumente': list(),
  'admin-qualifikationen': list(),
  'admin-mitarbeiter-qualifikationen': list(),
  'employee-qualifikationen': list(),
  'admin-meldungen': list(),
  'employee-meldungen': list(),
  'admin-arbeitsvorlagen': list(),
  'admin-kennzahlen': list('auswertung'),
  'buero-uebergabe-auftrag': record(),
  'buero-uebergabe-projekt': record(),
  'admin-auftrag-uebergabe': record(),
  'admin-projekt-uebergabe': record(),
  'admin-projektauftrag-uebergabe': record(),
  'admin-servicefaelle': list(),
  'buero-servicefall': record(),
  'admin-anlagen': list(),
  'admin-anlage': record(),
  'admin-wartung': list(),
  'admin-wartung-plaene': list(),
  'admin-wartung-vertraege': list(),
  'admin-wartung-abrechnung': list(),
  'admin-wartungsvertrag': record(),
  'admin-bereitschaft': list(),
  'admin-inventar': list(),
  'admin-inventar-lager': list(),
  'admin-inventar-geplant': list(),
  'admin-inventar-bewegungen': list(),
  'admin-inventar-bestellungen': list(),
  'employee-inventar': list(),
  'buero-zaehlung': record(),
  'buero-bestellung': record(),
  'buero-warenkorb': record(),
  'admin-profil': form,
  'employee-profil': form,
  'admin-einstellungen-sicherheit': form,
  'employee-einstellungen-sicherheit': form,
  'admin-einstellungen-organisation': form,
  'admin-einstellungen-dokumente': form,
  'admin-einstellungen-rechnungen': form,
  'admin-einstellungen-zeiterfassung': form,
  'admin-einstellungen-mitarbeiter': list(),
  'employee-einstellungen-mitarbeiter': list(),
  'admin-einstellungen-auftraege': form,
  'employee-einstellungen-auftraege': form,
  'admin-einstellungen-grosshaendler': form,
  'buero-einstellungen-grosshaendler': form,
  'admin-einstellungen-datenexport': form,
  'admin-einstellungen-abonnement': form,
  'support-meldungen': list(),
  'support-meldung': record(),
  'support-aufnehmen': form,
};

/** The mockup a screen is held to: its own, or its pattern's. */
export function mockupOf(row: Row): Mockup {
  return row.mockup ?? PATTERN_MOCKUP[row.pattern];
}

/**
 * Rule 7, no page left behind: the screens that render no pattern part as their root yet, which are the
 * listed ones without a page file (./converted.ts). They only get fewer
 * (lib/testing/publication/shrink-only-lists.ts): the PR that converts a page adds its page file, and the
 * release PR names what is left. Every other screen is held to every rule.
 */
export const UNCONVERTED_SCREENS: ReadonlySet<string> = new Set(
  z.array(z.string()).parse(rawUnconverted),
).difference(new Set(CONVERTED_PAGES.flatMap(({ screens }) => screens)));

/**
 * The screens held to every rule. `audit:visual:drift:*`, which every product change selects, checks each of
 * them (tests/audit/support/drift/converted-screens.ts), so no change can let a converted screen drift.
 */
export const CONVERTED_SCREENS: readonly string[] = Object.keys(SCREEN_TABLE).filter(
  (id) => !UNCONVERTED_SCREENS.has(id),
);
