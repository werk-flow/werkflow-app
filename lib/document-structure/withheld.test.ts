import { describe, expect, test } from 'bun:test';
import { withheldFindings } from './withheld';

describe('structure probe: a withheld document names each finding by file, kind and masked shape', () => {
  const findings = withheldFindings([
    { file: 'structure.json', text: '{\n  "keptShare": 0.06451612903225806,\n  "words": 31\n}\n' },
    {
      file: 'redacted.txt',
      text: 'Tel. [CODE:+99] +43 664 1234567\nFrau Erika Musterfrau\nmobil +43 664 1234567, +49-170-1234567\nFax +49 1234567, +43 7654321\n',
    },
  ]);

  test('each distinct match shape once, with its lines and how often it occurs, a second one on a line included', () => {
    expect(findings).toEqual([
      { file: 'structure.json', kind: 'phone', shape: '99999999999999999', lines: [2], count: 1 },
      { file: 'redacted.txt', kind: 'phone', shape: '+99 999 9999999', lines: [1, 3], count: 2 },
      { file: 'redacted.txt', kind: 'salutation_and_name', shape: 'AAAA AAAAA', lines: [2], count: 1 },
      { file: 'redacted.txt', kind: 'person_name', shape: 'AAAAA', lines: [2], count: 1 },
      { file: 'redacted.txt', kind: 'phone', shape: '+99-999-9999999', lines: [3], count: 1 },
      { file: 'redacted.txt', kind: 'phone', shape: '+99 9999999', lines: [4], count: 2 },
    ]);
  });

  test('a shape holds no letter but A and no digit but 9', () => {
    expect(findings.map((finding) => finding.shape).join('')).not.toMatch(/[^\P{L}A]|[^\P{N}9]/u);
  });
});
