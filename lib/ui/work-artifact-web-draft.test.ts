import { expect, test } from 'bun:test';
import { EMPTY_CONTENT, savedContent } from '@/components/auftraege/artifacts/work-artifact-content';
import { everyDraftField } from '@/lib/testing/fixtures/work-artifact-draft-content';
import { workArtifactDraftSchema } from '@werkflow/contracts/work-artifact-draft';
import { WORK_ARTIFACT_KINDS } from '@werkflow/contracts/work-artifact-types';

// The draft's schema refuses a field it does not know (decision record 0010, the amendment of
// 2026-12-22), so whatever the web editor writes must be a field it knows.

test('the draft schema takes every content the web editor writes: for each kind, filled in or as a new form opens', () => {
  for (const kind of WORK_ARTIFACT_KINDS) {
    const filled = savedContent(kind, everyDraftField);
    const opened = savedContent(kind, {
      ...EMPTY_CONTENT,
      performedWork: 'Brenner gereinigt',
      progress: 'Fertig',
      measurementLocation: 'Keller',
      measurementLines: [{ description: 'Rohr', quantity: '1', unit: 'piece' }],
      defectDescription: 'Ventil tropft',
      defectLocation: 'Keller',
      changeDescription: 'Zweites Ventil',
      changeReason: 'Kundenwunsch',
      requestedByContext: 'Erika Muster',
    });
    for (const content of [filled, opened]) {
      const parsed = workArtifactDraftSchema.parse({
        artifactId: '3d000000-0000-4000-8000-000000000011',
        revisionId: '3d000000-0000-4000-8000-000000000012',
        authorId: '3d000000-0000-4000-8000-000000000013',
        jobId: '3d000000-0000-4000-8000-000000000014',
        kind,
        visibility: 'internal_only',
        capturedAt: '2026-11-09T07:00:00.000Z',
        title: 'Heizung gewartet',
        content,
        photos: [],
      });
      expect<unknown>(parsed.content).toEqual(content);
    }
  }
});
