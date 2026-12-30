import 'server-only';

import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { getEmailOtpHashSecret } from '@/lib/env/server';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const HOUR_SECONDS = 60 * 60;
const DAY_SECONDS = 24 * HOUR_SECONDS;

type RateLimit = { maxAttempts: number; windowSeconds: number };

/**
 * The closed registry of limits. Each budget sits far above what a real
 * business uses, so only automation reaches it:
 * - invites: a company onboarding its whole team sends tens per hour, and one
 *   address is invited again a few times at most;
 * - invite redemption: a person opens one link a few times; one office network
 *   carries a whole team joining at once;
 * - joining by code: a person enters one organization code, a few times at
 *   most after typos; every attempt counts, so guessing codes stays slow;
 * - email change: one change sends two codes plus a few resends (the 60-second
 *   send window per account stays in force beside this budget);
 * - the simulated payment runs once per account;
 * - the health check runs once a week per deployment, plus manual runs; one
 *   budget per backend, because only holders of its token reach the limiter;
 * - document mail: a busy office sends tens of invoices an hour, a property
 *   manager receives a few a day from one company;
 * - a WerkFlow KI turn costs money: 60 an hour and 400 a day per person, the
 *   owner's beta limits (O3 on werk-flow/werkflow-planning#20);
 * - a wholesaler shop returns one basket per shop opening; one office network
 *   sends a few an hour (werk-flow/werkflow-planning#736);
 * - opening a shop hands out a return address and the shop login: a person
 *   ordering all day opens a shop a few times an hour;
 * - a photo link opens a public page: an office with a hundred calls a day
 *   gives each caller one and reminds some;
 * - the page behind a photo link has no account: a customer opens it a few
 *   times and sends once, and a mobile network shares one address among many
 *   customers. A code to read out is typed once or twice, so guessing one of
 *   its 8 signs stays hopeless;
 * - a photo of that customer is a file somebody has to store: a case needs two
 *   or three, a few more after a second try;
 * - the check of such a photo costs money, at most a fifth of a cent: 300 a day
 *   are a hundred customers, and leave most of the month's budget to the chat.
 */
const RATE_LIMITS = {
  invite_send_per_organization: { maxAttempts: 100, windowSeconds: HOUR_SECONDS },
  invite_send_per_recipient: { maxAttempts: 10, windowSeconds: DAY_SECONDS },
  invite_redeem_per_user: { maxAttempts: 30, windowSeconds: HOUR_SECONDS },
  invite_redeem_per_ip: { maxAttempts: 300, windowSeconds: HOUR_SECONDS },
  organization_join_per_user: { maxAttempts: 10, windowSeconds: HOUR_SECONDS },
  email_change_code_per_user: { maxAttempts: 10, windowSeconds: HOUR_SECONDS },
  email_change_code_per_recipient: { maxAttempts: 10, windowSeconds: HOUR_SECONDS },
  subscription_activation_per_user: { maxAttempts: 10, windowSeconds: HOUR_SECONDS },
  health_check_per_backend: { maxAttempts: 30, windowSeconds: HOUR_SECONDS },
  document_send_per_organization: { maxAttempts: 200, windowSeconds: HOUR_SECONDS },
  document_send_per_recipient: { maxAttempts: 30, windowSeconds: HOUR_SECONDS },
  ai_turn_per_user_hour: { maxAttempts: 60, windowSeconds: HOUR_SECONDS },
  ai_turn_per_user_day: { maxAttempts: 400, windowSeconds: DAY_SECONDS },
  ids_basket_receive: { maxAttempts: 60, windowSeconds: 10 * 60 },
  ids_shop_open: { maxAttempts: 30, windowSeconds: HOUR_SECONDS },
  photo_link_issue_per_organization: { maxAttempts: 500, windowSeconds: DAY_SECONDS },
  photo_page_per_ip: { maxAttempts: 300, windowSeconds: HOUR_SECONDS },
  photo_page_per_link: { maxAttempts: 60, windowSeconds: HOUR_SECONDS },
  photo_page_per_organization: { maxAttempts: 5000, windowSeconds: DAY_SECONDS },
  photo_code_per_ip: { maxAttempts: 30, windowSeconds: HOUR_SECONDS },
  photo_upload_per_link: { maxAttempts: 30, windowSeconds: HOUR_SECONDS },
  photo_upload_per_case: { maxAttempts: 60, windowSeconds: DAY_SECONDS },
  photo_upload_per_organization: { maxAttempts: 2000, windowSeconds: DAY_SECONDS },
  photo_check_per_organization: { maxAttempts: 300, windowSeconds: DAY_SECONDS },
} as const satisfies Record<string, RateLimit>;

