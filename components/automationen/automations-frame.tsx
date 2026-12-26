import type { ReactElement, ReactNode } from 'react';

import { ListContentFrame } from '@/components/shared/list-page-frame';
import { Section, type RegionState } from '@/components/shared/section';

export const NEW_PHOTO_LINK = { label: 'Neuer Link', docked: true } as const;

/** The automation above the customers of its chosen stage; the page and its skeleton fill the same places. */
export function PhotoCasesFrame({
  chart,
  results,
  pagination,
}: {
  chart: ReactElement;
  results: RegionState;
  pagination?: ReactNode;
}) {
  return (
    <ListContentFrame
      figures={
        <Section
          title="Fotos vor der Fahrt"
          note="Der Kunde schickt Fotos über einen Link, bevor jemand hinfährt. Wähle einen Schritt, um die Kunden darin zu sehen."
          state={{ kind: 'ready', content: chart }}
        />
      }
      results={results}
      pagination={pagination}
    />
  );
}
