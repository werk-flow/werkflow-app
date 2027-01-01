import { describe, expect, test } from 'bun:test';
import { formatProfileName, getInitials, getNameInitials } from './profile-name';

describe('formatProfileName', () => {
  test('joins the name parts that exist', () => {
    expect(formatProfileName({ first_name: 'Erika', last_name: 'Muster', email: 'erika@example.test' })).toBe(
      'Erika Muster',
    );
    expect(formatProfileName({ first_name: null, last_name: 'Muster', email: 'erika@example.test' })).toBe(
      'Muster',
    );
    expect(formatProfileName({ first_name: 'Erika', last_name: '', email: null })).toBe('Erika');
  });

  test('falls back to the email address and then to a placeholder', () => {
    expect(formatProfileName({ first_name: null, last_name: null, email: 'erika@example.test' })).toBe(
      'erika@example.test',
    );
    expect(formatProfileName({ first_name: '', last_name: '', email: null })).toBe('Unbekannt');
  });
});

describe('getInitials', () => {
  test('uses the upper-cased first letter of each name part that exists', () => {
    expect(getInitials('erika', 'muster')).toBe('EM');
    expect(getInitials('Özlem', null)).toBe('Ö');
    expect(getInitials(null, 'Muster')).toBe('M');
    expect(getInitials(null, null)).toBe('');
  });

  test('takes the first and the last word of a whole name', () => {
    expect(getNameInitials('Anna Maria von Berg')).toBe('AB');
    expect(getNameInitials('Özlem')).toBe('Ö');
  });
});
