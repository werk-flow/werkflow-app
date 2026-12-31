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
});
