import { describe, expect, test } from 'bun:test';

import { fingerprintSnapshot } from '@/lib/planning/capacity';
import { workNextStep } from '@/lib/work-lifecycle/types';
import { composeReadiness, type ReadinessFacts } from './readiness';
import type { PlanningConflict } from '@/lib/planning/types';

function assessed(conflicts: PlanningConflict[]): ReadinessFacts['planning'] {
  return { state: 'assessed', localDate: '2026-11-11', conflicts };
}

function facts(overrides: Partial<ReadinessFacts>): ReadinessFacts {
  return {
    planning: assessed([]),
    site: { known: true, name: 'Hauptgebäude', accessNotes: 'Schlüssel im Büro' },
    travelNotes: [],
    material: { state: 'no_demand' },
    ...overrides,
  };
}

function conflict(kind: PlanningConflict['kind'], message = `Konflikt: ${kind}`): PlanningConflict {
  return {
    kind,
    severity: 'warning',
    employeeRecordId: 'record-1',
    localDate: '2026-09-07',
    message,
    details: {},
  };
}

function dimension(result: ReturnType<typeof composeReadiness>, key: string) {
  const found = result.dimensions.find((entry) => entry.key === key);
  if (!found) throw new Error(`missing readiness dimension: ${key}`);
  return found;
}

