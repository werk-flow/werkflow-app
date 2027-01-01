import { Link2 } from 'lucide-react';
import { TextPlaceholder } from '@/components/shared/record-groups';
import { Section } from '@/components/shared/section';

/** Holds an invoice without an order: its step and its sentence. Rows come only with deviations. */
export function ComparisonSkeleton() {
  return (
    <Section
      title="Bestellung und Lieferung"
      action={{ label: 'Bestellung zuordnen', icon: Link2, loading: true }}
      state={{
        kind: 'ready',
        content: (
          <div role="status" aria-label="Vergleich wird geladen">
            <TextPlaceholder width="w-3/4" />
            <TextPlaceholder width="w-3/4" />
            <div className="md:hidden">
              <TextPlaceholder width="w-3/4" />
            </div>
          </div>
        ),
      }}
    />
  );
}