type RateLimitAction = keyof typeof RATE_LIMITS;

/** One attempt to count: the subject is a user id, organization id, normalized email or IP address. */
export type RateLimitCheck = { action: RateLimitAction; subject: string };

/**
 * `unavailable` means the limiter could not decide. Every caller refuses the
 * operation with its retryable failure: the guarded operations send mail,
 * redeem or hand out a capability, activate a subscription or start a paid model run, and an outage of the limit
 * store must not turn into unbounded sends. The cost is that these operations
 * stop while the database is unreachable, which they need anyway.
 */
type RateLimitVerdict = 'allowed' | 'limited' | 'unavailable';

// The subject reaches the database only as a keyed hash: a leaked table names
// no email or IP address, and the action separates the domains of one subject.
// The key is the server's email-OTP hash secret, under its own prefix.
function hashSubject(check: RateLimitCheck): string {
  return createHmac('sha256', getEmailOtpHashSecret())
    .update(`rate-limit:v1:${check.action}:${check.subject}`)
    .digest('hex');
}

async function consumeOne(check: RateLimitCheck): Promise<RateLimitVerdict> {
  const limit = RATE_LIMITS[check.action];
  try {
    // tenant-scope: cross-organization-by-design — counts attempts per keyed subject hash and reads no organization's rows; a limit such as invite_send_per_organization takes the organization's id as its subject
    const { data, error } = await createSupabaseAdminClient().rpc('consume_rate_limit', {
      p_action: check.action,
      p_subject_hash: hashSubject(check),
      p_max_attempts: limit.maxAttempts,
      p_window_seconds: limit.windowSeconds,
    });
    if (error) {
      logError('consumeRateLimit: consume_rate_limit failed', error);
      return 'unavailable';
    }
    if (typeof data !== 'boolean') {
      logError('consumeRateLimit: unexpected consume_rate_limit result', 'invalid_result');
      return 'unavailable';
    }
    return data ? 'allowed' : 'limited';
  } catch (error) {
    logError('consumeRateLimit: limiter unavailable', error);
    return 'unavailable';
  }
}

/**
 * Counts one attempt against each named limit, in order, and stops at the
 * first that does not allow it. An allowed check stays counted even when a
 * later one refuses, which only makes the limit stricter.
 */
export async function consumeRateLimit(...checks: readonly RateLimitCheck[]): Promise<RateLimitVerdict> {
  for (const check of checks) {
    const verdict = await consumeOne(check);
    if (verdict !== 'allowed') return verdict;
  }
  return 'allowed';
}

/**
 * The client address the hosting proxy reports, or null when the request
 * carries none. Vercel sets `x-forwarded-for` itself; its first entry is the
 * client. A missing or malformed value skips the per-IP limit; the per-user
 * limit still applies.
 */
function readClientIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const candidate = forwarded || headers.get('x-real-ip')?.trim() || '';
  return isIP(candidate) === 0 ? null : candidate.toLowerCase();
}

/** The limits of one invite redemption: per signed-in account and per client address. */
export function inviteRedemptionChecks(userId: string, headers: Headers): RateLimitCheck[] {
  const checks: RateLimitCheck[] = [{ action: 'invite_redeem_per_user', subject: userId }];
  const clientIp = readClientIp(headers);
  if (clientIp !== null) checks.push({ action: 'invite_redeem_per_ip', subject: clientIp });
  return checks;
}

/**
 * The limit of the public IDS Connect return address, per client address. A
 * request without one shares a single budget, so it is limited too.
 */
export function idsBasketReceiveCheck(headers: Headers): RateLimitCheck {
  return { action: 'ids_basket_receive', subject: readClientIp(headers) ?? 'no-client-address' };
}

/** The limit of opening a wholesaler's shop, per signed-in person. */
export function idsShopOpenCheck(userId: string): RateLimitCheck {
  return { action: 'ids_shop_open', subject: userId };
}

/**
 * The limit per client address of the page behind a photo link and of its code. A request without an
 * address shares a single budget, so it is limited too.
 */
export function photoPageIpCheck(
  action: 'photo_page_per_ip' | 'photo_code_per_ip',
  headers: Headers,
): RateLimitCheck {
  return { action, subject: readClientIp(headers) ?? 'no-client-address' };
}