describe('readiness composition', () => {
  test('only failed reads carry a retry hint, outside the fingerprint and shared start decision', async () => {
    const readiness = composeReadiness(
      facts({
        site: { known: false, reason: 'load_failed' },
        material: { state: 'unknown' },
      }),
    );
    expect(readiness.dimensions.filter((item) => item.loadFailed).map((item) => item.key)).toEqual([
      'site',
      'material',
    ]);
    const missing = composeReadiness(facts({ site: { known: false, reason: 'missing' } }));
    expect(missing.dimensions.some((item) => 'loadFailed' in item)).toBe(false);

    const dimensions = readiness.dimensions.map(({ key, state, details, label }) => ({
      key,
      state,
      details,
      label,
    }));
    const snapshot = dimensions.map(({ key, state, details }) => ({ key, state, details }));
    expect(await fingerprintSnapshot(readiness.snapshot)).toEqual(await fingerprintSnapshot(snapshot));
    const step = (result: typeof readiness) =>
      workNextStep(
        {
          executionState: 'not_started',
          blockers: [],
          dependencies: [],
          readiness: result,
        },
        true,
      );
    expect(step(readiness).kind).toBe('not_started');
    expect(step(readiness)).toEqual(step({ ...readiness, dimensions, snapshot }));
  });

  test('capacity and qualification conflicts land in their own dimensions', () => {
    const result = composeReadiness(
      facts({
        planning: assessed([conflict('overlap'), conflict('qualification')]),
      }),
    );
    expect(dimension(result, 'capacity').state).toBe('warning');
    expect(dimension(result, 'capacity').details).toEqual(['Konflikt: overlap']);
    expect(dimension(result, 'qualification').state).toBe('warning');
    expect(dimension(result, 'qualification').details).toEqual(['Konflikt: qualification']);
  });

  test('a visit without conflicts is met and names its date', () => {
    const result = composeReadiness(facts({}));
    expect(dimension(result, 'capacity').state).toBe('ok');
    expect(dimension(result, 'capacity').details).toEqual(['Keine Konflikte am 11.11.2026.']);
    expect(result.unplannedReason).toBeNull();
  });

  test('nobody assigned: capacity and qualifications are not assessed, never met', () => {
    const result = composeReadiness(facts({ planning: { state: 'no_assignees' } }));
    for (const key of ['capacity', 'qualification']) {
      expect(dimension(result, key).state).toBe('unknown');
      expect(dimension(result, key).details).toEqual(['Niemand zugewiesen.']);
    }
    expect(result.unplannedReason).toBe('no_assignees');
  });

  test('no date: capacity and qualifications are not assessed, never met', () => {
    const result = composeReadiness(facts({ planning: { state: 'no_visit' } }));
    for (const key of ['capacity', 'qualification']) {
      expect(dimension(result, key).state).toBe('unknown');
      expect(dimension(result, key).details).toEqual(['Kein Termin geplant.']);
    }
    expect(result.unplannedReason).toBe('no_visit');
  });

  test("a field worker's readiness leaves people to the office, never met", () => {
    const result = composeReadiness(facts({ planning: { state: 'office_only' } }));
    for (const key of ['capacity', 'qualification']) {
      expect(dimension(result, key).state).toBe('unknown');
      expect(dimension(result, key).details).toEqual(['Prüft das Büro bei der Einplanung.']);
    }
    expect(result.unplannedReason).toBeNull();
  });

  test('approved vacation and an exited person warn on capacity, each with the person named', () => {
    const result = composeReadiness(
      facts({
        planning: assessed([
          {
            ...conflict('approved_absence', 'Für diesen Zeitraum liegt eine genehmigte Abwesenheit vor.'),
            employeeName: 'Mehmet Aydın',
          },
          {
            ...conflict('outside_employment', 'Der Termin liegt nach dem Austritt dieser Person.'),
            employeeName: 'Erik Lindner',
          },
        ]),
      }),
    );
    expect(dimension(result, 'capacity').state).toBe('warning');
    expect(dimension(result, 'capacity').details).toEqual([
      'Mehmet Aydın: Für diesen Zeitraum liegt eine genehmigte Abwesenheit vor.',
      'Erik Lindner: Der Termin liegt nach dem Austritt dieser Person.',
    ]);
    expect(dimension(result, 'qualification').state).toBe('ok');
  });

  test('missing site is a visible unknown, never converted into readiness', () => {
    const result = composeReadiness(facts({ site: { known: false, reason: 'missing' } }));
    expect(dimension(result, 'site').state).toBe('unknown');
    expect(dimension(result, 'site').details).toEqual(['Kein Einsatzort hinterlegt.']);
  });

  test('a failed site lookup stays distinguishable from a missing site', () => {
    const result = composeReadiness(facts({ site: { known: false, reason: 'load_failed' } }));
    expect(dimension(result, 'site').state).toBe('unknown');
    expect(dimension(result, 'site').details).toEqual(['Einsatzort konnte nicht geladen werden.']);
  });

  test('travel warns only on explicit zero-gap facts and is otherwise "nicht bewertet"', () => {
    const quiet = composeReadiness(facts({}));
    expect(dimension(quiet, 'travel').state).toBe('unknown');
    expect(dimension(quiet, 'travel').details).toEqual(['Fahrzeit nicht bewertet.']);

    const warned = composeReadiness(
      facts({
        travelNotes: [
          {
            employeeRecordId: 'record-1',
            employeeName: 'Emil',
            localDate: '2026-09-07',
            kind: 'no_gap_different_sites',
            gapMinutes: 0,
            previousTitle: 'Besuch A',
            nextTitle: 'Besuch B',
          },
        ],
      }),
    );
    expect(dimension(warned, 'travel').state).toBe('warning');
  });

  test('unreserved material demand is labeled "nicht reserviert" and warns on shortfall only', () => {
    const covered = composeReadiness(
      facts({
        material: {
          state: 'demand',
          lines: [
            {
              itemName: 'Kupferrohr',
              unit: 'meter',
              reservations: [],
              plannedQuantity: 5,
              takenQuantity: 0,
              availableQuantity: 20,
            },
          ],
        },
      }),
    );
    expect(dimension(covered, 'material').state).toBe('ok');
    expect(dimension(covered, 'material').label).toContain('nicht reserviert');
    expect(dimension(covered, 'material').details[0]).toContain('nicht reserviert');
    expect(dimension(covered, 'material').details).toEqual([
      'Kupferrohr: 5 m geplant, 5 m offen, 20 m verfügbar – nicht reserviert.',
    ]);

    const exactCover = composeReadiness(
      facts({
        material: {
          state: 'demand',
          lines: [
            {
              itemName: 'Kupferrohr',
              unit: 'meter',
              reservations: [],
              plannedQuantity: 25,
              takenQuantity: 5,
              availableQuantity: 20,
            },
          ],
        },
      }),
    );
    expect(dimension(exactCover, 'material').state).toBe('ok');

    const short = composeReadiness(
      facts({
        material: {
          state: 'demand',
          lines: [
            {
              itemName: 'Kupferrohr',
              unit: 'meter',
              reservations: [],
              plannedQuantity: 30,
              takenQuantity: 5,
              availableQuantity: 20,
            },
          ],
        },
      }),
    );
    expect(dimension(short, 'material').state).toBe('warning');
  });

  const pipe = {
    itemName: 'Kupferrohr',
    unit: 'meter',
    plannedQuantity: 8,
    takenQuantity: 2,
    availableQuantity: 6,
    reservations: [
      { locationId: 'lager-a', quantity: 4 },
      { locationId: 'lager-b', quantity: 2 },
    ],
  };

  test('the line holds stock at two places and its availability already includes both holds', () => {
    const result = composeReadiness(facts({ material: { state: 'demand', lines: [pipe] } }));
    expect(dimension(result, 'material')).toEqual({
      key: 'material',
      label: 'Material und Reservierung',
      state: 'ok',
      details: ['Kupferrohr: 8 m geplant, 6 m offen, 6 m verfügbar, davon 6 m reserviert.'],
    });
    expect(JSON.stringify(result.snapshot)).not.toContain('lager-');
  });

  test('a partial reservation and an unreserved line keep separate quantities and units', () => {
    const lines = [
      { ...pipe, reservations: [{ locationId: 'lager-a', quantity: 1.375 }] },
      {
        itemName: 'Dichtring',
        unit: 'piece',
        plannedQuantity: 2,
        takenQuantity: 1,
        availableQuantity: 1,
        reservations: [],
      },
    ];
    const result = composeReadiness(facts({ material: { state: 'demand', lines } }));
    const material = dimension(result, 'material');
    expect(material.label).toBe('Material und Reservierung');
    expect(material.state).toBe('ok');
    expect(material.details).toEqual([
      'Kupferrohr: 8 m geplant, 6 m offen, 6 m verfügbar, davon 1,375 m reserviert.',
      'Dichtring: 2 Stk geplant, 1 Stk offen, 1 Stk verfügbar – nicht reserviert.',
    ]);
  });

  test('a hold cannot cover a shortage a second time', () => {
    const lines = [{ ...pipe, availableQuantity: 5, reservations: [{ locationId: 'lager-a', quantity: 4 }] }];
    const result = composeReadiness(facts({ material: { state: 'demand', lines } }));
    const material = dimension(result, 'material');
    expect(material.state).toBe('warning');
    expect(material.details).toEqual([
      'Kupferrohr: 8 m geplant, 6 m offen, 5 m verfügbar, davon 4 m reserviert.',
      'Der aktuelle Bestand deckt den offenen Bedarf möglicherweise nicht.',
    ]);
  });

  test('a field worker sees the same quantities with redacted or populated holds and no reservation claim', () => {
    const field = (reservations: typeof pipe.reservations) =>
      composeReadiness(
        facts({
          planning: { state: 'office_only' },
          material: { state: 'demand', lines: [{ ...pipe, reservations }] },
        }),
      );
    const redacted = field([]);
    expect(dimension(redacted, 'material')).toEqual({
      key: 'material',
      label: 'Material',
      state: 'ok',
      details: ['Kupferrohr: 8 m geplant, 6 m offen, 6 m verfügbar.'],
    });
    expect(field(pipe.reservations)).toEqual(redacted);
    expect(JSON.stringify(redacted.snapshot)).not.toContain('reserviert');
  });

  test('failed material loading is unknown, not zero demand', () => {
    const result = composeReadiness(facts({ material: { state: 'unknown' } }));
    expect(dimension(result, 'material').state).toBe('unknown');
  });

  test('tools are never assessed in this slice — always the labeled unknown', () => {
    const result = composeReadiness(facts({}));
    expect(dimension(result, 'tools').state).toBe('unknown');
    expect(dimension(result, 'tools').details).toEqual(['Werkzeugverfügbarkeit nicht bewertet.']);
  });

  test('snapshot mirrors every dimension for the audit record', () => {
    const result = composeReadiness(facts({}));
    // The fixed key order is part of the audit contract: removing or
    // reordering a dimension must fail loudly here.
    expect(result.dimensions.map((entry) => entry.key)).toEqual([
      'capacity',
      'qualification',
      'site',
      'travel',
      'material',
      'tools',
    ]);
    expect(result.snapshot).toEqual(
      result.dimensions.map((entry) => ({
        key: entry.key,
        state: entry.state,
        details: entry.details,
      })),
    );
  });
});
