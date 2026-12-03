import { describe, expect, test } from 'bun:test';

import { checkoutStateText } from './checkout';
import { StagingFailure, failureText, namedStep } from './runs';

describe('Checkout failure diagnostics', () => {
  test('prints only known invalid field names and state booleans, never typed values or page text', () => {
    const typed = 'Agenten-Test Teststraße 1';
    const line = checkoutStateText({
      checkout: true,
      enabled: false,
      busy: true,
      challenge: true,
      complete: true,
      invalid: ['postalCode', typed, '4242424242424242', 'cardNumber', 'postalCode', 'rk_test_MadeUp'],
    });
    expect(line).toBe(
      'checkout=true enabled=false busy=true challenge=true complete=true invalid=cardNumber,postalCode',
    );
    expect(line).not.toContain(typed);
    expect(line).not.toContain('4242424242424242');
    expect(line).not.toContain('rk_test_MadeUp');
  });

  test('keeps the failed step and browser action with Checkout state on the printed failure line', async () => {
    const failure = await namedStep(
      'submit reached onboarding',
      () => Promise.reject(new Error('expect(page).toHaveURL failed\nTyped: Teststraße 1')),
      async () =>
        checkoutStateText({
          checkout: false,
          enabled: true,
          busy: false,
          challenge: false,
          complete: true,
          invalid: [],
        }),
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(StagingFailure);
    expect(failureText(failure, [])).toBe(
      'submit reached onboarding: expect(page).toHaveURL failed (Error) checkout=false enabled=true busy=false challenge=false complete=true invalid=none',
    );
  });

  test('a failed diagnostic read preserves the original failure, and a passing step never reads it', async () => {
    let reads = 0;
    const details = async () => {
      reads++;
      throw new Error('provider text');
    };
    expect(await namedStep('loaded', async () => 'ok', details)).toBe('ok');
    expect(reads).toBe(0);
    const failure = await namedStep(
      'loaded',
      () => Promise.reject(new Error('page.goto: failed')),
      details,
    ).catch((error: unknown) => error);
    expect(failureText(failure, [])).toBe('loaded: page.goto failed (Error) diagnostics=false');
    expect(reads).toBe(1);
  });
});
