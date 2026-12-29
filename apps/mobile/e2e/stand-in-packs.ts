import {
  fieldJobDocumentsSchema,
  fieldWorkPackSchema,
  type FieldJobDocuments,
  type FieldWorkPack,
} from '@werkflow/contracts/work-pack';
import type { FieldSyncToday } from '@werkflow/contracts/today';

// The work packs of the stand-in server's jobs: the first one is full, the second has nothing in it.

type Owner = { userId: string; organizationId: string };
const item = (n: number): string => `d0000000-0000-4000-8000-00000000000${n}`;
const none = { items: [], overflow: false };
const DOCUMENTS = [
  { id: item(1), name: 'Schaltplan Therme.pdf' },
  { id: item(2), name: 'Aufstellraum.jpg' },
];

const instruction = (
  n: number,
  content: string,
  more: Partial<FieldWorkPack['instructions']['items'][number]>,
) => ({
  id: item(n),
  content,
  itemKind: 'checklist',
  groupLabel: null,
  notes: null,
  requirementState: 'required',
  isCompleted: false,
  completionVersion: 1,
  ...more,
});
const material = (n: number, name: string, unit: string, plannedQuantity: number, takenQuantity: number) => ({
  id: item(n),
  itemId: item(n),
  name,
  unit,
  plannedQuantity,
  takenQuantity,
  jobTakenQuantity: takenQuantity,
  jobUsedQuantity: 0,
  jobReturnedQuantity: 0,
  preferredLocation: null,
  usedQuantity: 0,
  returnedQuantity: 0,
});

const FULL = {
  job: {
    requestedOutcome: 'Therme gewartet, Abgaswerte im Bericht.',
    priority: 'hoch',
    siteName: 'Haus Ahornweg',
    accessNotes: 'Schlüssel bei der Nachbarin, Hausnummer 9',
    contactName: 'Erika Beispiel',
    contactRole: 'Hausverwaltung',
    project: { id: item(9), name: 'Neubau Ahornweg', projectNumber: 'PRJ-1' },
  },
  executionState: 'in_progress',
  blockers: {
    items: [
      {
        id: item(1),
        kind: 'blocker',
        reason: 'material',
        details: 'Dichtung fehlt',
        nextReviewDate: '2026-12-28',
      },
    ],
    overflow: false,
  },
  instructions: {
    items: [
      instruction(1, 'Gasleitung auf Dichtheit geprüft', { isCompleted: true }),
      instruction(2, 'Abgaswerte gemessen', { notes: 'CO₂ und CO eintragen', groupLabel: 'Heizraum' }),
      instruction(3, 'Kundin eingewiesen', { itemKind: 'task', requirementState: 'optional' }),
    ],
    overflow: false,
  },
  evidence: {
    items: [
      { id: item(1), revisionId: item(1), kind: 'work_report', status: 'submitted', title: 'Wartung Therme' },
    ],
    overflow: false,
  },
  documents: { items: DOCUMENTS, overflow: false },
  materialLines: {
    items: [material(1, 'Dichtung 3/4 Zoll', 'piece', 2, 1), material(2, 'Kupferrohr 18 mm', 'meter', 4, 0)],
    overflow: true,
  },
};

/** The pack of one of the day's jobs, as the server confirms it now, with the reports the phone sent. The first job is the full one. */
export function packOf(
  assignment: FieldSyncToday['assignments'][number],
  { userId, organizationId }: Owner,
  full: boolean,
  reports: FieldWorkPack['evidence']['items'],
): FieldWorkPack {
  const { job, evidence, ...lists } = full ? FULL : { job: {}, evidence: none };
  // The schema drops what the day alone says of a job.
  return fieldWorkPackSchema.parse({
    version: '1',
    confirmedAt: new Date().toISOString(),
    // Not midnight, as with the day.
    validUntil: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
    userId,
    organizationId,
    job: {
      priority: 'mittel',
      plannedDate: null,
      plannedTime: null,
      ...assignment,
      project: assignment.project && { ...assignment.project, id: item(10) },
      ...job,
      id: assignment.jobId,
    },
    executionState: 'not_started',
    executionVersion: 0,
    nextAction: 'start',
    instructions: none,
    evidence: { ...evidence, items: [...reports, ...evidence.items] },
    documents: none,
    materialLines: none,
    ownTime: none,
    blockers: none,
    ...lists,
  });
}

/** The addresses of the first job's documents, each on `origin`. */
export const documentsOf = (origin: string, full: boolean): FieldJobDocuments =>
  fieldJobDocumentsSchema.parse({
    items: full
      ? DOCUMENTS.map(({ id, name }) => ({ id, name, signedUrl: `${origin}/stand-in/document` }))
      : [],
    overflow: false,
  });
