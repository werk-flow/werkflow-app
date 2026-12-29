import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FieldWorkPackContextSources,
  FieldWorkPackEquipmentSource,
} from '@/components/auftraege/work-pack/field-work-pack-context-sources';
import { BannerProvider } from '@/components/ui/banner';
import { fieldEquipmentAnchor, type EquipmentFieldProjection } from '@/lib/installed-equipment/types';
import { inertRouter } from '@/lib/testing/inert-router';

const job = { id: 'job' };
const pump: EquipmentFieldProjection = {
  id: 'pump',
  name: 'Wärmepumpe Nord',
  equipmentNumber: 'AN-19',
  state: 'active',
  category: 'heat_generation',
  subtype: 'heat_pump',
  sourceNumber: 'Alt-007',
  manufacturer: 'Muster',
  model: 'W 25',
  locationDetail: 'Hof',
};

function renderDetails(data: ComponentProps<typeof FieldWorkPackContextSources>['data']) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>
        <FieldWorkPackContextSources job={job} data={data} />
        <FieldWorkPackEquipmentSource job={job} data={data} />
      </BannerProvider>
    </AppRouterContext.Provider>,
  );
}

const empty = {
  serviceContextResult: { success: true, contexts: [] },
  maintenanceContextResult: { success: true, contexts: [] },
  equipmentResult: { success: true, equipment: [] },
} satisfies ComponentProps<typeof FieldWorkPackContextSources>['data'];

test('each service case and maintenance visit keeps its own instructions and equipment in a record row', () => {
  const html = renderDetails({
    ...empty,
    serviceContextResult: {
      success: true,
      contexts: [
        {
          caseNumber: 'S-1',
          summary: 'Druckabfall',
          urgency: 'hoch',
          accessInstructions: 'Hoftor',
          equipment: [pump],
        },
        {
          caseNumber: 'S-2',
          summary: 'Geräusch',
          urgency: 'normal',
          accessInstructions: null,
          equipment: [],
        },
      ],
    },
    maintenanceContextResult: {
      success: true,
      contexts: [
        {
          planNumber: 'WP-1',
          templateName: 'Inspektion',
          templateVersionNumber: 3,
          dueDate: '2027-01-08',
          windowStartDate: '2027-01-06',
          windowEndDate: '2027-01-11',
          operationalInstructions: 'Filter wechseln',
          equipment: [pump],
        },
      ],
    },
  });
  const rows = html.split('data-slot="list-row"').slice(1);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatch(
    /Druckabfall.*S-1 · Hoch.*Zugang: Hoftor.*Betroffene Anlagen: AN-19 · Wärmepumpe Nord/,
  );
  expect(rows[1]).toContain('S-2 · Normal');
  expect(rows[1]).not.toMatch(/Zugang|Betroffene Anlagen/);
  expect(rows[2]).toMatch(
    /Inspektion · Version 3.*WP-1 · fällig 08.01.2027.*Filter wechseln.*Anlagen: AN-19 · Wärmepumpe Nord/,
  );
});

test('each equipment anchor leads to the matching history action, including incomplete older records', () => {
  const html = renderDetails({
    ...empty,
    equipmentResult: {
      success: true,
      equipment: [
        pump,
        {
          id: 'old',
          name: 'Kessel',
          equipmentNumber: 'AN-2',
          category: 'heat_generation',
          state: 'removed',
          subtype: null,
          manufacturer: null,
          model: null,
          locationDetail: null,
        },
      ],
    },
  });
  const [first, second] = html.split(`id="${fieldEquipmentAnchor('old')}"`);
  expect(first).toContain(`id="${fieldEquipmentAnchor(pump.id)}"`);
  expect(first).toMatch(/AN-19 · Aktiv.*Nummer im Altsystem: Alt-007.*Muster · W 25.*Wärmepumpe · Hof/);
  expect(first).toContain('aria-label="Verlauf und Dokumente von Wärmepumpe Nord"');
  expect(second).toMatch(/AN-2 · Entfernt.*Hersteller und Modell nicht erfasst/);
  expect(second).not.toContain('Nummer im Altsystem');
  expect(second).toContain('aria-label="Verlauf und Dokumente von Kessel"');
});

test('empty sources disappear and each failed source offers its own retry alongside usable equipment', () => {
  expect(renderDetails(empty)).toBe('');
  const failed = { success: false, error: 'load_failed' } as const;
  const html = renderDetails({
    serviceContextResult: failed,
    maintenanceContextResult: failed,
    equipmentResult: { success: true, equipment: [pump] },
  });
  expect(html).toMatch(
    /Servicekontext nicht verfügbar.*Erneut versuchen.*Wartungskontext nicht verfügbar.*Erneut versuchen.*Wärmepumpe Nord/,
  );
  expect(renderDetails({ ...empty, equipmentResult: failed })).toMatch(
    /Anlagendaten nicht verfügbar.*Erneut versuchen/,
  );
});
