import type { FrameLocator, Locator, Page } from '@playwright/test';

import { checkoutStateText } from '../../lib/testing/staging/checkout';

/** A diagnostic must not keep the original failure and cleanup waiting on an unresponsive frame. */
const DIAGNOSTIC_DEADLINE_MS = 1_000;
const CHECKOUT_URL = /^https:\/\/checkout\.stripe\.com\//;

/** Reads only fixed field names and booleans. Never reads input values, error copy or headers. */
export async function checkoutFailureDetails(
  page: Page,
  form: FrameLocator,
  submit: Locator,
): Promise<string> {
  const checkout = CHECKOUT_URL.test(page.url());
  if (!checkout)
    return checkoutStateText({
      checkout,
      enabled: false,
      busy: false,
      challenge: false,
      complete: true,
      invalid: [],
    });
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const unavailableText = () => `checkout=${CHECKOUT_URL.test(page.url())} diagnostics=false`;
    const unavailable = new Promise<string>((resolve) => {
      deadline = setTimeout(() => resolve(unavailableText()), DIAGNOSTIC_DEADLINE_MS);
    });
    return await Promise.race([checkoutSnapshot(page, form, submit).catch(unavailableText), unavailable]);
  } finally {
    clearTimeout(deadline);
  }
}

async function checkoutSnapshot(page: Page, form: FrameLocator, submit: Locator): Promise<string> {
  const [controls, challenges] = await Promise.all([
    checkoutControls(form, submit).catch(
      () => /* -- Null marks incomplete diagnostics and prevents checkout readiness. */ null,
    ),
    Promise.all(
      page.frames().map((frame) =>
        frame
          .evaluate(() =>
            [...document.querySelectorAll('iframe')].some((iframe) => {
              const source = new URL(iframe.src || 'about:blank', document.baseURI);
              const identifiers = [source.hostname, source.pathname, iframe.name, iframe.title].join(' ');
              return /(?:^|[/. _-])(?:challenge|hcaptcha|recaptcha|captcha|3ds2?|3[- ]?d[- ]?secure|three[- ]?ds2?|three[- ]?d[- ]?secure|acs)(?:$|[/. _-])/i.test(
                identifiers,
              );
            }),
          )
          .catch(() => /* -- Null marks incomplete diagnostics and prevents checkout readiness. */ null),
      ),
    ),
  ]);
  // Navigation during the read invalidates the snapshot too.
  if (!CHECKOUT_URL.test(page.url())) return 'checkout=false diagnostics=false';
  return checkoutStateText({
    checkout: true,
    invalid: controls?.invalid ?? [],
    enabled: controls?.enabled ?? false,
    busy: controls?.busy ?? false,
    challenge: challenges.some(Boolean),
    complete: controls !== null && challenges.every((challenge) => challenge !== null),
  });
}

async function checkoutControls(form: FrameLocator, submit: Locator) {
  if (!(await form.owner().isVisible())) return { invalid: [], enabled: false, busy: false };
  const [invalid, busy, enabled] = await Promise.all([
    form.locator('body').evaluateAll((bodies) => {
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
      return Object.entries(fields).flatMap(([name, selector]) =>
        bodies.some((body) =>
          [...body.querySelectorAll(selector)].some(
            (element) =>
              element.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
              (element.matches(':invalid') ||
                element.closest('[aria-invalid="true"], [class*="--invalid"]') !== null),
          ),
        )
          ? [name]
          : [],
      );
    }),
    submit.evaluateAll((buttons) =>
      buttons.some(
        (button) =>
          button.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
          (button.getAttribute('aria-busy') === 'true' ||
            button.matches('[class*="--processing"], [class*="--loading"]') ||
            [
              ...button.querySelectorAll('[role="progressbar"], [class*="spinner" i], [class*="loading" i]'),
            ].some((spinner) => spinner.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }))),
      ),
    ),
    submit.isVisible().then((visible) => (visible ? submit.isEnabled() : false)),
  ]);
  return { invalid, busy, enabled };
}
