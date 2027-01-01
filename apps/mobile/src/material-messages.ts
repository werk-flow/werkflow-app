import { isStorableText } from '@werkflow/contracts/storable-text';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import type { Article } from '@/material/articles';
import type { StoredBooking } from '@/material/booking-store';
import { bookingNoteSchema, type Action, type Place } from '@/material/lines';
import { shownMoment } from '@/reports/typed-moment';
import { TEXT_INVALID } from './report-messages';
import { materialQuantity } from './visit-messages';

// The German words of booking material. They are the web's, word for word, from its material dialog and the
// lines it books on (components/inventar/). lib/conventions/phone-material-words.test.ts compares both sides
// and names the new words, which are marked here (werk-flow/werkflow-planning#704).

/** What the form of an action says: its heading, what it does, and its button. */
export const ACTIONS: Record<Action, { title: string; description: string; submit: string }> = {
  take: {
    title: 'Entnahme buchen',
    description: 'Diese Buchung zieht die gewählte Menge aus dem ausgewählten Lager ab.',
    submit: 'Entnahme buchen',
  },
  use: {
    title: 'Verbrauch buchen',
    description:
      'Halte fest, was du beim Auftrag verbaut hast. Der Lagerbestand bleibt gleich, denn das Material ist schon entnommen.',
    submit: 'Verbrauch buchen',
  },
  return: {
    title: 'Material zurücklegen',
    description: 'Diese Buchung legt Material zurück und erhöht den Lagerbestand.',
    submit: 'Zurücklegen',
  },
};
/** The steps of a line. */
export const STEPS: Record<Action, string> = {
  take: 'Entnahme buchen',
  use: 'Verbraucht',
  return: 'Zurücklegen',
};
export const TAKE_FURTHER = 'Aus Lager entnehmen';
export const UNPLANNED = 'Direkt entnommen';
export const BACK_TO_VISIT = 'Zurück zum Einsatz';
/** New words, from the signed-off picture. */
export const lineCount = (count: number): string => `${count} ${count === 1 ? 'Position' : 'Positionen'}`;

export const QUANTITY = 'Menge';
export const LESS = 'Menge verringern';
export const MORE = 'Menge erhöhen';
export const PLACE = 'Lager';
export const NOTE = 'Notiz';
const NOTE_TOO_LONG = `Höchstens ${bookingNoteSchema.maxLength} Zeichen.`;
/** Why the contract refuses a note. */
export const noteProblem = (note: string): string => (isStorableText(note) ? NOTE_TOO_LONG : TEXT_INVALID);
export const QUANTITY_REQUIRED = 'Bitte gib eine Menge größer als 0 ein.';
export const PLACE_REQUIRED = 'Bitte wähle ein Lager mit Bestand aus.';
export const LINE_NOT_FOUND = 'Die Materialposition wurde nicht gefunden.';
export const stillOpen = (value: number, unit: string): string =>
  `${materialQuantity(value, unit)} noch offen`;
export const placeLabel = ({ name, onHand }: Place, unit: string): string =>
  onHand === null ? name : `${name} · ${materialQuantity(onHand, unit)}`;
/** New words: without signal nobody knows whether the stock is enough. */
export const STOCK_UNKNOWN = 'Ob im Lager genug liegt, wird erst beim Übertragen geprüft.';
/** New words: a list to choose from that is empty, and what helps. */
export const NO_PLACE = {
  stock: 'Dieser Artikel hat in keinem Lager Bestand. Frag im Büro nach.',
  unknown: 'Dein Gerät kennt noch kein Lager. Versuche es erneut, sobald du Netz hast.',
};

export const SEARCH = 'Artikel suchen';
export const SEARCH_EXAMPLE = 'Artikel, SKU, Barcode, Lager suchen…';
export const SEARCHING = 'Material wird gesucht…';
export const SEARCH_FAILED = 'Die Artikelsuche ist fehlgeschlagen';
/** New words: without signal the phone holds only a part of the catalog. */
export const SEARCH_NEEDS_SIGNAL =
  'Ohne Netz siehst du nur das Material dieses Auftrags und was du zuletzt gebraucht hast.';
export const MORE_FOUND =
  'Es werden höchstens 50 Artikel angezeigt. Suche nach Name, SKU, Hersteller oder Barcode, um weitere zu finden.';
