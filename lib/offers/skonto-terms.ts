import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';
import { skontoTiersSchema, type SkontoTier } from './skonto-tiers';

// The work's „Skonto für Anzahlung“ for the Schlussrechnung
// (get_work_skonto_terms in
// supabase/migrations/20271001140000_agree_skonto_for_anzahlung_on_offer_terms.sql).
// E2a computes no deduction and picks no tier: the Schlussrechnung picks the
// tier the work's Anzahlungsrechnungen reached.

/**
 * A job's or project's Skonto terms. `tiers` ordered by share, empty when
 * none were agreed. `source`: `angebot` when they are the accepted revision's
 * of the work's orders; `abrechnungsgrundlage` is the charging basis of work
 * without an offer, which records none yet; null for work without either.
 */
export type WorkSkontoTerms = {
  tiers: SkontoTier[];
  source: 'angebot' | 'abrechnungsgrundlage' | null;
};

const answerSchema = z
  .object({
    orders: z.array(
      z.object({
        orderId: z.string(),
        offerNumber: z.string(),
        revision: z.number().int().positive(),
        tiers: skontoTiersSchema,
      }),
    ),
  })
  .nullable();

/**
 * The Skonto terms of a job or project of the caller's organization, for
 * Admin and Büro. `work_not_found` for any other work. Its orders' accepted
 * revisions agree on one list of tiers; when two orders' differ,
 * `skonto_terms_conflict`, so no deduction rests on a guess.
 *
 * @internal E2c's Schlussrechnung (werk-flow/werkflow-planning#650) is its
 * product caller; until it imports the reader, only its boundary test does.
 */
export async function readWorkSkontoTerms(rawWork: WorkLeadTarget): Promise<ActionResult<WorkSkontoTerms>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_skonto_terms', {
    p_organization_id: caller.context.orgId,
    p_kind: work.data.targetType,
    p_work_id: work.data.targetId,
  });
  const answer = answerSchema.safeParse(data);
  if (error || !answer.success) {
    logReadFailure('readWorkSkontoTerms: get_work_skonto_terms failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!answer.data) return { success: false, error: 'work_not_found' };
  const [first, ...others] = answer.data.orders;
  if (!first) return { success: true, tiers: [], source: null };
  const agreed = JSON.stringify(first.tiers);
  if (others.some((order) => JSON.stringify(order.tiers) !== agreed)) {
    return { success: false, error: 'skonto_terms_conflict' };
  }
  return { success: true, tiers: first.tiers, source: 'angebot' };
}
