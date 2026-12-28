import type { StoredBooking } from '@/material/booking-store';

export type Action = StoredBooking['action'];
/** An article as far as a booking names it. */
export type BookedArticle = { itemId: string; name: string; unit: string };

/** A Lager to choose. `onHand` is null where the phone does not know what lies there. */
export type Place = { id: string; name: string; onHand: number | null };
