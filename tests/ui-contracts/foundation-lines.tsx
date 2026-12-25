import { useState } from 'react';
import { Ban, ClipboardCheck, PackagePlus } from 'lucide-react';

import { QuantityRow } from '@/components/shared/quantity-row';
import { RecordRow } from '@/components/shared/record-rows';
import { RecordTable } from '@/components/shared/record-table';
import { KindIcon } from '@/components/ui/kind-icon';
import { Example, Group } from './foundation-parts';

const STEPS = { 'Ware buchen': PackagePlus, 'Bestand zählen': ClipboardCheck, Stornieren: Ban } as const;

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
      <Example label="Was schon passiert ist">
        <RecordRow
          kind="history"
          date="12.12.2026"
          title="Lieferschein 4711"
          lines={[{ id: 'rohr', text: '1. Kupferrohr 15 mm: 20 Meter in Hauptlager' }]}
          closing="Gebucht von Anna Beispiel"
        />
      </Example>
    </Group>
  );
}
