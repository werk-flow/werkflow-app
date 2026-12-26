import { expect, test } from 'bun:test';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { NOTHING_SHOWN } from '@werkflow/domain/shown-clock-rule';
import type { ClockDeviceView, UnsentTimeEvent } from '@werkflow/domain/time-outbox';
import {
  chainPill,
  chainReason,
  chainStatus,
  chainSteps,
  clockHeading,
  deletionQuestion,
  eventLabel,
  eventTime,
} from './clock-messages';
import { runningWords } from './messages';

const END: UnsentTimeEvent = {
  operationId: '50000000-0000-4000-8000-0000000000c1',
  capturedAt: '2026-12-23T14:05:00.000Z',
  action: 'end',
  selection: null,
  expected: null,
  status: 'correction',
  code: 'device_clock_wrong',
};
const BREAK: UnsentTimeEvent = {
  ...END,
  operationId: '50000000-0000-4000-8000-0000000000c2',
  action: 'switch',
  selection: { kind: 'break', allocationKind: 'none' },
  status: 'held',
  code: null,
};
const viewOf = (...events: UnsentTimeEvent[]): ClockDeviceView => ({
  status: 'stopped',
  state: null,
  chainSegmentId: null,
  setAside: [],
  events,
});

test('without a clock the title invites to no start', () => {
  expect(clockHeading(null)).toEqual({ title: 'Zeiterfassung', description: null });
  expect(clockHeading(CLOCKED_OUT).title).toBe('Zeiterfassung starten');
});

test('notes of a wrong clock name every time in the question, because it is their only record', () => {
  const { message } = deletionQuestion(viewOf(END, BREAK), null);
  expect(message.split('\n')).toEqual([
    'Die 2 Stempelzeiten werden von diesem Gerät gelöscht und nicht erfasst.',
    '',
    'Erfassung beendet: 23.12.2026, 15:05',
    'Pause gestartet: 23.12.2026, 15:05',
  ]);
  expect(deletionQuestion(viewOf({ ...END, code: 'closed_period', status: 'failed' }), null).message).toBe(
    'Die Stempelzeit wird von diesem Gerät gelöscht und nicht erfasst.',
  );
});

test('each stop says its own reason, and the phone’s words name no step the phone does not have', () => {
  const reason = (change: Partial<UnsentTimeEvent>) => chainReason(viewOf({ ...END, ...change }), false);
  expect(reason({})).toContain('Neue Zeiten werden erst wieder erfasst');
  expect(reason({ code: 'correction_required' })).toContain('älter als 24 Stunden');
  expect(reason({ status: 'failed', code: 'closed_period' })).toContain('bereits abgeschlossen');
  const unreadable = reason({ status: 'unreadable', code: null });
  expect(unreadable).toContain('Aktualisiere die App');
  expect(unreadable).not.toContain('beiseite');
  expect(reason({ status: 'pending', code: null })).toContain('sobald es Netz hat');
});

test('a record in front of notes is settled first, and the notes’ own steps come after it', () => {
  const record: UnsentTimeEvent = { ...BREAK, status: 'unreadable' };
  const behindIt = viewOf(record, { ...END, status: 'correction' });
  expect(chainReason(behindIt, false)).toContain('Danach siehst du');
  expect(chainReason(behindIt, false)).not.toContain('Alle anderen Zeiten warten dahinter');
  expect(chainSteps(behindIt, null)).toBeNull();
  expect(chainSteps(viewOf(END), null)?.steps).toHaveLength(3);
});

test('times behind a clock nobody can read are never said to go out, and never to be deleted first', () => {
  const running = { ...WORKING, sessionId: '30000000-0000-4000-8000-000000000001' };
  const held = viewOf({ ...BREAK, expected: { sessionId: running.sessionId, version: 3 } }, BREAK);
  expect(chainStatus(held)).toBe('unreadable');
  expect(chainReason(held, false)).toBe(
    'Die gespeicherte Uhr auf diesem Gerät stammt aus einer anderen App-Version. Deine Zeiten bleiben gespeichert. Aktualisiere die App, damit es weitergeht.',
  );
  expect(chainSteps(held, running)).toBeNull();
});

