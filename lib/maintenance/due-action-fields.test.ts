import { describe, expect, test } from 'bun:test';

import {
  dueActionErrorsById,
  dueActionReasonRequired,
  dueActionRefusal,
  dueActionRefusalHolds,
  missingDueActionFields,
  type MaintenanceDueActionValues,
} from './due-action-fields';

const VALUES: MaintenanceDueActionValues = {
  action: 'visit_missed',
  reason: '',
  date: '2026-11-20',
  time: '08:00',
  durationHours: '2',
  scopeOutcome: 'complete',
  completedOn: '2026-11-14',
  evidenceIds: [],
  serviceCaseId: '',
  missedReason: 'customer_absent',
  defectsText: '',
  nextAction: null,
  nextActionOwnerId: '',
  nextActionTargetDate: '',
  nextActionNote: '',
};

const missing = (values: MaintenanceDueActionValues) =>
  missingDueActionFields(values, dueActionReasonRequired(values));

describe('the due action dialog asks only for what the chosen action sends', () => {
  test('a missed visit needs a note only for „Anderer Grund“', () => {
    expect(missing(VALUES)).toEqual({});
    expect(missing({ ...VALUES, missedReason: 'other' })).toHaveProperty('reason');
    expect(missing({ ...VALUES, missedReason: 'other', reason: 'Schlüssel fehlte' })).toEqual({});
  });

  test('a filled note under three characters is marked where the dialog shows it', () => {
    expect(missing({ ...VALUES, reason: 'ab' })).toHaveProperty('reason');
  });

  test('a short note left from another action never blocks scheduling, which hides it', () => {
    expect(missing({ ...VALUES, action: 'schedule', reason: 'ab' })).toEqual({});
  });

  test('an unfinished visit marks its Mängel, next step, owner and target date, Mängel first', () => {
    const unfinished: MaintenanceDueActionValues = {
      ...VALUES,
      action: 'complete',
      scopeOutcome: 'unresolved',
      evidenceIds: ['revision'],
      reason: 'Nicht erledigt',
    };
    const errors = missing(unfinished);
    expect(Object.keys(errors).sort()).toEqual(['defects', 'nextAction']);
    expect(Object.entries(dueActionErrorsById(errors)).find(([, error]) => error)?.[0]).toBe('due-defects');
    const named: MaintenanceDueActionValues = {
      ...unfinished,
      defectsText: 'Brenner zündet verzögert\n\n',
      nextAction: 'return_visit',
    };
    expect(Object.keys(missing(named)).sort()).toEqual(['nextActionOwnerId', 'nextActionTargetDate']);
    expect(
      missing({ ...named, nextActionOwnerId: 'owner', nextActionTargetDate: '2026-11-14' }),
    ).toHaveProperty('nextActionTargetDate');
    expect(missing({ ...named, nextActionOwnerId: 'owner', nextActionTargetDate: '2026-11-30' })).toEqual({});
    expect(missing({ ...named, nextAction: 'none' })).toEqual({
      nextActionNote: 'Bitte begründe mit mindestens 3 Zeichen, warum nichts folgt.',
    });
    expect(missing({ ...named, defectsText: 'ab' })).toHaveProperty('defects');
    expect(missing({ ...named, nextAction: 'none', nextActionNote: 'x'.repeat(1001) })).toHaveProperty(
      'nextActionNote',
    );
  });

  test('a failed submit goes through the fields in the order the dialog shows them', () => {
    const everything = missing({
      ...VALUES,
      action: 'complete',
      completedOn: '',
      scopeOutcome: 'partial',
      nextAction: 'return_visit',
      reason: 'ab',
    });
    const marked = Object.entries(dueActionErrorsById(everything)).filter(([, error]) => error);
    expect(marked.map(([id]) => id)).toEqual([
      'due-completed',
      'due-defects',
      'due-next-action-date',
      'due-next-action-owner',
      'due-evidence',
      'due-reason',
    ]);
  });

  test('a refusal belongs to the field it is about, any other failure to none', () => {
    expect(dueActionRefusal('maintenance_completion_date_invalid', VALUES)?.field).toBe('completedOn');
    expect(dueActionRefusal('maintenance_due_evidence_mismatch', VALUES)?.field).toBe('evidenceIds');
    expect(dueActionRefusal('maintenance_next_action_owner_invalid', VALUES)?.field).toBe(
      'nextActionOwnerId',
    );
    expect(dueActionRefusal('owner_not_found', VALUES)?.field).toBe('nextActionOwnerId');
    expect(dueActionRefusal('maintenance_return_date_taken', VALUES)?.field).toBe('nextActionTargetDate');
    expect(dueActionRefusal('maintenance_stale_version', VALUES)).toBeNull();
  });

  test('a refusal ends with the choice it was about and survives every other change', () => {
    const sent: MaintenanceDueActionValues = {
      ...VALUES,
      action: 'complete',
      scopeOutcome: 'partial',
      nextAction: 'warranty_check',
    };
    const owner = dueActionRefusal('maintenance_next_action_owner_invalid', sent);
    const date = dueActionRefusal('maintenance_next_action_date_invalid', sent);
    if (!owner || !date) throw new Error('Both codes name a field.');
    expect(dueActionRefusalHolds(owner, { ...sent, reason: 'Notiz' })).toBe(true);
    expect(dueActionRefusalHolds(owner, { ...sent, nextAction: 'return_visit' })).toBe(true);
    expect(dueActionRefusalHolds(owner, { ...sent, nextActionOwnerId: 'other' })).toBe(false);
    expect(dueActionRefusalHolds(date, { ...sent, nextActionOwnerId: 'other' })).toBe(true);
    // The date is judged against the completion and by the kind of the step.
    expect(dueActionRefusalHolds(date, { ...sent, completedOn: '2026-11-13' })).toBe(false);
    expect(dueActionRefusalHolds(date, { ...sent, nextAction: 'return_visit' })).toBe(false);
    // Without an owned next step the dialog shows neither field, so no refusal can stand there.
    for (const refusal of [owner, date]) {
      expect(dueActionRefusalHolds(refusal, { ...sent, scopeOutcome: 'complete' })).toBe(false);
      expect(dueActionRefusalHolds(refusal, { ...sent, nextAction: 'none' })).toBe(false);
    }
  });

  test('a complete visit asks for no Mängel and no next step', () => {
    expect(missing({ ...VALUES, action: 'complete', evidenceIds: ['revision'], reason: 'Erledigt' })).toEqual(
      {},
    );
  });
});
