'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { messageChannel } from '@/lib/delivery/send-message';
import { getSiteUrl } from '@/lib/env/server';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { consumeRateLimit } from '@/lib/security/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { furtherRequestSchema } from './further-request';
import { photoLinkMessage, type PhotoLinkOccasion } from './link-message';
import { isAutomationReleasedFor } from './release-gate';
import { sendPhotoLink, type PhotoDelivery, type PhotoSend } from './send-link';
import { readPhotoLinkSender } from './sender';
import { newPhotoCaseCapabilities } from './tokens';

// Admin and Büro of a released organization give a customer a photo link. Every action resolves the
// caller, the organization and its release on the server; the database function checks all three again.
// The link and the code leave the server once, in the answer to the person who asked for them.

const AUTOMATIONS_PATH = '/automationen';

const createSchema = z.object({
  organizationId: uuidSchema,
  /** One key per opened dialog: a repeat after a lost answer adds no second customer. */
  attemptKey: uuidSchema,
  channel: messageChannel.optional(),
  customerName: z.string().trim().min(1).max(200),
  customerPhone: z.string().trim().max(100),
});
const caseSchema = z.object({ organizationId: uuidSchema, caseId: uuidSchema });
/** `request`: first asks for what is missing in a case that was sent. Without it the link repeats what is open. */
const linkSchema = caseSchema
  .extend({
    request: furtherRequestSchema.optional(),
    channel: messageChannel.optional(),
    /** Reminders need a key per press. A further request already carries one. */
    attemptKey: uuidSchema.optional(),
  })
  .refine((input) => !input.channel || input.request || input.attemptKey);
const withdrawalSchema = caseSchema.extend({ requestId: uuidSchema });
/**
 * What the page showed: `withRequest` that the case was sent, so its Anfrage and photos go too, and `answers` how many
 * further answers came.
 */
const deletionSchema = caseSchema.extend({
  withRequest: z.boolean(),
  answers: z.number().int().nonnegative(),
});

export type CreatePhotoCaseInput = z.input<typeof createSchema>;
export type PhotoCaseLinkInput = z.input<typeof linkSchema>;
type PhotoRequestWithdrawalInput = z.input<typeof withdrawalSchema>;
export type PhotoCaseDeletionInput = z.input<typeof deletionSchema>;

/** What the office passes on: the link in a finished message, and the short address with its code. */
export type IssuedPhotoLink = {
  url: string;
  message: string;
  address: string;
  code: string;
  delivery?: PhotoDelivery;
};

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'automation_not_released',
    'photo_case_not_found',
    'photo_case_received',
    'photo_case_has_request',
    'photo_case_has_work',
    'photo_case_in_use',
    'photo_case_not_open',
    'photo_case_changed',
  ]),
);

async function resolvePhotoCaseCaller(organizationId: string) {
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  // Another tab may have switched the active organization since the page was rendered.
  if (caller.context.orgId !== organizationId) {
    return { success: false, error: 'organization_changed' } as const;
  }
  if (!(await isAutomationReleasedFor(organizationId))) {
    return { success: false, error: 'automation_not_released' } as const;
  }
  return caller;
}

type Issue = { p_actor_id: string; p_organization_id: string; p_link_hash: string; p_code_hash: string };
type Admin = ReturnType<typeof createSupabaseAdminClient>;
type StoredOutcome = { error: { message: string } | null; occasion: PhotoLinkOccasion };

/** Issues one link and code: `store` writes their hashes in one database call and says what the link is for. */
async function issueLink(
  organizationId: string,
  send: PhotoSend | undefined,
  store: (admin: Admin, issue: Issue) => PromiseLike<StoredOutcome>,
): Promise<ActionResult<{ link: IssuedPhotoLink }>> {
  const caller = await resolvePhotoCaseCaller(organizationId);
  if (!caller.success) return caller;
  const verdict = await consumeRateLimit({
    action: 'photo_link_issue_per_organization',
    subject: caller.context.orgId,
  });
  if (verdict === 'limited') return { success: false, error: 'too_many_attempts' };
  if (verdict === 'unavailable') return { success: false, error: 'link_failed' };

  const admin = createSupabaseAdminClient();
  const sender = await readPhotoLinkSender(admin, caller.context);
  if (!sender) return { success: false, error: 'load_failed' };
  const siteUrl = getSiteUrl();
  if (!siteUrl) {
    logError('issueLink: site address missing', 'missing_site_url');
    return { success: false, error: 'link_failed' };
  }

  const { token, tokenHash, code, codeHash } = newPhotoCaseCapabilities();
  const { error, occasion } = await store(admin, {
    p_actor_id: caller.context.userId,
    p_organization_id: caller.context.orgId,
    p_link_hash: tokenHash,
    p_code_hash: codeHash,
  });
  if (error) {
    // The open dialog holds every live refresh, and its next press answers to what the page shows by then.
    revalidatePath(AUTOMATIONS_PATH);
    return refusal(error, 'link_failed', 'issueLink: store failed');
  }

  // The token stands after the `#`: no server log, referrer or link preview receives it.
  const page = new URL('/fotos', siteUrl);
  const url = `${page.href}#${token}`;
  const message = photoLinkMessage({ url, sender, occasion });
  const delivery =
    send &&
    (await sendPhotoLink(admin, {
      ...send,
      organizationId: caller.context.orgId,
      actorId: caller.context.userId,
      linkHash: tokenHash,
      message,
    }));
  revalidatePath(AUTOMATIONS_PATH);
  return {
    success: true,
    link: {
      url,
      message,
      ...(delivery ? { delivery } : {}),
      address: `${page.host}${page.pathname}`,
      code,
    },
  };
}