test('an event says what the person did and when, in Berlin', () => {
  expect([eventLabel(BREAK), eventTime(BREAK)]).toEqual(['Pause gestartet', '23.12.2026, 15:05']);
  expect(eventLabel({ ...BREAK, status: 'unreadable' })).toBe('Nicht lesbare Stempelzeit');
});

test('the running clock’s question says that it runs on, and offers an end only where the phone can', () => {
  expect(runningWords({ canEnd: true, failed: false })).toEqual({
    title: 'Deine Zeiterfassung läuft noch',
    message: 'Sie läuft nach der Abmeldung weiter, bis du sie beendest.',
    propose: 'Erfassung beenden',
  });
  expect(runningWords({ canEnd: false, failed: false }).propose).toBeNull();
  expect(runningWords({ canEnd: true, failed: true }).message).toContain('konnte nicht beendet werden');
  expect(runningWords({ canEnd: false, failed: true }).message).toContain('läuft nach der Abmeldung weiter');
});

test('what waits in an app that is too old waits for the update, not for the network; a stop keeps its reason', () => {
  const waiting = viewOf({ ...BREAK, status: 'pending' });
  expect(chainPill(waiting, { ...NOTHING_SHOWN.shown, marker: 'sending' }, true)).toEqual({
    state: 'pending',
    label: 'Wartet auf Update',
  });
  expect([
    chainPill(waiting, NOTHING_SHOWN.shown, true).label,
    chainPill(waiting, NOTHING_SHOWN.shown, false).label,
  ]).toEqual(['Wartet auf Update', 'Wartet auf Netz']);
  expect(chainReason(waiting, true)).toContain('nach dem Update gesendet');
  expect(chainReason(waiting, true)).not.toContain('Netz');
  const stopped = viewOf({ ...END, status: 'correction' });
  expect([chainPill(stopped, NOTHING_SHOWN.shown, true).label, chainReason(stopped, true)]).toEqual([
    'Korrektur nötig',
    chainReason(stopped, false),
  ]);
});

test('only a failed time in an app that is too old says that it can be sent again after the update', () => {
  const says = (status: UnsentTimeEvent['status'], outdated: boolean, code = 'closed_period'): boolean =>
    chainReason(viewOf({ ...END, status, code }), outdated).includes(
      'Nach dem Update kannst du die Zeiten erneut senden.',
    );
  expect(says('failed', true)).toBe(true);
  expect(says('failed', false)).toBe(false);
  // Its reason says that the time can no longer be sent, and an update changes nothing about that.
  expect(says('failed', true, 'outside_recording_window')).toBe(false);
  for (const status of ['pending', 'held', 'conflict', 'correction', 'unreadable'] as const)
    expect(says(status, true), status).toBe(false);
});

test('an app that is too old promises no try now and names the update before the change of organization', () => {
  const reason = (code: string, outdated: boolean): string =>
    chainReason(viewOf({ ...END, status: 'failed', code }), outdated);
  expect(reason('expired', false)).toContain('WerkFlow versucht weiter, sie zu senden.');
  expect(reason('expired', true)).toBe(
    'Diese Zeiten warten seit mehr als 7 Tagen. Erst nach dem Update versucht WerkFlow wieder automatisch, sie zu senden. Du kannst schon jetzt eine Zeitkorrektur beantragen oder die Zeiten löschen.',
  );
  expect(reason('organization_mismatch', true)).toBe(
    'Diese Zeiten gehören zu einer anderen Organisation. Aktualisiere zuerst die App. Wechsle dann zur anderen Organisation und tippe auf „Erneut senden“.',
  );
});
