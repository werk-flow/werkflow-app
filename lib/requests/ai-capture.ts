import 'server-only';

import { revalidatePath } from 'next/cache';

import type { ActionContext } from '@/lib/org/action-context';
import { captureUsage } from '@/lib/usage-statistics/capture';

// What follows an Anfrage WerkFlow KI's `anfrage_anlegen` captured once its
// author approved the card (werk-flow/werkflow-planning#536): the database
// wrote it from the approved arguments through create_client_request, the
// capture dialog's write function, and this does what the dialog's action
// does after its write.

/** Counts the started capture and renders the Anfragen list anew, as the capture dialog's action does. */
export function noteApprovedRequest(ctx: ActionContext): void {
  captureUsage(ctx.orgId, 'request', 'started');
  revalidatePath('/anfragen');
}
