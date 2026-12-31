import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { instructionHistory } from '@/components/auftraege/instructions/job-instruction-item-row';
import { sanitizeFieldInstructionItem } from '@/lib/jobs/field-work-pack';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';

const STAMP = '2026-08-20T08:00:00.000Z';

test('the field view shows a person without a name as „Unbekannt“, never by their email', () => {
  const nameless = {
    userId: 'user-1',
    firstName: null,
    lastName: null,
    email: 'ohne.namen@example.test',
    avatarPath: 'avatars/ohne-namen.png',
  };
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
  };

  const history = renderToStaticMarkup(instructionHistory(sanitizeFieldInstructionItem(item)));

  expect(history).toContain('Erstellt von Unbekannt ·');
  expect(history).toContain('Zuletzt erledigt von Unbekannt ·');
});
