import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { CUSTOMER_TEXT_LIMITS, typedText } from './customer-form';
import { FURTHER_SLOTS } from './customer-motifs';

// What the office asks the customer of a sent case for, and the customer's answer. Both are plain text of people:
// no program reads the office's text, and no page turns either into a link.

export const WANTED_TEXT_LIMIT = 500;

/** The office's request. One key per opened dialog, so a repeat after a lost answer asks once. */
export const furtherRequestSchema = z.object({
  attemptKey: uuidSchema,
  wanted: typedText(WANTED_TEXT_LIMIT).pipe(z.string().min(1)),
  /** The open request the office saw: this one takes its place. */
  replaces: uuidSchema.nullable(),
});

/** The customer's answer to the request their page showed, with the photos the page shows as arrived. */
export const furtherAnswerSchema = z.object({
  requestId: uuidSchema,
  text: typedText(CUSTOMER_TEXT_LIMITS.text),
  photoIds: z.array(uuidSchema).max(FURTHER_SLOTS.length),
});
export type FurtherAnswer = z.output<typeof furtherAnswerSchema>;
