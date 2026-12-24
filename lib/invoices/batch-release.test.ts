import { expect, test } from 'bun:test';

import { batchOf, type ReleaseQueueEntry } from './batch-release';

function waiting(index: number, reasons: ReleaseQueueEntry['reasons'] = []): ReleaseQueueEntry {
  return {
    id: `98400000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    version: 3,
    submittedAt: `2037-11-19T08:${String(index).padStart(2, '0')}:00+00:00`,
    submittedByName: 'Max Mustermann',
    kind: 'rechnung',
    clientName: 'Hausverwaltung Lindenhof GmbH',
    recipientName: null,
    workLabel: null,
    grossCents: 12852,
    skonto: null,
    deductedInvoiceIds: [],
    reasons,
  };
}

test('a press takes the unremarkable drafts in submission order and leaves every unusual one', () => {
  const queue = [waiting(1), waiting(2, ['credit_line']), waiting(3), waiting(4, ['other_recipient'])];
  expect(batchOf(queue).map((entry) => entry.id)).toEqual([waiting(1).id, waiting(3).id]);
});

test('a press takes at most the 20 oldest unremarkable drafts; the next press takes the rest', () => {
  const queue = Array.from({ length: 23 }, (_, index) => waiting(index + 1));
  expect(batchOf(queue).map((entry) => entry.id)).toEqual(queue.slice(0, 20).map((entry) => entry.id));
  expect(batchOf(queue.slice(20))).toHaveLength(3);
});
