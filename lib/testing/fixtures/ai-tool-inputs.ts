import { OFFER_IDS } from './ai-offer-world';
import { IDS } from './ai-tool-world';

// The inputs the tool boundary walk (ai-tool-boundaries.ts) sends, as the model would.

export const ANFRAGE = { kurzbeschreibung: 'Heizung fällt aus', kundeId: IDS.client };

export const NOTE_LINE = 'Ich schreibe Angebote immer mit Skonto.';
export const SKONTO_WEG = { aktion: 'ersetzen', alt: NOTE_LINE, neu: 'Ich schreibe Angebote ohne Skonto.' };

export const RULE = 'Erst das Rohrnetz spülen, dann befüllen.';
export const RULE_PROPOSED = { dokument: 'regeln', aktion: 'hinzufuegen', neu: RULE };

/** The panel of A's offer at the version its editor loaded. */
export const OFFER_SUBJECT = { kind: 'angebot', id: OFFER_IDS.offer, version: 1 };
/** A draft with a Leistung and a free Position, which goes in at 0 €. */
export const OWN_DRAFT = {
  titel: [
    {
      titel: 'Heizkörper',
      positionen: [
        { art: 'leistung', id: OFFER_IDS.leistung, menge: '2' },
        { art: 'frei', name: 'Entsorgung', menge: '1', einheit: 'flat_rate' },
      ],
    },
  ],
};
export const QUESTION = {
  frage: 'Welchen Kunden meinst du?',
  optionen: ['Müller Haustechnik', 'Müller Bau'],
};
export const PLAN = { schritte: [{ text: 'Aufträge suchen', erledigt: false }] };
