import { expect, test } from 'bun:test';
import { equipmentRecordActions } from '@/components/service/equipment-record';
import { EQUIPMENT_STATES, type EquipmentEvent } from '@/lib/installed-equipment/types';

const when = '2026-10-02T09:00:00.000Z';
const terminal: EquipmentEvent = {
  id: 'old',
  eventType: 'decommissioned',
  fromState: 'active',
  toState: 'decommissioned',
  effectiveAt: when,
  recordedAt: when,
  actorName: 'Büro',
  reason: null,
  correctsEventId: null,
  siteSnapshot: {},
  beforeSnapshot: null,
  afterSnapshot: {},
  subjectLabel: null,
  links: [],
};
const record = { state: 'decommissioned', archivedAt: null, voidedAt: null } as const;

test('only active or inactive equipment can be replaced, and only terminal or removed equipment archived', () => {
  for (const state of EQUIPMENT_STATES) {
    const actions = equipmentRecordActions({ ...record, state, events: [] });
    expect(actions.canReplace).toBe(state === 'active' || state === 'inactive');
    expect(actions.canToggleArchive).toBe(['removed', 'replaced', 'decommissioned'].includes(state));
    expect(actions.canEdit).toBe(true);
  }
});

test('archived equipment offers only restoration, voided equipment no lifecycle actions', () => {
  for (const state of EQUIPMENT_STATES) {
    for (const voidedAt of [null, when]) {
      const actions = equipmentRecordActions({
        ...record,
        state,
        archivedAt: voidedAt ? null : when,
        voidedAt,
        events: [terminal],
      });
      expect(actions).toEqual({
        canEdit: false,
        canReplace: false,
        canToggleArchive: !voidedAt,
        terminalEvent: undefined,
      });
    }
  }
});

test('correction targets only an uncorrected terminal event for the current state with a prior state', () => {
  const correction: EquipmentEvent = {
    ...terminal,
    id: 'correction',
    eventType: 'terminal_action_corrected',
    correctsEventId: terminal.id,
    toState: 'active',
  };
  const latest = { ...terminal, id: 'new' };
  expect(equipmentRecordActions({ ...record, events: [terminal, correction, latest] }).terminalEvent).toBe(
    latest,
  );
  expect(equipmentRecordActions({ ...record, events: [terminal, correction] }).terminalEvent).toBeUndefined();
  expect(
    equipmentRecordActions({ ...record, state: 'active', events: [terminal] }).terminalEvent,
  ).toBeUndefined();
  expect(
    equipmentRecordActions({ ...record, events: [{ ...terminal, fromState: null }] }).terminalEvent,
  ).toBeUndefined();
  const replacement: EquipmentEvent = { ...terminal, eventType: 'replaced', toState: 'replaced' };
  expect(equipmentRecordActions({ ...record, state: 'replaced', events: [replacement] }).terminalEvent).toBe(
    replacement,
  );
});