export const NOTHING_FOUND = 'Keine passenden Artikel gefunden.';
/** New words: the list before a search is not the catalog. */
export const NOTHING_RECENT = 'Suche nach einem Artikel, um ihn zu entnehmen.';
/** What tells an article apart from one with the same name, and where it lies. */
export function articleFacts({ internalSku, primaryBarcode, categoryName, stockByLocation, unit }: Article) {
  const names = [
    internalSku && `SKU ${internalSku}`,
    primaryBarcode && `Barcode ${primaryBarcode}`,
    categoryName,
  ].filter(Boolean);
  const stock = stockByLocation.map(
    ({ locationName, quantityOnHand }) => `${locationName}: ${materialQuantity(quantityOnHand, unit)}`,
  );
  return [
    ...(names.length > 0 ? [names.join(' · ')] : []),
    stock.length > 0 ? stock.join(' · ') : 'Noch keinem Lager zugeordnet',
  ];
}

const BOOKED: Record<Action, string> = { take: 'entnommen', use: 'verbraucht', return: 'zurück' };
/** 3 Stück entnommen · Hauptlager */
export const bookingLine = ({ action, quantity: booked, unit, location }: StoredBooking): string =>
  [`${materialQuantity(booked, unit)} ${BOOKED[action]}`, location?.name].filter(Boolean).join(' · ');

/** New word: the booking is on the phone and waits for the one it stands on, which the server refused. */
export const WAITS_FOR_TAKE = 'Wartet auf die Entnahme';
/** New words. They promise nothing for a closed app. */
export const KEPT_HERE =
  'Auf diesem Gerät gespeichert. Es wird übertragen, sobald du die App mit Netz geöffnet hast.';
/** New words: the way on from a refusal. */
export const BOOK_ANEW = 'Neu buchen';

const TOO_MUCH: Record<Action, string> = {
  take: 'Der Bestand in diesem Lager reicht nicht aus. Wähle eine kleinere Menge oder ein anderes Lager.',
  use: 'So viel ist nicht mehr offen. Verbrauchen kannst du nur, was entnommen und noch nicht verbraucht oder zurückgelegt wurde.',
  return:
    'Du kannst nur zurücklegen, was für diese Position entnommen und noch nicht verbraucht oder zurückgelegt wurde.',
};
const NOT_BOOKED: Record<Action, string> = {
  take: 'Die Entnahme konnte nicht gebucht werden.',
  use: 'Der Verbrauch konnte nicht gebucht werden.',
  return: 'Die Rückgabe konnte nicht gebucht werden.',
};
/** New words: its person lost the organization, so the phone stopped it. The server did not refuse it. */
export const BOOKING_STOPPED = 'Übertragung gestoppt';
/** What happened to a refused booking, by the server's code (decision 0010, the material booking amendment). */
export function refusal({
  action,
  reason,
  lostAt,
}: Pick<StoredBooking, 'action' | 'reason' | 'lostAt'>): string {
  // New words. The day is the one on which the store deletes it (`forgetLost` of booking-store.ts).
  if (lostAt !== null)
    return `Du hattest vorübergehend keinen Zugriff. Deshalb wird diese Buchung nicht mehr übertragen und am ${
      shownMoment(new Date(Date.parse(lostAt) + DRAFT_NO_ACCESS_KEPT_MS)).day
    } von diesem Gerät gelöscht. Prüfe die Mengen, bevor du neu buchst.`;
  if (reason === 'forbidden') return SHARED_FAILURE_MESSAGES.not_authorized;
  if (reason === 'invalid') return SHARED_FAILURE_MESSAGES.invalid_input;
  if (reason === 'version_conflict') return TOO_MUCH[action];
  // New words, all three: the web says each as an answer to the open dialog, and the phone much later.
  if (reason === 'not_found')
    return 'Den Auftrag, die Position, den Artikel oder das Lager gibt es für dich nicht mehr.';
  if (reason === 'office_changed')
    return 'Das Büro hat die Position, den Artikel oder das Lager inzwischen geändert.';
  if (reason === 'idempotency_conflict')
    return 'Diese Buchung wurde schon mit anderen Angaben übertragen. Prüfe die Position.';
  return NOT_BOOKED[action];
}
/** New words: `standing` more bookings go with a take that would have made their line. */
export const deletionQuestion = (booking: StoredBooking, standing: number) => ({
  title: 'Buchung löschen?',
  message: `${booking.name}: ${bookingLine(booking)}.${
    standing > 0 ? ' Was du danach auf diese Entnahme gebucht hast, wird mit gelöscht.' : ''
  }`,
});

/** New words: under the header, so a refusal does not wait until somebody opens the Einsatz (stopped-work.ts). */
export const refusedNotice = ({ jobLabel, lostAt }: Pick<StoredBooking, 'jobLabel' | 'lostAt'>): string =>
  lostAt === null
    ? `${jobLabel}: Eine Materialbuchung wurde nicht übertragen.`
    : `${jobLabel}: Die Übertragung einer Materialbuchung wurde gestoppt.`;
