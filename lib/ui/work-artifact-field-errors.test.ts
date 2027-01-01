import { expect, test } from 'bun:test';
import {
  WORK_ARTIFACT_CONTROL_IDS,
  workArtifactDraftErrors,
} from '@/components/auftraege/artifacts/work-artifact-field-errors';
import { everyDraftField } from '@/lib/testing/fixtures/work-artifact-draft-content';

// „Als Entwurf speichern“ and the draft on the device save without the form's submit, where a date
// field refuses a mistyped year by itself.
test.each([
  ['site_diary', 'workDate'],
  ['work_report', 'visitStartedAt'],
  ['work_report', 'visitEndedAt'],
  ['work_report', 'nextVisitAt'],
  ['measurement', 'measurementDate'],
  ['defect', 'dueDate'],
  ['change_work', 'authorizedOn'],
] as const)('a %s is not saved with a year before 1900 in %s', (kind, field) => {
  const errorAt = (date: string) =>
    workArtifactDraftErrors(
      {
        kind,
        title: 'Heizung gewartet',
        capturedAt: '2026-11-09T07:00',
        content: { ...everyDraftField, [field]: date },
      },
      false,
    )[WORK_ARTIFACT_CONTROL_IDS[field]];
  expect(errorAt('0202-11-15T08:00')).toBe('Bitte wähle ein gültiges Datum.');
  expect(errorAt(everyDraftField[field])).toBeUndefined();
});

// The form focuses the first message of this map.
test('an early date and an empty location are named in the order of the form', () => {
  const errors = workArtifactDraftErrors(
    {
      kind: 'measurement',
      title: 'Heizung gewartet',
      capturedAt: '2026-11-09T07:00',
      // A draft needs a location once it has no position.
      content: {
        ...everyDraftField,
        measurementDate: '0202-11-15',
        measurementLocation: '',
        measurementLines: [],
      },
    },
    false,
  );
  expect(Object.keys(errors).filter((id) => errors[id])).toEqual([
    WORK_ARTIFACT_CONTROL_IDS.measurementDate,
    WORK_ARTIFACT_CONTROL_IDS.measurementLocation,
  ]);
});
