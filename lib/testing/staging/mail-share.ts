import { z } from '../../zod';
import { StagingFailure } from './runs';

// Staging and production send through one Resend team. Its free plan ends at 100 mails a day (UTC),
// and Resend refuses the rest, a customer's sign-up code included. Resend counts mail to its simulated
// `resend.dev` addresses too. Remove this share once WerkFlow has a plan without a daily limit
// (werk-flow/werkflow-planning#1572).

/** The most test mails a day; the rest of Resend's 100 stays for production. */
export const DAILY_TEST_MAILS = 40;

/** What one full run sends: an invoice and a receipt per payment, and one mail per invited member. */
export const MAILS_PER_RUN = { smoke: 2, invoice: 6, 'photo-link': 2, 'photo-business': 6 } as const;
export type Journey = keyof typeof MAILS_PER_RUN;

const path = "log_attributes['request.path']";
/** A request that may have sent a mail: a 4xx was refused before the send, a 5xx can follow one. */
const maySend =
  "log_attributes['request.method'] = 'POST' and not startsWith(log_attributes['response.status_code'], '4')";

/**
 * Counts the mails staging sent, in its own request logs: they cover every machine and outlast a run's
 * cleanup. A billing or document mail settles through one database call after its send, which counts
 * whatever Resend or the database answered. In doubt the count errs high: two payment signals that send
 * one mail under the same key settle twice.
 * Invitations and address changes go through an edge function, sign-up and recovery codes through Auth.
 * Not counted: the notices Auth sends by itself after a password or address change.
 * A log line can arrive some minutes late, so the count can miss the newest mails.
 */
const TEST_MAILS_SQL = `select countIf(
  (source = 'edge_logs' and ${path} in (
    '/rest/v1/rpc/settle_werkflow_billing_mail', '/rest/v1/rpc/settle_document_delivery'))
  or (source = 'edge_logs' and ${maySend} and ${path} in (
    '/auth/v1/signup', '/auth/v1/recover', '/auth/v1/otp', '/auth/v1/resend'))
  or (source = 'function_edge_logs' and ${maySend}
    and startsWith(log_attributes['request.pathname'], '/functions/v1/send-'))
) as mails from logs`;

/** The log query for the UTC day of `now`, up to the end of the running minute. */
export function testMailsQuery(now: Date): URLSearchParams {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  return new URLSearchParams({
    sql: TEST_MAILS_SQL,
    iso_timestamp_start: start.toISOString(),
    iso_timestamp_end: new Date(now.getTime() + 60_000).toISOString(),
  });
}

const answerSchema = z.object({
  error: z.null().optional(),
  result: z.array(z.object({ mails: z.number().int().nonnegative() })),
});

/** The number in the log query's answer; anything else throws, so an error never reads as no mails. */
export function testMailsIn(answer: unknown): number {
  const [row, ...rest] = answerSchema.parse(answer).result;
  if (!row || rest.length > 0) throw new StagingFailure('The staging log query answered no single count.');
  return row.mails;
}

/** Why `journey` may not start after `used` test mails today, or null when it may. */
export function mailShareRefusal(journey: Journey, used: number): string | null {
  const planned = MAILS_PER_RUN[journey];
  if (used + planned <= DAILY_TEST_MAILS) return null;
  return (
    `Staging sent ${used} test mails today and ${journey} sends ${planned} more, past the share of ` +
    `${DAILY_TEST_MAILS} a day. Production needs the rest of Resend's limit. ` +
    'Run it after 00:00 UTC, and tell your lead.'
  );
}
