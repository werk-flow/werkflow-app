import { describe, expect, test } from 'bun:test';
import { firstAvailableName, getCopyDisplayName } from './names';

describe('firstAvailableName', () => {
  test('keeps a free name', () => {
    expect(firstAvailableName('Pläne', new Set(['Fotos']))).toBe('Pläne');
  });

  test('takes the first free number and compares without case', () => {
    expect(firstAvailableName('Pläne', new Set(['PLÄNE', 'Pläne (1)']))).toBe('Pläne (2)');
  });

  test('counts at the end of a name with a dot', () => {
    expect(firstAvailableName('Bau 1.2', new Set(['bau 1.2']))).toBe('Bau 1.2 (1)');
  });
});

describe('getCopyDisplayName', () => {
  test('prefixes the trimmed name and falls back for a blank one', () => {
    expect(getCopyDisplayName('  Plan.pdf ')).toBe('Kopie von Plan.pdf');
    expect(getCopyDisplayName('   ')).toBe('Kopie von Dokument');
  });
});
