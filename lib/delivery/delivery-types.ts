import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// A delivery of a filed document as the office sees it, and the inputs of the
// send and record actions (supabase/migrations/20270310100000_record_document_deliveries.sql).
// The table checks repeat the limits.

/** What a delivery sends: an issued invoice's original, a filed Servicebericht or a sent offer revision's PDF. */
export type DeliverySubject = { kind: 'invoice' | 'service_report' | 'offer_revision'; id: string };

export const DELIVERY_STATES = ['sending', 'sent', 'failed'] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

export const DELIVERY_STATE_LABELS: Record<DeliveryState, string> = {
  sending: 'Wird versendet',
  sent: 'Versendet',
  failed: 'Fehlgeschlagen',
};

export const DELIVERY_CHANNELS = ['email', 'manual'] as const;
type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];

export const DELIVERY_LIMITS = { subject: 200, text: 5000, note: 500 } as const;

/** One delivery in the list of its subject, newest first. */
export type DeliveryEntry = {
  id: string;
  channel: DeliveryChannel;
  state: DeliveryState;
  /** Null for a manual delivery. */
  recipient: string | null;
  subject: string | null;
  note: string;
  attempts: number;
  /** A stable code of the last failure, never provider text. */
  failureCode: string | null;
  /**
   * An attempt ended without the provider's answer, so it may have reached
   * the customer; kept after later attempts.
   */
  outcomeUnknown: boolean;
  createdAt: string;
  sentAt: string | null;
  createdBy: string | null;
  /**
   * When „Erneut senden“ appears and ends (ISO instants): at once for a
   * failure, ten minutes into an unanswered attempt; 23 hours after the
   * request. Both null for a sent or manual delivery.
   */
  retryFrom: string | null;
  retryUntil: string | null;
};

/** `attempts` counts those of every delivery, also of the ones that `entries` leaves out. */
export type DeliveryList = { total: number; attempts: number; entries: DeliveryEntry[] };

/** What the email form proposes; the office changes each before it sends. */
export type DeliveryMailDefaults = { recipient: string; subject: string; text: string };

/** „Versand“ of one subject: its deliveries and what the email form proposes, null when that read failed. */
export type DeliveryView = { list: DeliveryList; defaults: DeliveryMailDefaults | null };

/** An address the transport takes: one recipient, no display name. */
export const recipientSchema = z.email().max(254);

/** `DeliveryList.attempts` as the office saw it: the send is refused when another attempt was added since. */
const shownAttemptsSchema = z.number().int().nonnegative();

export const sendDocumentEmailSchema = z.object({
  /** One key per filled form: a repeated press sends nothing again. */
  attemptKey: uuidSchema,
  recipient: z.string().trim().pipe(recipientSchema),
  subject: z.string().trim().min(1).max(DELIVERY_LIMITS.subject),
  text: z.string().trim().max(DELIVERY_LIMITS.text),
  shownAttempts: shownAttemptsSchema,
});

export const recordManualDeliverySchema = z.object({
  attemptKey: uuidSchema,
  note: z.string().trim().max(DELIVERY_LIMITS.note),
  shownAttempts: shownAttemptsSchema,
});
