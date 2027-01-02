import { Plus } from 'lucide-react';
import { Section } from '@/components/shared/section';
import { mountFixture } from '../mount-fixture';

const heading = {
  title: 'Einsätze',
  action: { label: 'Einsatz hinzufügen', icon: Plus, onClick: () => undefined },
};
mountFixture(
  <main className="px-4">
    <h1>Komponentenverträge</h1>
    <Section {...heading} count={null} state={{ kind: 'loading' }} />
    <Section {...heading} count={2} state={{ kind: 'ready', content: 'Wartung' }} />
  </main>,
);
