import { CalendarPlus, Plus, Warehouse } from 'lucide-react';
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

const LONG = {
  title: 'Trinkwasserstränge in Haus 3 bis 7 der Wohnanlage Sonnenhang erneuern und spülen',
  count: '2 von 4',
  icon: Warehouse,
} as const;
/** Title, count and action are together wider than a phone, and so are the title's one word and the count. */
const CROWDED = {
  title: 'Warmwasseraufbereitungsanlagen',
  count: '12 Arbeitsnachweise',
  action: { label: 'Arbeitsnachweis erstellen', icon: Plus, variant: 'outline', onClick: ignore },
} as const;

/** Each heading in each density: the loading section, then the same one ready (foundation.spec.ts). */
export function SectionFixture() {
  return (
    <main style={{ padding: 16 }}>
      <h1>Abschnitte</h1>
      {(['regular', 'fact', 'form'] as const).flatMap((density) =>
        [VISITS, ON_CALL, LONG, CROWDED].map((heading) => (
          <div key={density + heading.title} data-testid={`section-${density}`}>
            <Section
              {...heading}
              density={density}
              state={{ kind: 'loading', skeleton: <p>Wartung Gastherme</p> }}
            />
            <Section
              {...heading}
              density={density}
              state={{ kind: 'ready', content: <p>Wartung Gastherme</p> }}
            />
          </div>
        )),
      )}
    </main>
  );
}
