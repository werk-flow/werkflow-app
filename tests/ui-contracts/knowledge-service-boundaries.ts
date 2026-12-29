import type { OrganizationMemoryPage } from '@/lib/ai/memory/organization-memory';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

type MemoryActions = typeof import('@/lib/ai/memory/actions');

declare global {
  interface Window {
    knowledgeRead: OrganizationMemoryPage;
    failKnowledgeRead?: boolean;
  }
}

const rules = 'Notfälle zuerst einplanen.\nMaterial beim Auftrag erfassen.\nPreise vor dem Versand prüfen.';
const first = 'Notfälle zuerst einplanen.';
window.knowledgeRead ??= {
  documents: {
    betrieb: { content: '', version: 0, versions: [] },
    regeln: {
      content: rules,
      version: 2,
      versions: [
        { content: rules, version: 2, source: 'person', createdAt: '2026-12-04T10:00:00Z' },
        { content: first, version: 1, source: 'ki', createdAt: '2026-12-03T08:30:00Z' },
      ],
    },
  },
  proposals: [
    {
      id: 'one',
      document: 'betrieb',
      alt: null,
      neu: 'Wir arbeiten überwiegend im Kundendienst.',
      expiresAt: '2027-01-05T07:15:00Z',
    },
    {
      id: 'two',
      document: 'regeln',
      alt: first,
      neu: 'Notfälle noch am selben Tag einplanen.',
      expiresAt: '2027-01-06T15:00:00Z',
    },
  ],
};

export const decideOrganizationMemoryProposal: MemoryActions['decideOrganizationMemoryProposal'] = async (
  input,
) => {
  const refusal = await holdWrite('review-proposal', input);
  if (refusal === 'ai_disabled' || refusal === 'proposal_gone') {
    // The action reads the page again before it answers a refusal.
    window.knowledgeRead = structuredClone(window.knowledgeRead);
    window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
    return { success: false, error: refusal };
  }
  const read = window.knowledgeRead;
  window.knowledgeRead = {
    ...read,
    proposals: read.proposals.filter((item) => item.id !== input.proposalId),
  };
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, version: 1 };
};

export const saveOrganizationMemory: MemoryActions['saveOrganizationMemory'] = async (input) => {
  const refusal = await holdWrite('save-document', input);
  if (refusal === 'update_failed') return { success: false, error: refusal };
  const read = window.knowledgeRead;
  const note = read.documents[input.document];
  const version = note.version + 1;
  const content =
    'content' in input
      ? input.content
      : note.versions.find((kept) => kept.version === input.restoreVersion)?.content;
  if (content === undefined) return { success: false, error: 'memory_version_gone' };
  const source = 'content' in input ? 'person' : 'revert';
  const updated: typeof note = {
    content,
    version,
    versions: [{ content, version, source, createdAt: '2026-12-05T10:00:00Z' }, ...note.versions],
  };
  window.knowledgeRead = { ...read, documents: { ...read.documents, [input.document]: updated } };
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, version };
};
