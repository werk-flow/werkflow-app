// The label vocabularies the probe recognizes on a page. All are lower-case
// allow-list words, compared after `labelKey`.

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter((word) => word !== ''));

/** A word in its comparable form: NFC, lower case, without trailing punctuation except a full stop. */
export function labelKey(text: string): string {
  return text
    .normalize('NFC')
    .toLocaleLowerCase('de')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N}.-]+$/u, '');
}

/** Field labels: the only words the probe reports as fields. */
export const FIELD_LABELS = words(`
  kundennummer kunden-nr. kd.-nr. rechnungsnummer rechnungs-nr. angebotsnummer angebots-nr. auftragsnummer
  auftrags-nr. vertragsnummer objektnummer vorgangsnummer belegnummer bestellnummer vergabenummer datum
  rechnungsdatum angebotsdatum leistungsdatum lieferdatum telefon tel. fax mobil e-mail email iban bic
  ust-idnr. steuernummer zahlungsziel zahlungsbedingungen laufzeit intervall vertragsbeginn vertragsende
  kündigungsfrist monteur techniker ansprechpartner ansprechpartnerin baustelle bauvorhaben objekt anlage
  seite uhrzeit arbeitszeit bindefrist kunde firma name vorname nachname anschrift adresse straße ort plz
  auftraggeber bauherr inhaber betreff bemerkung hinweis material stand typ hersteller baujahr seriennummer
  wartungspauschale leistungszeitraum ausführungstermin verwendungszweck
`);

/** Words of a table header row. */
export const TABLE_HEADER_WORDS = words(`
  pos. pos position menge einheit me bezeichnung beschreibung artikel artikelnummer art.-nr. einzelpreis ep
  gesamtpreis gp betrag preis summe name vorname nachname firma anschrift adresse straße str. plz ort telefon
  tel. e-mail email kundennummer kunden-nr. kd.-nr. nr. datum uhrzeit von bis pause std. std stunden
  arbeitszeit mitarbeiter monteur leistung material stk oz kurztext langtext einheitspreis mobil bemerkung
  objekt anlage intervall typ hersteller baujahr kunde
`);

/**
 * True for a table header row: at least three header words, at least 60 % of
 * its words, and no label with a colon („Firma:   Anlage Material Service“
 * is a field). Each entry is one counted word as shown, or null for a word
 * that cannot be a label (a placeholder).
 */
export function isHeaderRow(words: readonly (string | null)[]): boolean {
  if (words.some((word) => word !== null && /:\W*$/u.test(word))) return false;
  const headerWords = words.filter((word) => word !== null && TABLE_HEADER_WORDS.has(labelKey(word))).length;
  return headerWords >= 3 && headerWords >= 0.6 * words.length;
}

/** Fields and table columns whose values name a person, company or place: their words are always masked. */
export const NAME_LABELS = words(`
  name vorname nachname firma kunde kundin ansprechpartner ansprechpartnerin monteur techniker mitarbeiter
  mitarbeiterin inhaber inhaberin auftraggeber bauherr bauherrin eigentümer mieter bearbeiter sachbearbeiter
  ort straße str. anschrift adresse geschäftsführer geschäftsführerin
`);

/** Words that open a totals row, which ends a table. */
export const TOTAL_WORDS = words(`
  netto brutto summe zwischensumme gesamtsumme endsumme gesamtbetrag nettobetrag bruttobetrag mwst. mwst
  ust. ust zzgl. rechnungsbetrag angebotssumme
`);
