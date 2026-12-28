// What the check of a customer's photo can answer, as the database keeps it. No answer means that the check is missing.

/** Why the wanted thing cannot be read. */
const PHOTO_FLAWS = ['unscharf', 'zu_dunkel', 'spiegelt', 'abgeschnitten', 'nicht_zu_sehen'] as const;
export type PhotoFlaw = (typeof PHOTO_FLAWS)[number];

export const PHOTO_READABILITIES = ['lesbar', ...PHOTO_FLAWS] as const;
export type PhotoReadability = (typeof PHOTO_READABILITIES)[number];

/**
 * What the page tells the customer about a photo: the wanted thing is readable, or why not, which asks for a better
 * one. Null says nothing: the check is missing, or this motif was asked for before.
 */
export type PhotoVerdict = PhotoReadability | null;

/** Why the customer is asked for a better photo, if so. */
export const flawOf = (verdict: PhotoVerdict | undefined): PhotoFlaw | null =>
  PHOTO_FLAWS.find((flaw) => flaw === verdict) ?? null;
