import 'server-only';

import { revalidatePath } from 'next/cache';

import type { ActionFailure } from '@/lib/action-result';
import { blankableUuidSchema } from '@/lib/jobs/action-schemas';
import { type ClientRequestResult, type ClientRequestRow, toClientRequest } from '@/lib/requests/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { Constants, type Json } from '@/lib/supabase/database.types';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { rowWriteResultFor } from '@/lib/supabase/write-refusal';
import { captureUsage } from '@/lib/usage-statistics/capture';
import { isUuid, uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The request writes' shared rules, and the capture of a request: the domain
// function behind the capture dialog's action (lib/requests/actions.ts) and
// WerkFlow KI's `anfrage_anlegen` (lib/ai/tools/anfrage-anlegen.ts).

// Boundary schemas: the arguments arrive from the network unchecked. Blank ids
// keep their meaning (no reference); blank summaries reach `summary_required`.
export const requestFieldsSchema = z.object({
  summary: z.string().max(2000),
  details: z.string().max(20_000).nullish(),
  requestNumber: z.string().max(100).nullish(),
  callerName: z.string().max(300).nullish(),
  callerPhone: z.string().max(100).nullish(),
  callerEmail: z.string().max(320).nullish(),
  callerAddress: z.string().max(1000).nullish(),
  category: z.enum(Constants.public.Enums.request_category).optional(),
  urgency: z.enum(Constants.public.Enums.request_urgency).optional(),
  source: z.enum(Constants.public.Enums.request_source).optional(),
  // Not a uuid schema: an unknown assignee keeps its own code, assignee_not_found.
  assignedTo: z.string().max(100).nullish(),
  receivedAt: z.string().max(64).nullish(),
  callbackDueAt: z.string().max(64).nullish(),
});
const createRequestArgumentsSchema = z.object({
  input: requestFieldsSchema.extend({
    clientId: blankableUuidSchema.optional(),
    contactId: blankableUuidSchema.optional(),
    siteId: blankableUuidSchema.optional(),
    equipmentId: blankableUuidSchema.optional(),
  }),
  // The key a dialog sends with every press of one opening: a retry under it
  // answers with what the first press wrote.
  attemptKey: uuidSchema.optional(),
});

export function isValidTimestamp(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

// The refusals of create_client_request, update_client_request,
// close_client_request and reopen_client_request, each an action failure code.
const REQUEST_WRITE_REFUSALS: ReadonlySet<string> = new Set([
  'invalid_input',
  'request_not_found',
  'not_authorized',
  'request_not_editable',
  'request_not_closed',
  'summary_required',
  'request_number_taken',
  'client_not_found',
  'site_requires_client',
  'site_not_found',
  'site_client_mismatch',
  'contact_requires_client',
  'contact_not_found',
  'contact_client_mismatch',
  'equipment_not_found',
  'equipment_requires_site',
  'equipment_client_mismatch',
  'equipment_site_mismatch',
  'equipment_not_active',
  'assignee_not_found',
]);

// The result of one request write function: the saved request, the refusal
// raised under the lock, or the action's own failure code for anything else.
export const requestWriteResult = rowWriteResultFor(REQUEST_WRITE_REFUSALS, (row: ClientRequestRow) => ({
  request: toClientRequest(row),
}));

// A capture that runs a WerkFlow KI approval also refuses with the approval's codes (app_private.consume_ai_approval).
const captureResult = rowWriteResultFor(
  new Set([
    ...REQUEST_WRITE_REFUSALS,
    'ai_approval_not_found',
    'ai_actor_without_access',
    'ai_approval_closed',
    'ai_approval_expired',
    'ai_approval_changed',
  ]),
  (row: ClientRequestRow) => ({ request: toClientRequest(row) }),
);

/** The WerkFlow KI approval a capture runs: its id is the capture's key, its arguments those it was approved with. */
type ApprovedCapture = { approvalId: string; arguments: Json };

type Caller = { orgId: string; userId: string; isManagerOrAbove: boolean };

/**
 * Captures a request; a retry under `attemptKey` answers with the request the
 * first capture made. The arguments are parsed before `resolveCaller`
 * establishes the caller. With `approval`, the capture runs that WerkFlow KI
 * approval under its id and its history row names the thread and tool call;
 * the database takes the approval only for the arguments it holds.
 */
export async function captureClientRequest(
  rawInput: unknown,
  rawAttemptKey: string | undefined,
  resolveCaller: () => Promise<{ success: true; context: Caller } | ActionFailure>,
  approval?: ApprovedCapture,
): Promise<ClientRequestResult> {
  const parsedArguments = createRequestArgumentsSchema.safeParse({
    input: rawInput,
    attemptKey: rawAttemptKey,
  });
  if (!parsedArguments.success) return { success: false, error: 'invalid_input' };
  const { input, attemptKey } = parsedArguments.data;
  const auth = await resolveCaller();
  if (!auth.success) return auth;
  const { orgId, userId, isManagerOrAbove } = auth.context;
  if (!isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const summary = input.summary.trim();
  if (!summary) return { success: false, error: 'summary_required' };

  const assignedTo = input.assignedTo?.trim() || null;
  if (assignedTo && !isUuid(assignedTo)) return { success: false, error: 'assignee_not_found' };

  if (input.receivedAt && !isValidTimestamp(input.receivedAt)) {
    return { success: false, error: 'invalid_received_at' };
  }
  if (input.callbackDueAt && !isValidTimestamp(input.callbackDueAt)) {
    return { success: false, error: 'invalid_callback_due_at' };
  }

  // One call checks the customer references, the Anlage, the assignee and the number
  // under lock, stores the request and records its 'created' history row, or
  // refuses with one of REQUEST_WRITE_REFUSALS and changes nothing. Under a
  // key it already stored, it returns that request.
  const outcome = await createSupabaseAdminClient().rpc(
    'create_client_request',
    rpcArgs('create_client_request', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_summary: summary,
      p_details: input.details?.trim() || null,
      p_request_number: input.requestNumber?.trim() || null,
      p_client_id: input.clientId?.trim() || null,
      p_site_id: input.siteId?.trim() || null,
      p_contact_id: input.contactId?.trim() || null,
      p_caller_name: input.callerName?.trim() || null,
      p_caller_phone: input.callerPhone?.trim() || null,
      p_caller_email: input.callerEmail?.trim() || null,
      p_caller_address: input.callerAddress?.trim() || null,
      p_category: input.category ?? 'sonstiges',
      p_urgency: input.urgency ?? 'normal',
      p_source: input.source ?? 'telefon',
      p_assigned_to: assignedTo,
      p_received_at: input.receivedAt || null,
      p_callback_due_at: input.callbackDueAt || null,
      p_equipment_id: input.equipmentId?.trim() || null,
      p_attempt_key: attemptKey ?? null,
      ...(approval ? { p_ai_approval_id: approval.approvalId, p_ai_arguments: approval.arguments } : {}),
    }),
  );
  const created = captureResult(outcome, 'create_failed', 'Error creating client request:');
  if (created.success) {
    captureUsage(orgId, 'request', 'started');
    // The capture dialog lives on the list, and the client navigates to the new
    // request next: this response renders the list, so Back restores it with the request.
    revalidatePath('/anfragen');
  }
  return created;
}
