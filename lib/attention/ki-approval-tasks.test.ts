import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { deriveKiApprovalTasks, pendingApprovalSetSchema } from './ki-approval-tasks';
import type { ManagerAttentionSetsRead } from './manager-sets';

const ORGANIZATION = '6e1d0c2a-4b3f-4e8a-9c7d-1a2b3c4d5e01';
const PROPOSAL = '6e1d0c2a-4b3f-4e8a-9c7d-1a2b3c4d5e02';
const context = {
  userId: '6e1d0c2a-4b3f-4e8a-9c7d-1a2b3c4d5e03',
  orgId: ORGANIZATION,
  role: 'buero',
  isManagerOrAbove: true,
} as const;

let released: string | undefined;
beforeEach(() => {
  released = process.env.AI_ORGANIZATION_IDS;
  process.env.AI_ORGANIZATION_IDS = ORGANIZATION;
});
afterEach(() => {
  if (released === undefined) delete process.env.AI_ORGANIZATION_IDS;
  else process.env.AI_ORGANIZATION_IDS = released;
});

const sets = (change: unknown): ManagerAttentionSetsRead => {
  const parsed = pendingApprovalSetSchema.parse({
    ai_approvals: [],
    ai_memory_proposals: [{ id: PROPOSAL, document: 'regeln', change, expires_at: '2026-12-24T09:00:00Z' }],
  });
  return Promise.resolve({
    failed: false,
    requests: [],
    accessProposals: [],
    accountDeletions: [],
    overdueJobs: [],
    dueMaintenance: [],
    orderExtras: [],
    visitReports: [],
    maintenanceLookaheadDays: 0,
    kiApprovals: parsed.ai_approvals,
    kiMemoryProposals: parsed.ai_memory_proposals,
  });
};

describe('a proposal for the organization memory in Aufgaben', () => {
  test('shows the line it replaces and the line it adds, and links to the review', async () => {
    const change = { aktion: 'ersetzen', alt: 'Erst spülen.', neu: 'Erst spülen, dann befüllen.' };
    const { tasks } = await deriveKiApprovalTasks(context, sets(change));
    expect(tasks).toEqual([
      {
        sourceType: 'ki_approval',
        sourceId: PROPOSAL,
        title: 'Vorschlag für das Wissen des Betriebs: Regeln',
        agentName: 'WerkFlow KI',
        href: '/einstellungen/organisation/ki-wissen',
        expiresAt: '2026-12-24T09:00:00Z',
        diff: { alt: 'Erst spülen.', neu: 'Erst spülen, dann befüllen.' },
      },
    ]);
  });

  test('a stored change the line rule refuses fails the set instead of showing a shorter list', () => {
    expect(() => sets({ aktion: 'hinzufuegen', alt: 'Erst spülen.' })).toThrow();
  });
});
