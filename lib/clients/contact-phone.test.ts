import { expect, test } from 'bun:test';

import { PHONE_KIND } from '@/lib/ui/forgiving-input';

import { contactTelHref } from './contact-phone';

/** What the customer's and the contact's form stores: digits, a leading plus and single spaces. */
const storedByTheForm = (phone: string) => PHONE_KIND.normalize(phone).value;

test.each([
  ['0221 4710100', 'tel:02214710100'],
  ['0221/4710-0', 'tel:022147100'],
  ['(0221) 47 10 100', 'tel:02214710100'],
  ['+49 221 4710100', 'tel:+492214710100'],
  ['+49 (0) 89 123456', 'tel:+4989123456'],
  ['+49(0)89/123456', 'tel:+4989123456'],
  ['0049 (0)89 123456', 'tel:004989123456'],
  ['+49-(0)30 123456', 'tel:+4930123456'],
  ['(+49) (0)30/123456', 'tel:+4930123456'],
  ['+49 30 1234-0', 'tel:+493012340'],
  ['0171 392 00 31', 'tel:01713920031'],
  ['0221 / 4710100', 'tel:02214710100'],
  ['0221 / 4710100-23', 'tel:0221471010023'],
  ['0221 - 4710100', 'tel:02214710100'],
  ['(0221) / 4710100', 'tel:02214710100'],
  ['+49 (0)221 / 4710100', 'tel:+492214710100'],
  ['033203/76543', 'tel:03320376543'],
  ['+49 33203 / 76543', 'tel:+493320376543'],
  ['02 21 / 4 71 01 00', 'tel:02214710100'],
  ['+49 (221) 4710100', 'tel:+492214710100'],
  ['0221 4710-0 Zentrale', 'tel:022147100'],
  ['0171 392 00 31 (mobil)', 'tel:01713920031'],
  ['0151 12345 678', 'tel:015112345678'],
  ['0221 4710 0', 'tel:022147100'],
  ['0800 123 456 7', 'tel:08001234567'],
  ['030 / 12 34 56 7', 'tel:0301234567'],
  ['030 4711 2', 'tel:03047112'],
  ['0171 3920031 (mobil)', 'tel:01713920031'],
  ['+49 152 01234567', 'tel:+4915201234567'],
  ['0152/01234567', 'tel:015201234567'],
  ['0152 / 01234567', 'tel:015201234567'],
  ['(0152) 01234567', 'tel:015201234567'],
  ['0152 01234567', 'tel:015201234567'],
  ['0152 0123 4567', 'tel:015201234567'],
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
  '1234567 / 7654321',
  '030 1234 / 5678',
  '030 1234/5678',
  '030 1234 - 5678',
  '0221 / 0171 2345678',
  '030 1234 & 040 5678',
  '030 1234 (040 5678)',
  '030 1234 040 5678',
  '030 1234-040 5678',
  '030 1234\n040 5678',
  '030 1234 + 040 5678',
  '+49 030 123456',
  '+49 0 30 123456',
  '030 1234567 (9-17 Uhr)',
  '030 1234567 (9-17)',
  '030 1234567 9-17 Uhr',
  '030 1234567 9-17',
  '0171 1234567 24',
  '0171/1234567 24',
  '(0171) 1234567 2',
  '+49 171 1234567 24',
  '+49 (0)171 1234567 24',
  '0171 0304711000',
  '0172 01713920031',
  '030 1234567 0171',
  '030 1234567 50667',
  '030 1234 9-17',
  '030 1234 2. OG',
  '0171 1234567 24h',
  '030 1234567 2. Stock',
  '0221 4710100 (2. OG)',
  '030 1234 (0)40 5678',
  '0221 4710100 Durchwahl 12',
  'nur per E-Mail',
  '',
])('%p does not read as exactly one number', (phone) => {
  expect(contactTelHref(phone)).toBeNull();
});

const AREA_CODES = [
  '030',
  '0221',
  '02234',
  '033203',
  '(0221)',
  '02 21',
  '(0 22 34)',
  '+49 221',
  '+49 (0)33203',
  '0049 221',
];
const SEPARATORS = [' ', '/', ' / ', '-', ' - '];
const SUBSCRIBERS = [
  '4710100',
  '4711',
  '4 71 01 00',
  '47 10 100',
  '392 00 31',
  '1234 5678',
  '555 0199',
  '12345 678',
];
const EXTENSIONS = ['', '-0', '-23', '-123'];

/** The longest combinations have more digits than a phone number can have. */
const dialed = (digits: string) => (/^(?:\+|00)?\d{1,15}$/.test(digits) ? `tel:${digits}` : null);

const NUMBERS = AREA_CODES.flatMap((area) =>
  SEPARATORS.flatMap((separator) =>
    SUBSCRIBERS.flatMap((subscriber) =>
      EXTENSIONS.map((extension) => {
        const phone = `${area}${separator}${subscriber}${extension}`;
        const digits = phone.replace('(0)', '').replace(/[^\d+]/g, '');
        return {
          phone,
          digits,
          href: dialed(digits),
          extension,
        };
      }),
    ),
  ),
);

test('each German notation of an area code, a number and an extension dials exactly its digits', () => {
  expect(NUMBERS.filter(({ phone, href }) => contactTelHref(phone) !== href)).toEqual([]);
});

test('each of these numbers dials the same digits after the form stored it without its dashes', () => {
  expect(NUMBERS.filter(({ phone, href }) => contactTelHref(storedByTheForm(phone)) !== href)).toEqual([]);
});

test.each([
  ['030 1234567-2', 'tel:03012345672'],
  ['+49 (0)221 47101-0', 'tel:+49221471010'],
  ['02234/47110-12', 'tel:022344711012'],
  ['0152/01234567', 'tel:015201234567'],
  ['0171 1234567 24h', null],
  ['030 1234567 9-17', null],
  ['030 1234567 / 0171 2345678', null],
])('%p, stored by the form, dials %p', (phone, href) => {
  expect(contactTelHref(storedByTheForm(phone))).toBe(href);
});

test('a last digit after a space is the extension, because the form stores „030 1234567-2“ as „030 1234567 2“', () => {
  expect(contactTelHref('030 1234567 2')).toBe('tel:03012345672');
  expect(
    NUMBERS.filter(
      ({ phone, digits, extension }) =>
        contactTelHref(`${phone} 2`) !== (extension === '' ? dialed(`${digits}2`) : null),
    ),
  ).toEqual([]);
});

test.each([
  '7-16',
  '9-17',
  '10-12',
  '9-17 Uhr',
  '(9-17)',
  '24h',
  '10 Uhr',
  'ab 8 Uhr',
  '2. OG',
  'Durchwahl 12',
  '/ 4710101',
  '/ 0171 2345678',
  ', 040 5678',
  '040 5678',
  'Fax 030 9999',
])('a number before %p dials itself or stays text', (note) => {
  expect(
    NUMBERS.filter(({ phone, href }) => ![href, null].includes(contactTelHref(`${phone} ${note}`))),
  ).toEqual([]);
});
