// Isolated stand-in for `@/lib/ai/memory/actions`: „Was WerkFlow KI sich merkt“
// reads this note as route props, a save waits in the write gate until the
// spec answers it, and the route render its response carries follows at once.
import type { SavePersonMemoryResult, savePersonMemory as save } from '@/lib/ai/memory/actions';
import type { PersonMemory, PersonMemoryVersion } from '@/lib/ai/memory/person-memory';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

declare global {
  interface Window {
    uiContractMemory: PersonMemory & { versions: PersonMemoryVersion[] };
    /** When set, a save answers first and its route render waits until the spec calls the release. */
    uiContractMemoryRefreshLate: boolean;
    uiContractMemoryReleaseRefresh: (() => void) | null;
    /** When set, the route's read of the note fails, as readOwnPersonMemory's load_failed does. */
    uiContractMemoryReadFails: boolean;
  }
}

const FIRST = 'Kurze Antworten, bitte.';
window.uiContractMemoryRefreshLate = false;
window.uiContractMemoryReleaseRefresh = null;
window.uiContractMemoryReadFails = false;
window.uiContractMemory = {
  content: FIRST,
  version: 1,
  versions: [{ version: 1, content: FIRST, source: 'person', createdAt: '2026-12-04T09:00:00.000Z' }],
};

/** Writes the note over the version it names, as save_person_memory does, and renders the route. */
export async function savePersonMemory(input: Parameters<typeof save>[0]): Promise<SavePersonMemoryResult> {
  const refusal = await holdWrite('save-person-memory', input);
  if (refusal === 'update_failed') return { success: false, error: 'update_failed' };
  if (refusal !== null) throw new Error(`Unknown refusal ${refusal}`);
  const stored = window.uiContractMemory;
  if (input.expectedVersion !== stored.version) return { success: false, error: 'memory_changed' };
  // A version the retention job removed refuses as save_person_memory does; an empty one restores.
  const content =
    'content' in input
      ? input.content
      : stored.versions.find((kept) => kept.version === input.restoreVersion)?.content;
  if (content === undefined) return { success: false, error: 'memory_version_gone' };
  const version = stored.version + 1;
  const createdAt = `2026-12-04T10:00:${String(version).padStart(2, '0')}.000Z`;
  const source = 'content' in input ? 'person' : 'revert';
  window.uiContractMemory = {
    content,
    version,
    versions: [{ version, content, source, createdAt }, ...stored.versions],
  };
  const refresh = () => window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  if (window.uiContractMemoryRefreshLate) window.uiContractMemoryReleaseRefresh = refresh;
  else refresh();
  return { success: true, version };
}
