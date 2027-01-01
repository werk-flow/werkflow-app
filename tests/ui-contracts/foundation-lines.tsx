import { useState } from 'react';
import { Ban, ClipboardCheck, PackagePlus, ShoppingBasket, ShoppingCart } from 'lucide-react';

import { NumberTable } from '@/components/shared/number-table';
import { QuantityRow } from '@/components/shared/quantity-row';
import { RecordRow } from '@/components/shared/record-rows';
import { RecordTable } from '@/components/shared/record-table';
import { KindIcon } from '@/components/ui/kind-icon';
import { Example, Group } from './foundation-parts';

const STEPS = {
  'Im Shop bestellen': ShoppingCart,
  'Empfangene Warenkörbe': ShoppingBasket,
  'Ware buchen': PackagePlus,
  'Bestand zählen': ClipboardCheck,
  Stornieren: Ban,
} as const;

const PERIOD_NUMBERS = {
  label: 'Zahlen von zwei Wochen',
  rowHeader: 'Kennzahl',
  periods: [
    { id: 'jetzt', title: 'KW 11', range: '09.03.–12.03.', running: true },
    { id: 'davor', title: 'KW 10', range: '02.03.–08.03.', running: false },
  ],
  groups: [
    {
      id: 'arbeit',
      title: 'Aufträge',
      hint: 'Was in der Woche fertig wurde.',
      rows: [
        {
          id: 'bericht',
          label: 'Mit Arbeitsbericht',
          cells: [{ value: '75 %', detail: '3 von 4' }, { value: '–' }],
        },
        { id: 'summe', label: 'Zusammen', total: true, cells: [{ value: '4' }, { value: '0' }] },
      ],
    },
  ],
};

/** The lines of an order, a basket and a count, and what happened to them. */
export function FoundationLines() {
  const [quantity, setQuantity] = useState('8');
  return (
    <Group title="Positionen" note="Auf dem Handy steht jede Position für sich, sonst in einer Tabelle.">
      <Example label="Mehrere Zahlen je Position">
        <RecordTable
          label="Material"
          headers={['Artikel', 'Menge', 'Geliefert']}
          rows={[
            {
              id: 'rohr',
              title: '1. Kupferrohr 15 mm',
              amount: '50 Meter',
              details: ['Art.-Nr. KR15-50', 'Geliefert: 20 Meter'],
              second: ['Art.-Nr. KR15-50'],
              cells: [{ value: '50 Meter', second: '= 2 Rollen' }, { value: '20 Meter' }],
            },
          ]}
        />
      </Example>
      <Example label="Dieselben Zahlen für mehrere Zeiträume">
        <NumberTable {...PERIOD_NUMBERS} />
      </Example>
      <Example label="Dieselben Zahlen, während sie laden">
        <NumberTable {...PERIOD_NUMBERS} loading />
      </Example>
      <Example label="Eine Menge und ihre Änderung">
        <RecordRow
          kind="line"
          title="Kugelhahn"
          amount="8 Stück → 10 Stück"
          change="+2"
          details={['Art.-Nr. KH-12']}
        />
      </Example>
      <Example label="Eine Menge eintragen">
        <ul>
          <QuantityRow
            id="grundlagen-menge"
            name="Pressfitting"
            detail="Bestand 12 Stück"
            label="Gezählte Menge für Pressfitting"
            unit="Stück"
            error={null}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </ul>
      </Example>
      {Object.entries(STEPS).map(([label, action]) => (
        <Example key={label} label={label}>
          <KindIcon action={action} />
        </Example>
      ))}
    </Group>
  );
}
