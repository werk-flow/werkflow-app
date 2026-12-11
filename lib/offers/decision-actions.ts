'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { toJson } from '@/lib/supabase/json';
import { isConfirmedWriteRefusal, writeRefusalFor } from '@/lib/supabase/write-refusal';
import { z } from '@/lib/zod';
import { prepareAcceptanceDocument } from './acceptance-document';
import { acceptedScopeTotals } from './accepted-scope';
import {
  acceptOfferSchema,
  offerDecisionReasonSchema,
  type AcceptOfferInput,
  type OfferDecisionReasonInput,
} from './action-schemas';
import { readSentRevision } from './decision-reads';

// The customer's decision on a sent offer, as the office records it
// (supabase/migrations/20270701120000_record_an_offer_acceptance_and_freeze_its_scope.sql).
// Each action resolves the caller's organization and manager role on the
// server and passes only those; the one database function call checks the
// actor again, refuses every id outside the organization and writes the
// history. An answer names the offer's version and transaction stamp, so the
// recording tab knows the Realtime echo of its own write.

type DecisionResult = ActionResult<{ offerId: string; version: number; updatedAt: string }>;

const decidedSchema = z.object({ version: z.number().int().positive(), updatedAt: z.string() });
const acceptedSchema = decidedSchema.extend({ replay: z.boolean() });

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'offer_not_found',
    'offer_not_sent',
    'offer_decided',
    'offer_changed',
    'offer_not_accepted',
    'offer_converted',
    'revision_superseded',
    'scope_mismatch',
    // A Nachtragsangebot's Annahme agrees its Nachtrag in the same call (20271020130000).
    'order_extra_withdrawn',
    'order_extra_declined',
    'order_extra_changed',
    'order_extra_amount_invalid',
  ]),
);

async function officeCaller() {
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (!caller.context.isManagerOrAbove) return { success: false as const, error: 'not_authorized' };
  return caller;
}

/**
 * „Annahme erfassen“: the newest sent revision is accepted by the person the
 * office names, on a day, through a channel, with the chosen options, the
 * „Skonto für Anzahlung“ tier the customer ticked (or that they ticked none) when it offers tiers, and
 * optionally the signed copy or the customer's email the browser uploaded. The
 * server computes the Auftragsumfang's totals from the frozen revision; the
 * database builds and freezes its lines and registers and files the document,
 * linked to the offer and its customer only. An open draft of the next
 * revision closes in the same call.
 */
export async function acceptOffer(rawInput: AcceptOfferInput): Promise<DecisionResult> {
  const parsed = acceptOfferSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await officeCaller();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const sent = await readSentRevision(orgId, input.offerId, input.revision);
    // No such revision of this organization: the call refuses with the reason, before any total counts.
    const totals = sent
      ? acceptedScopeTotals(sent.content, input.chosenOptions)
      : { netCents: 0, taxCents: 0, grossCents: 0 };
    if (!totals) return { success: false, error: 'invalid_input' };
    const copied = sent ? await prepareAcceptanceDocument(caller.context, input) : null;
    if (copied && !copied.success) return copied;
    const { data, error } = await createSupabaseAdminClient().rpc(
      'accept_offer_with_document_and_skonto_choice',
      {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_offer_id: input.offerId,
        p_expected_version: input.expectedVersion,
        p_attempt_key: input.attemptKey,
        p_revision: input.revision,
        p_accepted_by_name: input.acceptedByName,
        p_accepted_on: input.acceptedOn,
        p_channel: input.channel,
        p_note: input.note,
        p_chosen_options: input.chosenOptions,
        p_totals: toJson(totals),
        p_document: copied ? toJson(copied.document) : null,
        // The database refuses a revision with tiers without one of them or „none ticked“, one without
        // tiers with either, and a tier together with „none ticked“.
        p_skonto_choice: toJson({ tier: input.skontoTier, noneTicked: input.skontoNoneTicked }),
      },
    );
    const answer = acceptedSchema.safeParse(data);
    // After an unknown outcome copy and upload stay: the Annahme may still commit, and a retry copies again.
    if (copied && (answer.success || isConfirmedWriteRefusal(error))) {
      await copied.settle(answer.success && !answer.data.replay);
    }
    if (copied && !answer.success && !isConfirmedWriteRefusal(error)) {
      logError('acceptOffer: document registration outcome unknown', error);
      return { success: false, error: 'save_outcome_unknown' };
    }
    return decided(
      input.offerId,
      data,
      error,
      'acceptOffer: accept_offer_with_document_and_skonto_choice failed',
    );
  } catch (error) {
    logError('acceptOffer: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** „Annahme zurücknehmen“: the standing Annahme stays, marked withdrawn with the reason; the offer is sent again. */
export async function withdrawOfferAcceptance(rawInput: OfferDecisionReasonInput): Promise<DecisionResult> {
  const parsed = offerDecisionReasonSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await officeCaller();
    if (!caller.success) return caller;
    const { data, error } = await createSupabaseAdminClient().rpc('withdraw_offer_acceptance', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_offer_id: input.offerId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
      p_reason: input.reason,
    });
    return decided(input.offerId, data, error, 'withdrawOfferAcceptance: withdraw_offer_acceptance failed');
  } catch (error) {
    logError('withdrawOfferAcceptance: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** „Ablehnung erfassen“ or „Zurückziehen“ of a sent offer, with the reason. */
export async function closeOffer(
  rawInput: OfferDecisionReasonInput & { outcome: 'abgelehnt' | 'zurueckgezogen' },
): Promise<DecisionResult> {
  const parsed = offerDecisionReasonSchema
    .extend({ outcome: z.enum(['abgelehnt', 'zurueckgezogen']) })
    .safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await officeCaller();
    if (!caller.success) return caller;
    const { data, error } = await createSupabaseAdminClient().rpc('close_offer', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_offer_id: input.offerId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
      p_outcome: input.outcome,
      p_reason: input.reason,
    });
    return decided(input.offerId, data, error, 'closeOffer: close_offer failed');
  } catch (error) {
    logError('closeOffer: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

function decided(
  offerId: string,
  data: unknown,
  error: { message: string } | null,
  label: string,
): DecisionResult {
  const answer = decidedSchema.safeParse(data);
  if (error || !answer.success) return refusal(error, 'save_failed', label);
  // The page renders the decision into this answer; another session hears it through Realtime.
  revalidatePath(`/angebote/${offerId}`);
  return { success: true, offerId, ...answer.data };
}
