'use client';

import { ComparisonFacts } from '@/components/shared/comparison-facts';
import { RegionContent } from '@/components/shared/section';
import { useMediaQuery } from '@/hooks/use-media-query';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { ExternalLink } from 'lucide-react';

export function IncomingRecordSkeleton() {
  const wide = useMediaQuery('(min-width: 48rem)');
  const state = { kind: 'loading' } as const;
  return (
    <RecordPageFrame
      variant="standard"
      back={{ label: 'Eingangsrechnungen', href: '/rechnungen/eingang' }}
      fallback="Eingangsrechnung"
      state={{
        kind: 'loading',
        badges: true,
        main: [
          {
            id: 'pruefung',
            title: 'Prüfung',
            state: wide
              ? state
              : {
                  ...state,
                  skeleton: (
                    <>
                      {[1, 2, 3].map((line) => (
                        <RegionContent key={line} state={state} />
                      ))}
                    </>
                  ),
                },
          },
        ],
        facts: [{ id: 'daten', title: 'Rechnungsdaten', state }],
        compareFacts: {
          mode: 'read',
          pane: ComparisonFacts,
          original: [
            {
              id: 'original',
              title: 'Original',
              action: { label: 'Öffnen', icon: ExternalLink, loading: true },
              state: { ...state, skeleton: <RecordRow loading kind="file" icon="document" title="" /> },
            },
          ],
        },
        history: [
          {
            id: 'verlauf',
            title: 'Verlauf',
            state: {
              ...state,
              skeleton: <RecordRow loading kind="dated" date="" time="…" title="" status={null} />,
            },
          },
        ],
      }}
    />
  );
}
