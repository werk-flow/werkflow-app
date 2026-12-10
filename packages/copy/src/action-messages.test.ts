import { expect, test } from 'bun:test';
import { SHARED_FAILURE_MESSAGES, describeFailure, type FailureFacts } from './action-messages';

// The map's type, a Record over SharedFailureCode, makes a missing or extra code a compile error.
test('every shared failure code has one German sentence', () => {
  for (const [code, message] of Object.entries(SHARED_FAILURE_MESSAGES)) {
    expect(message, code).toMatch(/^\p{Lu}.*[.!?]$/u);
    expect(message, `${code} must not echo the code`).not.toContain(code);
  }
});

test('the area wording wins, then the shared sentence, then the fallback', () => {
  const areaMessages = { invalid_input: 'Bitte gib einen Namen ein.', name_taken: 'Der Name ist vergeben.' };
  expect(describeFailure('invalid_input', areaMessages, 'Fehler.')).toBe('Bitte gib einen Namen ein.');
  expect(describeFailure('name_taken', areaMessages, 'Fehler.')).toBe('Der Name ist vergeben.');
  expect(describeFailure('period_closed', areaMessages, 'Fehler.')).toBe(
    SHARED_FAILURE_MESSAGES.period_closed,
  );
  expect(describeFailure('insert_failed', areaMessages, 'Fehler.')).toBe('Fehler.');
  // An inherited object key is not a message.
  expect(describeFailure('toString', {}, 'Fehler.')).toBe('Fehler.');
});

test('an area sentence can name the facts a failure carries beside its code', () => {
  const areaMessages = {
    name_taken: (failure: FailureFacts) =>
      typeof failure['name'] === 'string' ? `Der Name „${failure['name']}“ ist vergeben.` : null,
    invalid_input: () => null,
  };
  expect(describeFailure({ error: 'name_taken', name: 'Mia' }, areaMessages, 'Fehler.')).toBe(
    'Der Name „Mia“ ist vergeben.',
  );
  // A missing fact, or only the code, falls back to the shared sentence and then the fallback.
  expect(describeFailure('name_taken', areaMessages, 'Fehler.')).toBe('Fehler.');
  expect(describeFailure({ error: 'invalid_input' }, areaMessages, 'Fehler.')).toBe(
    SHARED_FAILURE_MESSAGES.invalid_input,
  );
});
