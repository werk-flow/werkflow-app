import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { OwnQualificationRows } from '@/components/mitarbeiter/own-qualification-rows';
import { PersonnelQualificationSummary } from '@/components/mitarbeiter/personnel-qualification-summary';
import type { CapabilityDefinition, EmployeeCapabilityRecord } from '@/lib/qualifications/types';

// werk-flow/werkflow-planning#89: the Mitarbeiter detail wrote „16.3.2025 –
// 15.3.2030“ beside padded dates such as „01.06.2011“. Every validity now
// reads like every other date. Qualifikationen (#80) uses the same formatter in
// its phone rows and in its table.

const definition: CapabilityDefinition = {
  id: 'capability-1',
  organizationId: 'org-1',
  kind: 'certification',
  name: 'Kältetechnik Kategorie I',
  description: null,
  defaultExpiryWarningDays: 30,
  retiredAt: null,
};
const record: EmployeeCapabilityRecord = {
  id: 'record-1',
  employeeRecordId: 'employee-1',
  capabilityId: definition.id,
  capabilityKind: 'certification',
  validFrom: '2025-09-19',
  validUntil: '2040-09-05',
  issuer: null,
  renewalDueDate: null,
  confirmationStatus: 'confirmed',
  evidenceState: 'received',
  operationalNote: null,
  supersedesId: null,
  supersededAt: null,
};

describe('qualification validity dates', () => {
  test('Verwalten opens the qualifications tab even without entries', () => {
    const markup = renderToStaticMarkup(
      <PersonnelQualificationSummary data={{ teamNames: [], entries: [] }} />,
    );
    expect(markup).toContain('href="/mitarbeiter?tab=qualifications"');
  });

  test('the Mitarbeiter detail pads day and month', () => {
    const markup = renderToStaticMarkup(
      <PersonnelQualificationSummary data={{ teamNames: [], entries: [{ definition, record }] }} />,
    );
    expect(markup).toContain('19.09.2025');
    expect(markup).toContain('05.09.2040');
    expect(markup).not.toContain('19.9.2025');
  });

  /** The phone rows and the table, each as the texts one entry shows. */
  const ownEntry = (
    entry: { definition?: Partial<CapabilityDefinition>; record?: Partial<EmployeeCapabilityRecord> },
    today: string,
  ): string[] =>
    renderToStaticMarkup(
      <OwnQualificationRows
        capabilities={[
          { definition: { ...definition, ...entry.definition }, record: { ...record, ...entry.record } },
        ]}
        today={today}
      />,
    )
      .split('data-testid="own-qualification-card"')
      .slice(1)
      .map((markup) => markup.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, '|'));

  test('the own list says the same in its phone row and its table row', () => {
    const entries = ownEntry({}, '2026-12-24');
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      for (const text of [
        'Kältetechnik Kategorie I',
        'Zertifizierung',
        'Gültig ab 19.09.2025',
        'bis 05.09.2040',
        'Intern bestätigt',
        'Nachweis: erhalten',
      ])
        expect(entry).toContain(text);
      expect(entry).toContain('|Gültig|');
    }
  });

  test('an own entry counts through its last day, then it has expired', () => {
    const validity = { validFrom: '2026-01-01', validUntil: '2026-06-30' };
    for (const [today, label] of [
      ['2025-12-31', 'Noch nicht gültig'],
      ['2026-01-01', 'Gültig'],
      ['2026-06-30', 'Gültig'],
      ['2026-07-01', 'Abgelaufen'],
    ] as const)
      for (const entry of ownEntry({ record: validity }, today)) expect(entry).toContain(`|${label}|`);
  });

  test('an own skill shows no confirmation and no evidence, and an open end shows no end date', () => {
    const entries = ownEntry(
      { definition: { kind: 'skill' }, record: { capabilityKind: 'skill', validUntil: null } },
      '2026-12-24',
    );
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry).toContain('Fähigkeit');
      expect(entry).not.toMatch(/Intern|Nachweis|bis /);
    }
  });
});
