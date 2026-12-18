import { useState } from 'react';
import { Check, Phone } from 'lucide-react';
import { RecordPage } from '@/components/shared/record-page';
import { RequestStatusBadge } from '@/components/anfragen/request-badges';
import { RecordTitle } from '@/components/shared/record-title';
import { Example, Group } from './foundation-parts';

export function FoundationRecord() {
  const [done, setDone] = useState(false);
  const section = (title: string, content: string) => ({ title, state: { kind: 'ready', content } as const });
  return (
    <Group title="Detailseite" note="Der nächste Schritt steht am Anfang. Der Verlauf steht am Ende.">
      <Example label="Titel beim Öffnen ohne Vorschau">
        <RecordTitle title={null} />
      </Example>
      <RecordPage
        back={{ href: '/anfragen', label: 'Anfragen' }}
        number="AN-101"
        state={{
          kind: 'ready',
          title: done
            ? 'Rückruf'
            : 'Heizkörper im Dachgeschoss bleiben kalt und die Heizung im Treppenhaus verliert über Nacht immer wieder Druck',
          badges: <RequestStatusBadge status={done ? 'geschlossen' : 'offen'} />,
          customer: 'Hausverwaltung Mitte',
          address: 'Musterweg 1, Berlin',
          quick: [{ label: 'Anrufen', href: 'tel:+493023125000', icon: Phone }],
          ...(!done && {
            next: {
              title: 'Rückruf bestätigen',
              action: { label: 'Rückruf erledigt', icon: Check, onClick: () => setDone(true) },
            },
          }),
          facts: section('Kunde', 'Hausverwaltung Mitte'),
          main: section('Details', 'Bitte vor dem Termin anrufen.'),
          side: { afterMain: section('Unterlagen', 'Wartungsbericht') },
          history: section('Verlauf', done ? 'Rückruf bestätigt' : 'Anfrage erfasst'),
        }}
      />
    </Group>
  );
}
