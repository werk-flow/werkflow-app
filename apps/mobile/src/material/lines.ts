import { materialBookingPayloadSchema } from '@werkflow/contracts/material';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { parseDecimalInput } from '@werkflow/domain/decimal';
import { openMaterialQuantity } from '@werkflow/domain/material-line';
import type { Article } from '@/material/articles';
import type { StoredBooking } from '@/material/booking-store';

type PackLine = FieldWorkPack['materialLines']['items'][number];
export type Action = StoredBooking['action'];
/** An article as far as a booking names it. */
export type BookedArticle = { itemId: string; name: string; unit: string };

/** One line of the job's material: the server's, one a take on this phone makes, or both. */
export type MaterialLine = BookedArticle & {
  id: string;
  /** The line as the server last counted it; null while only this phone knows it. */
  counted: PackLine | null;
  /** What is booked here and not in the server's quantities yet, in the order it was made. */
  bookings: StoredBooking[];
  /** The quantities with everything booked here, except what the server refused. */
  quantities: Pick<PackLine, 'plannedQuantity' | 'takenQuantity' | 'usedQuantity' | 'returnedQuantity'>;
  /** Taken and neither used nor returned, by those quantities. */
  open: number;
  /** Whether it can be booked on: the server has the line, or a take that makes it is on its way. */
  stands: boolean;
  /** The pack confirms this article no longer has the line. */
  gone: boolean;
};

const QUANTITY_OF = {
  take: 'takenQuantity',
  use: 'usedQuantity',
  return: 'returnedQuantity',
} as const satisfies Record<Action, keyof PackLine>;

function lineOf(
  id: string,
  article: BookedArticle,
  counted: PackLine | null,
  bookings: StoredBooking[],
  gone = false,
) {
  const quantities = {
    plannedQuantity: counted?.plannedQuantity ?? 0,
    takenQuantity: counted?.takenQuantity ?? 0,
    usedQuantity: counted?.usedQuantity ?? 0,
    returnedQuantity: counted?.returnedQuantity ?? 0,
  };
  const counting = bookings.filter(({ state }) => state !== 'refused');
  for (const { action, quantity } of counting) quantities[QUANTITY_OF[action]] += quantity;
  const { itemId, name, unit } = article;
  const line: MaterialLine = {
    id,
    itemId,
    name,
    unit,
    counted,
    bookings,
    quantities,
    open: openMaterialQuantity(quantities),
    gone,
    stands: !gone && (counted !== null || counting.some(({ newLine }) => newLine)),
  };
  return line;
}

/**
 * The job's material: the server's lines in its order, then the ones this phone made. A booking on a line
 * whose article the office replaced stands by itself, because it is about the article the person saw.
 */
export function materialLines(
  pack: Pick<FieldWorkPack, 'materialLines'> | null,
  booked: readonly StoredBooking[],
  jobId: string,
) {
  const left = new Set(booked.filter((booking) => booking.jobId === jobId));
  const takeOut = (lineId: string, itemId: string): StoredBooking[] => {
    const own = [...left].filter((booking) => booking.lineId === lineId && booking.itemId === itemId);
    for (const booking of own) left.delete(booking);
    return own;
  };
  const lines = (pack?.materialLines.items ?? []).map((line) =>
    lineOf(line.id, line, line, takeOut(line.id, line.itemId)),
  );
  for (const booking of left) {
    const { lineId, itemId } = booking;
    const own = takeOut(lineId, itemId);
    const replaced = pack?.materialLines.items.some((line) => line.id === lineId && line.itemId !== itemId);
    // While a booking waits, a pack without its line can simply be older than the line. A held one was never
    // sent: it stands on the refused take.
    const settled = own.every(({ state }) => state === 'refused' || state === 'held');
    const gone = replaced || (pack !== null && !pack.materialLines.overflow && settled);
    lines.push(lineOf(lineId, booking, null, own, gone));
  }
  return lines;
}

const { quantity: quantitySchema, note } = materialBookingPayloadSchema.options[0].shape;
export const bookingNoteSchema = note.unwrap();
/** The typed quantity as the stock keeps it, in thousandths; null when nobody can book it. */
export const quantityOf = (typed: string): number | null =>
  quantitySchema.safeParse(Math.round(parseDecimalInput(typed) * 1000) / 1000).data ?? null;

/** A Lager to choose. `onHand` is null where the phone does not know what lies there. */
export type Place = { id: string; name: string; onHand: number | null };

const placesOf = (article: Article): Place[] =>
  article.stockByLocation.map(({ locationId, locationName, quantityOnHand }) => ({
    id: locationId,
    name: locationName,
    onHand: quantityOnHand,
  }));

/**
 * The Lager a booking may name. A take offers only those that have the article in stock, and a return the
 * article's own first, both as on the web. Where the phone does not know the article's stock, as for a
 * planned one without signal, it offers every Lager it has seen, and the server decides.
 */
export function placesFor(
  action: Exclude<Action, 'use'>,
  article: Article | null,
  seen: readonly Article[],
  line: MaterialLine | null,
): Place[] {
  const own = article ? placesOf(article) : [];
  if (action === 'take' && article) return own.filter(({ onHand }) => (onHand ?? 0) > 0);
  const places = new Map(own.map((place) => [place.id, place]));
  const others = seen.flatMap(placesOf);
  const preferred = line?.counted?.preferredLocation;
  if (preferred && !article) places.set(preferred.id, { ...preferred, onHand: null });
  // A take from a catalog search may be the only trace of its Lager after losing signal.
  if (action === 'return' && line) {
    for (const booking of line.bookings) {
      if (booking.action === 'take' && booking.state !== 'refused' && booking.location)
        others.push({ ...booking.location, onHand: null });
    }
  }
  others.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  for (const { id, name } of others) if (!places.has(id)) places.set(id, { id, name, onHand: null });
  return [...places.values()];
}

/** How many bookings of its line go with a refused one when its person deletes it (`remove` of booking-store.ts). */
export const deletedWith = ({ newLine, lostAt }: StoredBooking, line: readonly StoredBooking[]): number =>
  newLine && lostAt === null ? line.filter(({ state }) => state === 'held').length : 0;

/** Whether a refused booking can be made anew. The other way on is to delete it. */
export function canBookAnew(
  { action, reason }: Pick<StoredBooking, 'action' | 'reason'>,
  gone = false,
): boolean {
  // Whoever may not book here may not book anew either.
  if (reason === 'forbidden') return false;
  if (gone) return action === 'take';
  // Nothing can be used on a line or of an article the job no longer has.
  return action !== 'use' || (reason !== 'not_found' && reason !== 'office_changed');
}