/** Creates a customer's case with its first link. A repeat under the same key gives the same case a fresh link. */
// separate-writes: outside-system — rate limit and link survive a refusal. Reservation precedes transport and stays charged if recording fails.
export async function createPhotoCase(
  rawInput: CreatePhotoCaseInput,
): Promise<ActionResult<{ link: IssuedPhotoLink }>> {
  const parsed = createSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const send = input.channel && { channel: input.channel, attemptKey: input.attemptKey };
    return await issueLink(input.organizationId, send, async (admin, issue) => {
      // tenant-scope: built-from-context — issueLink builds these arguments from the resolved context
      const { error } = await admin.rpc(
        'create_photo_case',
        rpcArgs('create_photo_case', {
          ...issue,
          p_attempt_key: input.attemptKey,
          p_customer_name: input.customerName,
          p_customer_phone: input.customerPhone || null,
        }),
      );
      return { error, occasion: 'first' };
    });
  } catch (error) {
    logError('createPhotoCase: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Gives a customer a further link for what is still open, or first asks the customer of a sent case for what is
 * missing. The earlier links stay valid.
 */
// separate-writes: outside-system — rate limit and link survive a refusal. Reservation precedes transport and stays charged if recording fails.
export async function issuePhotoCaseLink(
  rawInput: PhotoCaseLinkInput,
): Promise<ActionResult<{ link: IssuedPhotoLink }>> {
  const parsed = linkSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, caseId, request, channel } = parsed.data;
  const attemptKey = request?.attemptKey ?? parsed.data.attemptKey;
  const send = channel && attemptKey ? { channel, attemptKey, caseId } : undefined;
  try {
    return await issueLink(organizationId, send, async (admin, issue) => {
      if (request) {
        // tenant-scope: built-from-context — issueLink builds these arguments from the resolved context
        const { error } = await admin.rpc(
          'ask_photo_case_customer',
          rpcArgs('ask_photo_case_customer', {
            ...issue,
            p_case_id: caseId,
            p_attempt_key: request.attemptKey,
            p_wanted: request.wanted,
            p_replaces: request.replaces,
          }),
        );
        return { error, occasion: 'missing' };
      }
      const progress = await admin
        .from('photo_case_progress')
        .select('open_round_id')
        .eq('organization_id', issue.p_organization_id)
        .eq('id', caseId)
        .maybeSingle();
      if (progress.error) return { error: progress.error, occasion: 'further' };
      // tenant-scope: built-from-context — issueLink builds these arguments from the resolved context
      const { error } = await admin.rpc('issue_photo_case_link', { ...issue, p_case_id: caseId });
      return { error, occasion: progress.data?.open_round_id ? 'missing' : 'further' };
    });
  } catch (error) {
    logError('issuePhotoCaseLink: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Takes back what the office asked for and the customer has not answered: nothing is missing any more. */
export async function withdrawPhotoRequest(rawInput: PhotoRequestWithdrawalInput): Promise<ActionResult> {
  const parsed = withdrawalSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, caseId, requestId } = parsed.data;
  try {
    const caller = await resolvePhotoCaseCaller(organizationId);
    if (!caller.success) return caller;
    const { error } = await createSupabaseAdminClient().rpc('withdraw_photo_case_round', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_case_id: caseId,
      p_round_id: requestId,
    });
    if (error)
      return refusal(error, 'withdraw_failed', 'withdrawPhotoRequest: withdraw_photo_case_round failed');
    revalidatePath(AUTOMATIONS_PATH);
    return { success: true };
  } catch (error) {
    logError('withdrawPhotoRequest: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Deletes a case with its links and photos, and with its Anfrage while no work came of it. A case that was sent since
 * the page showed it stays: the office has not read it.
 */
export async function deletePhotoCase(rawInput: PhotoCaseDeletionInput): Promise<ActionResult> {
  const parsed = deletionSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, caseId, withRequest, answers } = parsed.data;
  try {
    const caller = await resolvePhotoCaseCaller(organizationId);
    if (!caller.success) return caller;
    const { error } = await createSupabaseAdminClient().rpc('delete_photo_case', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_case_id: caseId,
      p_with_request: withRequest,
      p_answers: answers,
    });
    if (error) return refusal(error, 'delete_failed', 'deletePhotoCase: delete_photo_case failed');
    revalidatePath(AUTOMATIONS_PATH);
    return { success: true };
  } catch (error) {
    logError('deletePhotoCase: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
