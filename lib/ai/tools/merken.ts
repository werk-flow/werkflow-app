import 'server-only';

import { isVisibleText, shownWithInvisibles } from '@/lib/ai/context';
import { changedNote, personMemoryChange } from '@/lib/ai/memory/note';
import { readPersonMemory } from '@/lib/ai/memory/person-memory';
import { AI_MEMORY_PAGE_TITLE } from '@/lib/ai/name';
import { type AiApprovalProposal, defineTool } from '@/lib/ai/tools/define-tool';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

// WerkFlow KI's memory of a person (werk-flow/werkflow-planning#538, B10 of #20):
// one capped tool that adds, replaces or removes one line of the caller's
// note. It only proposes: the card shows the change as a diff, and the
// note changes once the person approves it (decide_ai_card runs
// app_private.change_person_memory_from_ai_approval). The harness removes it
// for the rest of a turn that read untrusted text.

const REFUSALS = {
  not_found: 'Diese Zeile steht nicht in der Notiz.',
  too_large: 'Die Notiz ist voll. Entferne zuerst eine Zeile.',
} as const;

export const merken = defineTool({
  name: 'merken',
  label: 'Merken',
  description: 'Ändert eine Zeile der Notiz zur Person, nur auf ihren Wunsch. Keine Kundendaten.',
  input: personMemoryChange,
  roles: ['admin', 'buero', 'employee'],
  control: 'confirm',
  audit: 'domain_history',
  idempotency: 'approval_key',
  dataClasses: [],
  writesMemory: true,
  async execute(change, ctx) {
    const note = await readPersonMemory(createSupabaseAdminClient(), {
      organizationId: ctx.orgId,
      userId: ctx.userId,
    });
    if (note === 'load_failed') return { status: 'failed' };
    // The card shows the new line as the model will read it back: nothing hidden can reorder it (B8).
    if (change.neu !== undefined && !isVisibleText(change.neu))
      return { status: 'refused', message: 'Die neue Zeile enthält unsichtbare Zeichen.' };
    const changed = changedNote(note.content, change);
    if ('refused' in changed) return { status: 'refused', message: REFUSALS[changed.refused] };
    const card: AiApprovalProposal = {
      title: AI_MEMORY_PAGE_TITLE,
      kind: 'memory',
      fields: [
        ...(change.alt === undefined
          ? []
          : // The stored line keeps its exact value for the match; the card shows what it hides.
            [{ label: 'Entfällt', value: shownWithInvisibles(change.alt), change: 'removed' as const }]),
        ...(change.neu === undefined ? [] : [{ label: 'Neu', value: change.neu, change: 'added' as const }]),
      ],
    };
    return { status: 'confirm', card };
  },
  // The note's page follows the write live (ai_memories is published); no cached reader carries it.
  approved: () => undefined,
});
