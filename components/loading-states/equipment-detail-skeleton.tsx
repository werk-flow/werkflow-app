'use client';

import { MapPin } from 'lucide-react';
import { useParams } from 'next/navigation';
import type { ReactElement } from 'react';
import { ContextualDocumentsEmptyState } from '@/components/dokumente/contextual-documents-empty-state';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';
import { FormPair } from '@/components/shared/form-pair';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  equipmentBack,
  changeState,
  historyHeading,
  linkSource,
  noIdentifiers,
  noWork,
} from '@/components/service/equipment-record';
import {
  routeToSite,
  editCase,
  linkRelation,
  caseDocumentNote,
} from '@/components/service/service-case-record';

/** The usual first record has no old number, links or files. Keep the lines its empty states take. */
function placeholder(content: ReactElement) {
  return (
    <Skeleton>
      <div className="invisible">{content}</div>
    </Skeleton>
  );
}

const fact = <Skeleton className="h-9 w-2/3" />;
const pairs = (
  <>
    {Array.from({ length: 5 }, (_, i) => (
      <FormPair key={i}>
        {fact}
        {i === 2 ? <></> : fact}
      </FormPair>
    ))}
  </>
);
const customer = (
  <>
    <Skeleton className="w-fit font-semibold">
      <span className="invisible">Bäckerei & Konditorei Mustermann GmbH</span>
    </Skeleton>
    <Skeleton>
      <span className="invisible">
        <MapPin aria-hidden className="inline size-4" /> Technikraum im Verwaltungsgebäude
        <br />
        Musterstraße 125, 10115 Berlin
      </span>
    </Skeleton>
  </>
);

export function EquipmentDetailSkeleton() {
  const number = useParams<{ equipmentNumber: string }>()?.equipmentNumber;
  const files = (
    <ContextualDocumentsSkeleton
      description={caseDocumentNote}
      canUpload
      canAttach
      emphasizeUpload={false}
      bare
      placeholder={placeholder(<ContextualDocumentsEmptyState canUpload canAttach context={{}} />)}
    />
  );
  return (
    <div className="h-full" role="status" aria-label="Anlage wird geladen">
      <span className="sr-only">Anlage wird geladen.</span>
      <RecordPage
        variant="standard"
        back={equipmentBack}
        number={number ?? 'Anlage'}
        state={{
          kind: 'loading',
          // The category beside the badge leaves the customer and address a line each on tablets too.
          feedback: (
            <div className="record-meta mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Skeleton className="h-5.5 w-16 rounded-sm" />
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-60 max-w-full" />
              <Skeleton className="h-5 w-60 max-w-full" />
            </div>
          ),
          action: editCase,
          menu: true,
          quick: [routeToSite, editCase],
          main: [
            {
              id: 'daten',
              title: 'Anlagendaten',
              stacked: true,
              action: { ...changeState, loading: true },
              state: { kind: 'loading', skeleton: pairs },
            },
            {
              id: 'arbeit',
              title: 'Verknüpfte Arbeit',
              action: { ...linkRelation, loading: true },
              state: { kind: 'loading', skeleton: placeholder(<EmptyState size="compact" {...noWork} />) },
            },
          ],
          facts: [
            { id: 'kunde', title: 'Kunde & Einsatzort', state: { kind: 'loading', skeleton: customer } },
            {
              id: 'kennungen',
              title: 'Kennungen',
              state: {
                kind: 'loading',
                skeleton: placeholder(<EmptyState size="compact" {...noIdentifiers} />),
              },
            },
          ],
          side: { afterFacts: [{ id: 'dokumente', state: { kind: 'loading', skeleton: files } }] },
          history: [
            {
              id: 'historie',
              ...historyHeading,
              action: { ...linkSource, loading: true },
              state: {
                kind: 'loading',
                skeleton: (
                  <RecordRow loading kind="history" date="">
                    {null}
                  </RecordRow>
                ),
              },
            },
          ],
        }}
      />
    </div>
  );
}
