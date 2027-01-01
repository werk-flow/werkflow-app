import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { instructionHistory } from '@/components/auftraege/instructions/job-instruction-item-row';
import { sanitizeFieldInstructionItem } from '@/lib/jobs/field-work-pack';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';

const STAMP = '2026-08-20T08:00:00.000Z';
const nameless = {
  userId: 'user-1',
  firstName: null,
  lastName: null,
  email: 'ohne.namen@example.test',
  avatarPath: 'avatars/ohne-namen.png',
};

/** What the field view says of a finished step. */
function historyOf(changes: Partial<JobInstructionItemWithDetails>): string {
  const item: JobInstructionItemWithDetails = {
    id: 'item-1',
    organizationId: 'org-1',
    jobId: 'job-1',
    projectId: null,
    itemKind: 'task',
    requirementState: 'required',
    groupLabel: null,
    notes: null,
    templateApplicationId: null,
    sourceTemplateItemId: null,
    content: 'Anlage absperren',
    sortOrder: 0,
    isCompleted: true,
    completionVersion: 1,
    createdBy: 'user-1',
    createdAt: STAMP,
    updatedAt: STAMP,
    lastStatusChangedBy: 'user-1',
    lastStatusChangedAt: STAMP,
    creator: nameless,
    lastStatusChangedByProfile: nameless,
    evidenceRequirements: [],
    predecessors: [],
    ...changes,
  };
  return renderToStaticMarkup(instructionHistory(sanitizeFieldInstructionItem(item)));
}

test('the field view shows a person without a name as „Unbekannt“, never by their email', () => {
  const history = historyOf({});

  expect(history).toContain('Erstellt von Unbekannt ·');
  expect(history).toContain('Zuletzt erledigt von Unbekannt ·');
});

test('a step a colleague opened again still names its author, and the colleague only for the change', () => {
  const history = historyOf({
    isCompleted: false,
    creator: { ...nameless, firstName: 'Anne' },
    lastStatusChangedBy: 'user-2',
    lastStatusChangedByProfile: { ...nameless, userId: 'user-2', firstName: 'Otto' },
  });

  expect(history).toContain('Erstellt von Anne ·');
  expect(history).toContain('Zuletzt offen von Otto ·');
});
