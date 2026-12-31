import { tabStorage } from '@/lib/time-tracking/manual-entry-bridge-storage';
import { z } from '@/lib/zod';
import { photoNameSchema } from './customer-client';
import { PHOTO_TOPICS } from './customer-form';
import { slotsOf } from './customer-motifs';

// What a customer entered so far, in this tab's sessionStorage: a phone may drop the page while its camera or
// another app is open. One draft per link, so a second link in the same tab shows nothing of the first.

const unsettledSchema = photoNameSchema.extend({ wanted: z.boolean() });
/** A photo the server may or may not hold: one on its way, or one the customer took back. */
export type UnsettledPhoto = z.output<typeof unsettledSchema>;

const typed = z.string().catch('');
const draftSchema = z.object({
  step: z.enum(['start', 'topic', 'photos', 'questions', 'contact']).catch('start'),
  topic: z.enum(PHOTO_TOPICS).nullable().catch(null),
  /** Which photo of the topic is asked for, from 0. */
  photo: z.number().int().nonnegative().catch(0),
  answers: z.record(z.string(), z.string()).catch({}),
  text: typed,
  /** The further request the text answers; unset for the first sending. */
  requestId: z.string().optional().catch(undefined),
  /** Finished uploads leave unsettled, but still belong to this tab's unsent answer. */
  hasFurtherPhoto: z.boolean().catch(false),
  street: typed,
  postalCode: typed,
  city: typed,
  phone: typed,
  /** By name only: a picture stays in the page. */
  unsettled: z
    .array(unsettledSchema)
    .catch([])
    // A photo the page no longer asks for could never be sent or chosen again. One to remove still is.
    .transform((photos) =>
      photos.filter(({ wanted, topic, slot }) => !wanted || slotsOf(topic).includes(slot)),
    ),
});
export type CustomerDraft = z.output<typeof draftSchema>;

const customerDraftKey = (token: string): string => `werkflow:fotos:${token}`;

export function readCustomerDraft(token: string): CustomerDraft {
  let stored: unknown = {};
  try {
    stored = JSON.parse(tabStorage()?.getItem(customerDraftKey(token)) ?? '{}');
  } catch {
    // best-effort: a storage that refuses the read or a copy that does not parse holds no draft.
  }
  return draftSchema.parse(typeof stored === 'object' && stored !== null ? stored : {});
}

/** Keeps the draft, or forgets it with `null` once everything was sent. */
export function writeCustomerDraft(token: string, draft: CustomerDraft | null): void {
  try {
    if (draft) tabStorage()?.setItem(customerDraftKey(token), JSON.stringify(draft));
    else tabStorage()?.removeItem(customerDraftKey(token));
  } catch {
    // best-effort: without storage the entry lives as long as the page.
  }
}
