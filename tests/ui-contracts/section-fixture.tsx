import { CalendarPlus, Plus } from 'lucide-react';
import { Section } from '@/components/shared/section';
import { Group, ignore } from './foundation-parts';

const VISITS = {
  title: 'Einsätze',
  count: '2 Einsätze',
  action: { label: 'Einsatz hinzufügen', icon: Plus, onClick: ignore },
} as const;
const ON_CALL = {
  title: 'Bereitschaft jetzt',
  note: 'Wer außerhalb der Arbeitszeit erreichbar ist.',
  action: { label: 'Bereitschaft planen', icon: CalendarPlus, href: '/service/bereitschaft' },
} as const;

/** A section's heading with its count, its one action and its note, ready and loading. */
export function FoundationSections() {
  return (
    <Group title="Abschnitt">
      <Section {...VISITS} state={{ kind: 'ready', content: <p>Wartung Gastherme</p> }} />
      <Section {...VISITS} count={null} state={{ kind: 'loading' }} />
      <Section {...ON_CALL} state={{ kind: 'ready', content: <p>Gerade hat niemand Bereitschaft.</p> }} />
      <Section {...ON_CALL} state={{ kind: 'loading' }} />
    </Group>
  );
}
