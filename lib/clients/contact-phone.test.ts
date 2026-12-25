import { expect, test } from 'bun:test';

import { contactTelHref } from './contact-phone';

test.each([
  ['0221 4710100', 'tel:02214710100'],
  ['0221/4710-0', 'tel:022147100'],
  ['(0221) 47 10 100', 'tel:02214710100'],
  ['+49 221 4710100', 'tel:+492214710100'],
  ['+49 (0) 89 123456', 'tel:+4989123456'],
  ['+49(0)89/123456', 'tel:+4989123456'],
  ['0049 (0)89 123456', 'tel:004989123456'],
  ['0171 3920031 (mobil)', 'tel:01713920031'],
])('%p is one number', (phone, href) => {
  expect(contactTelHref(phone)).toBe(href);
});

test.each([
  '089 123456 / 0171 2345678',
  '089 1234 / +49 171 2345',
  '089 1234 - 0171 2345',
  '089 1234, 0171 2345',
  '089 1234 oder 0171 2345',
  '089 123456 0171 2345678',
  '0221 4710100 Durchwahl 12',
  'nur per E-Mail',
  '',
])('%p does not read as exactly one number', (phone) => {
  expect(contactTelHref(phone)).toBeNull();
});
