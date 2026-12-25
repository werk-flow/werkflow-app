// docs/features/employee-management.md, "Access and employment lifecycle": „Beschäftigung reaktivieren“
// says whether the entry date changes (werk-flow/werkflow-planning#1249).
import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';

import { employmentStepOptions } from '@/components/mitarbeiter/personnel-lifecycle-options';
import { lifecycleSteps } from '@/lib/personnel/lifecycle-step-reads';
import type { Tables } from '@werkflow/database-types';

const NEW_ENTRY_DATE =
  'Die Person ist sofort wieder aktiv beschäftigt, das gewählte Datum wird das neue Eintrittsdatum. Für die Zeit zwischen Austritt und Rückkehr entstehen keine Fehlstunden.';
const KEPT_ENTRY_DATE = 'Die Person ist sofort wieder aktiv beschäftigt, das Eintrittsdatum bleibt.';

const lifecycle = (state: 'exited' | 'inactive'): Tables<'personnel_employment_lifecycles'> => ({
  id: 'lifecycle',
  organization_id: 'org',
  employee_record_id: 'record',
  state,
  state_effective_on: '2026-05-01',
  scheduled_state: null,
  scheduled_for: null,
  replaced_entry_date: null,
  replaced_exit_date: null,
  version: 1,
  created_by: 'admin',
  updated_by: 'admin',
  created_at: '2026-05-01T08:00:00Z',
  updated_at: '2026-05-01T08:00:00Z',
});

// Shortly after midnight in Berlin, while UTC still has the day before.
beforeAll(() => {
  setSystemTime(new Date('2026-07-05T22:30:00Z'));
});
afterAll(() => {
  setSystemTime();
});

test.each([
  ['exited with a past exit date', 'exited', '2026-07-05', NEW_ENTRY_DATE],
  ['exited today', 'exited', '2026-07-06', KEPT_ENTRY_DATE],
  ['„Inaktiv“ with a past exit date', 'inactive', '2026-05-31', NEW_ENTRY_DATE],
  ['„Inaktiv“ without an exit date', 'inactive', null, KEPT_ENTRY_DATE],
] as const)('„Beschäftigung reaktivieren“ for a person %s', (_name, state, exitDate, sentence) => {
  const steps = lifecycleSteps({
    access: null,
    employment: lifecycle(state),
    isMember: true,
    hasAccessBlocker: false,
    entryDate: '2020-01-01',
    exitDate,
  });
  const reactivate = employmentStepOptions(steps.employment, steps.exitIsPast).find(
    ({ value }) => value === 'reactivate',
  );
  expect(reactivate?.description).toBe(sentence);
});
