import { expect, test } from 'bun:test';
import { gateWords, outcomeView } from './outcome-messages';
import { DONE } from './visit-outcome/fixtures';
import type { StoredOutcome } from './visit-outcome/outcome-store';

const JOB_OPEN = { state: 'in_progress', timeStopped: false };
const outcome = (change: Partial<StoredOutcome>): StoredOutcome => ({
  jobId: DONE.jobId,
  operationId: 'e0000000-0000-4000-8000-000000000001',
  capturedAt: '2026-12-24T12:00:00.000Z',
  report: DONE,
  state: 'saved',
  reason: null,
  gates: [],
  since: '2026-12-24T12:00:00.000Z',
  ahead: [],
  ...change,
});
const stopped = (reason: string, state: string | null = 'in_progress') =>
  outcomeView(outcome({ state: 'stopped', reason, gates: ['open_blockers'] }), false, {
    ...JOB_OPEN,
    state,
  });

test('a report on the phone is told apart from one on its way, and nothing promises a send behind a closed app', () => {
  const saved = outcomeView(outcome({}), false, JOB_OPEN);
  expect(saved).toMatchObject({ label: 'Auf diesem Gerät gespeichert', steps: { send: 'now' } });
  expect(saved.hint).toEndWith('und die App offen ist.');
  expect(outcomeView(outcome({ state: 'sent' }), false, JOB_OPEN)).toMatchObject({
    label: 'Antwort fehlt noch',
    steps: { change: false, remove: false },
  });
});

test('it says what it waits for, and first what needs its person', () => {
  const waits = (ahead: StoredOutcome['ahead'], timeStopped = false) =>
    outcomeView(outcome({ ahead }), false, { ...JOB_OPEN, timeStopped });
  const time = { what: 'time', stopped: false } as const;
  const photos = { what: 'photos', stopped: false } as const;
  expect(waits([time, photos])).toMatchObject({ state: 'waiting' });
  expect(waits([time, photos]).hint).toContain('bis deine Zeiten übertragen sind');
  expect(waits([time, { what: 'photos', stopped: true }])).toMatchObject({ state: 'problem' });
  expect(waits([time, { what: 'photos', stopped: true }]).hint).toContain('Kläre zuerst das Foto.');
  expect(waits([time], true).hint).toContain('Öffne die Uhr');
  expect(waits([{ what: 'reports', stopped: false }, photos]).hint).toContain(
    'bis deine Arbeitsnachweise zu',
  );
  expect(waits([{ what: 'reports', stopped: true }, photos]).hint).toContain(
    'Kläre zuerst den Arbeitsnachweis.',
  );
  expect(waits([time, { what: 'material', stopped: true }]).hint).toContain('Kläre zuerst die Buchung.');
});

for (const state of ['saved', 'sent'])
  test(`a ${state} visit waiting for a decision offers a send only while decisions can go`, () => {
    const waiting = outcome({ state, ahead: [{ what: 'decisions', stopped: false }] });
    const view = outcomeView(waiting, false, JOB_OPEN);
    expect(view.state).toBe('waiting');
    expect(view.hint).toContain('Kundenentscheidungen');
    expect(view.steps.send).toBe('now');
    const stoppedDecision = outcome({ state, ahead: [{ what: 'decisions', stopped: true }] });
    expect(outcomeView(stoppedDecision, false, JOB_OPEN).steps.send).toBeNull();
    expect(
      outcomeView(outcome({ state, ahead: [{ what: 'reports', stopped: false }] }), false, JOB_OPEN).steps
        .send,
    ).toBe('now');
  });

test('each refusal offers only the steps that can help', () => {
  const steps = (reason: string, state?: string | null) => {
    const { change, send, remove } = stopped(reason, state).steps;
    return [change && 'change', send, remove && 'remove'].filter(Boolean).join(' ');
  };
  expect(steps('completion_blocked')).toBe('change again remove');
  expect(steps('version_conflict')).toBe('change again remove');
  expect(steps('something_new')).toBe('change again remove');
  expect(steps('invalid')).toBe('change remove');
  expect(steps('idempotency_conflict')).toBe('change remove');
  expect(steps('forbidden')).toBe('remove');
  expect(steps('not_found')).toBe('remove');
  expect(steps('office_changed')).toBe('change again remove');
  expect(steps('office_changed', 'handed_over')).toBe('remove');
  expect(stopped('completion_blocked').gates).toEqual(['open_blockers']);
  expect(stopped('version_conflict').gates).toEqual([]);
});

test('a conflict with the office names what the person reported and what the job says now', () => {
  const { hint } = stopped('office_changed', 'cancelled');
  expect(hint).toContain('Du hast „Erledigt“ gemeldet');
  expect(hint).toContain('steht jetzt auf „Storniert“');
});

test('„forbidden“ tells lost access from a job that was closed first, and names the day it leaves the phone', () => {
  expect(stopped('forbidden', null).hint).toStartWith('Du hast keinen Zugriff mehr');
  expect(stopped('forbidden', 'execution_complete').hint).toStartWith('Der Auftrag war schon geschlossen');
  expect(stopped('forbidden').hint).toEndWith('am 31.12.2026 von diesem Gerät gelöscht.');
});

test('each of the seven gates and an unknown one says who clears it', () => {
  const steps = [
    'open_required_instructions',
    'reopened_predecessors',
    'missing_evidence',
    'open_blockers',
    'open_completion_dependencies',
    'open_start_dependencies',
    'something_new',
  ].map((gate) => gateWords(gate, false).step);
  expect(steps).toEqual(['web', 'web', 'web', 'web', null, null, 'web']);
  expect(gateWords('running_clock', true).step).toBe('endTime');
  expect(gateWords('running_clock', false).step).toBeNull();
});

for (const state of ['saved', 'sent'])
  test(state + ' names the prerequisite even during a sending pass', () => {
    const waiting = (stopped: boolean) =>
      outcomeView(outcome({ state, ahead: [{ what: 'photos', stopped }] }), true, JOB_OPEN);
    expect(waiting(false).state).toBe('waiting');
    expect(waiting(false).hint).toContain('bis die Fotos');
    expect(waiting(true).hint).toContain('Kläre zuerst das Foto');
    if (state === 'sent') expect(waiting(true).steps).toEqual({ change: false, remove: false, send: null });
  });
