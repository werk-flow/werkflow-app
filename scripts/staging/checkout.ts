import type { Page } from '@playwright/test';

import { checkoutStateText } from '../../lib/testing/staging/checkout';

/** Reads only fixed field names and booleans. Never reads input values, error copy or headers. */
export async function checkoutFailureDetails(page: Page): Promise<string> {
  const frames = await Promise.all(
    page.frames().map(async (frame) => {
      try {
        return await frame.evaluate(() => {
          const visible = (element: Element) => element.checkVisibility();
          const fields: Record<string, string> = {
            cardNumber: '#cardNumber, [name="cardNumber"], [autocomplete~="cc-number"]',
            cardExpiry: '#cardExpiry, [name="cardExpiry"], [autocomplete~="cc-exp"]',
            cardCvc: '#cardCvc, [name="cardCvc"], [autocomplete~="cc-csc"]',
            iban: '#iban, [name="iban"]',
            name: '#billingName, [name="billingName"], [name="name"], [autocomplete~="name"]',
            email: '#email, [name="email"], [autocomplete~="email"]',
            addressLine1:
              '#billingAddressLine1, [name="billingAddressLine1"], [name="addressLine1"], [autocomplete~="address-line1"]',
            addressLine2:
              '#billingAddressLine2, [name="billingAddressLine2"], [name="addressLine2"], [autocomplete~="address-line2"]',
            postalCode:
              '#billingPostalCode, [name="billingPostalCode"], [name="postalCode"], [autocomplete~="postal-code"]',
            city: '#billingLocality, [name="billingLocality"], [name="city"], [autocomplete~="address-level2"]',
            country: '#billingCountry, [name="billingCountry"], [name="country"], [autocomplete~="country"]',
          };
          const invalid = Object.entries(fields).flatMap(([name, selector]) =>
            [...document.querySelectorAll(selector)].some(
              (element) =>
                visible(element) &&
                (element.matches(':invalid') ||
                  element.closest('[aria-invalid="true"], [class*="--invalid"]') !== null),
            )
              ? [name]
              : [],
          );
          const buttons = [...document.querySelectorAll('button')].filter(
            (button) =>
              visible(button) &&
              (button.classList.contains('SubmitButton') ||
                button.textContent?.includes('Kostenpflichtig abonnieren')),
          );
          const enabled = buttons.some(
            (button) => !button.disabled && button.getAttribute('aria-disabled') !== 'true',
          );
          const busy = buttons.some(
            (button) =>
              button.getAttribute('aria-busy') === 'true' ||
              button.matches('[class*="--processing"], [class*="--loading"]') ||
              [
                ...button.querySelectorAll(
                  '[role="progressbar"], [class*="spinner" i], [class*="loading" i]',
                ),
              ].some(visible),
          );
          const challenge = [...document.querySelectorAll('iframe')].some((iframe) =>
            /challenge|captcha|3ds|three.?d.?secure|acs/i.test(
              [iframe.getAttribute('src'), iframe.name, iframe.title].join(' '),
            ),
          );
          return { invalid, enabled, busy, challenge };
        });
      } catch {
        // A detached or closed frame makes the snapshot incomplete, without hiding the step failure.
        return null;
      }
    }),
  );
  return checkoutStateText({
    checkout: /^https:\/\/checkout\.stripe\.com\//.test(page.url()),
    enabled: frames.some((frame) => frame?.enabled),
    busy: frames.some((frame) => frame?.busy),
    challenge: frames.some((frame) => frame?.challenge),
    complete: frames.every((frame) => frame !== null),
    invalid: frames.flatMap((frame) => frame?.invalid ?? []),
  });
}
