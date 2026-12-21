import 'server-only';

import { isVisibleText } from '@/lib/ai/context';
import { ORGANIZATION_MEMORY_CAP_BYTES, changedNote, organizationMemoryChange } from '@/lib/ai/memory/note';
import { readOrganizationMemory } from '@/lib/ai/memory/organization-memory';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';

// WerkFlow KI's memory of the organization (werk-flow/werkflow-planning#539, B6 and B10 of #20):
// one capped tool that proposes adding, replacing or removing one line of
// `betrieb.md` or `regeln.md`. It writes only a proposal, which waits for any
// Admin or Büro member to take it over or reject it in Aufgaben and on the
// settings page (public.decide_organization_memory_proposal). An employee
// never gets it and the database refuses one; the harness removes it for the
// rest of a turn that read untrusted text.

const REFUSALS = {
  not_found: 'Diese Zeile steht nicht im Wissen des Betriebs.',
  too_large: 'Das Wissen des Betriebs ist voll. Admin oder Büro müssen zuerst eine Zeile entfernen.',
} as const;

/** What the model reads back once the proposal waits. */
const RECEIPT = { vorschlag: 'wartet auf Admin oder Büro' };
const RECEIPT_BYTES = new TextEncoder().encode(JSON.stringify(RECEIPT)).length;

const PROPOSAL_REFUSALS: Readonly<Record<string, string>> = {
  ai_memory_proposals_full: 'Es warten schon zehn Vorschläge. Admin oder Büro müssen sie zuerst prüfen.',
};

export const betriebMerken = defineTool({
  name: 'betrieb_merken',
  label: 'Für den Betrieb vorschlagen',
  doing: () => 'Schreibt einen Vorschlag für den Betrieb',
  description:
    'Schlägt eine Zeile für das Wissen des ganzen Betriebs vor; Admin oder Büro prüfen sie. Sag, dass es für alle gilt. Keine Kundendaten.',
  input: organizationMemoryChange,
  roles: ['admin', 'buero'],
  control: 'draft',
  audit: 'domain_history',
  idempotency: 'call_key',
  dataClasses: [],
  writesMemory: true,
  async execute({ dokument, ...written }, ctx, run) {
    // Composed as the documents are stored and as the model reads them (NFC), so a line matches.
    const change = {
      ...written,
      ...(written.alt === undefined ? {} : { alt: written.alt.normalize('NFC') }),
      ...(written.neu === undefined ? {} : { neu: written.neu.normalize('NFC') }),
    };
    // Composing can lengthen a line (U+0958 becomes two code units). The settings page and Aufgaben
    // read a stored change with this schema and fail the whole queue on one they cannot read.
    if (!organizationMemoryChange.safeParse({ dokument, ...change }).success)
      return { status: 'refused', message: 'Die Zeile ist zu lang. Schreib sie kürzer.' };
    // A reviewer reads each line as the model wrote it: nothing hidden may reorder it (B8).
    if ([change.alt, change.neu].some((line) => line !== undefined && !isVisibleText(line)))
      return { status: 'refused', message: 'Die Zeile enthält unsichtbare Zeichen.' };
    const admin = createSupabaseAdminClient();
    const memory = await readOrganizationMemory(admin, ctx.orgId, run.signal);
    if (memory === 'load_failed') return { status: 'failed' };
    const changed = changedNote(memory[dokument], change, ORGANIZATION_MEMORY_CAP_BYTES);
    if ('refused' in changed) return { status: 'refused', message: REFUSALS[changed.refused] };
    // A proposal the answer could not report, or one after a stop, a switch-off or a lowered role
    // during the read, would wait unseen: it is never written.
    if (run.remainingResultBytes() < RECEIPT_BYTES)
      return {
        status: 'refused',
        message: 'Diese Antwort hat keinen Platz mehr. Frag in einer neuen Nachricht.',
      };
    if (!(await run.admit())) return { status: 'failed' };
    const { error } = await admin
      .rpc(
        'propose_organization_memory',
        rpcArgs('propose_organization_memory', {
          p_organization_id: ctx.orgId,
          p_user_id: ctx.userId,
          p_thread_id: run.threadId,
          p_call_key: run.callKey,
          p_document: dokument,
          p_change: change,
        }),
      )
      .abortSignal(run.signal);
    if (!error) return { status: 'ok', value: RECEIPT };
    const message = PROPOSAL_REFUSALS[error.message];
    if (message) return { status: 'refused', message };
    if (error.message === 'not_authorized' || error.message === 'ai_actor_without_access')
      return { status: 'refused' };
    logError('betriebMerken: proposal failed', error);
    return { status: 'failed' };
  },
});
