import { expect, test } from 'bun:test';
import { caseContactLinks } from './contact-links';

const contact = { contactPhone: '+49 (0) 89 123456', routeAddress: 'Testweg 1, Kassel' };

test('a failed case refresh suspends both contact actions until a fresh read lands', () => {
  expect(caseContactLinks(contact, true)).toEqual({ phone: null, route: null });
  expect(caseContactLinks(contact, false)).toEqual({
    phone: 'tel:+4989123456',
    route: 'geo:0,0?q=Testweg%201%2C%20Kassel',
  });
});

test('two numbers in one field never dial as one or prevent directions', () => {
  const links = caseContactLinks({ ...contact, contactPhone: '089 123456 / 0171 2345678' }, false);
  expect(links.phone).toBeNull();
  expect(links.route).toBeTruthy();
});
