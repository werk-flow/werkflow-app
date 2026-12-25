// docs/features/employee-management.md, "Access and employment lifecycle": „Beschäftigung reaktivieren“
// says whether the entry date changes (werk-flow/werkflow-planning#1249).
import { expect, test } from 'bun:test';

import { employmentStepOptions } from '@/components/mitarbeiter/personnel-lifecycle-options';
import { allowedEmploymentSteps } from '@/lib/personnel/lifecycle-steps';

test('„Beschäftigung reaktivieren“ names the new entry date after an exit, and the kept one after „Inaktiv“', () => {
  const sentence = (state: 'exited' | 'inactive') =>
    employmentStepOptions(
      allowedEmploymentSteps({
        lifecycle: { state, scheduledState: null, scheduledFor: null },
        entryDate: '2020-01-01',
        exitDate: state === 'exited' ? '2026-05-31' : null,
        today: '2026-07-06',
      }),
    ).find(({ value }) => value === 'reactivate')?.description;
  expect(sentence('exited')).toBe(
    'Die Person ist sofort wieder aktiv beschäftigt, das gewählte Datum wird das neue Eintrittsdatum. Für die Zeit zwischen Austritt und Rückkehr entstehen keine Fehlstunden.',
  );
  expect(sentence('inactive')).toBe(
    'Die Person ist sofort wieder aktiv beschäftigt, das Eintrittsdatum bleibt.',
  );
});
