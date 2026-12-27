import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { requireManagerAndClient } from '@/lib/clients/manager-access';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { isCallbackOverdue, type RequestStatus } from './types';

/** One open Anfrage as the customer's page lists it. */
export type OpenClientRequest = {
  id: string;
  requestNumber: string | null;
  summary: string;
  status: RequestStatus;
  receivedAt: string;
  callbackDueAt: string | null;
  /** The promised callback had passed when the page was read. */
  callbackOverdue: boolean;
};

/** The customer's Anfragen nobody has closed or converted yet, newest first. */
export async function getOpenRequestsForClient(
  rawClientId: string,
): Promise<ActionResult<{ requests: OpenClientRequest[] }>> {
  const clientId = uuidSchema.safeParse(rawClientId);
  if (!clientId.success) return { success: false, error: 'invalid_client' };
  const auth = await requireManagerAndClient(clientId.data);
  if (!auth.success) return auth;
  const { admin, orgId } = auth.context;
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('client_requests')
        .select('id, request_number, summary, status, received_at, callback_due_at')
        .eq('organization_id', orgId)
        .eq('client_id', clientId.data)
        .in('status', ['offen', 'in_klaerung'])
        .order('received_at', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logReadFailure('getOpenRequestsForClient: read failed', error);
    return { success: false, error: 'load_failed' };
  }
  const readAt = new Date();
  return {
    success: true,
    requests: data.map((row) => ({
      id: row.id,
      requestNumber: row.request_number,
      summary: row.summary,
      status: row.status,
      receivedAt: row.received_at,
      callbackDueAt: row.callback_due_at,
      callbackOverdue: isCallbackOverdue({ status: row.status, callbackDueAt: row.callback_due_at }, readAt),
    })),
  };
}
