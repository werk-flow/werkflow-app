'use client';

import { ContextualDocumentsEmptyState } from '@/components/dokumente/contextual-documents-empty-state';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { MapPin } from 'lucide-react';
import { useParams } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { WorkBillingPartiesSkeleton } from '@/components/auftraege/shared/work-billing-parties-skeleton';
import {
  AssessmentFrame,
  CaseHistoryTitle,
  callContact,
  routeToSite,
  editCase,
  planFollowUp,
  followUpDetail,
  casePath,
  caseDocumentNote,
  evidenceHeading,
  linkEvidence,
  linkRelation,
  newJobLabel,
  newJobNote,
  noRelations,
  relationsHeading,
} from '@/components/service/service-case-record';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';

/** Unseen words hold the width and the lines they will take. */
function Words({ children }: { children: ReactNode }) {
  return (
    <Skeleton className="w-fit">
      <span className="invisible">{children}</span>
    </Skeleton>
  );
}

function Line() {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className="h-3.5 w-2/3" />
    </div>
  );
}

function loading(skeleton: ReactElement) {
  return { kind: 'loading', skeleton } as const;
}

const value = <Line />;
// Values of a usual length: on a phone and in the narrow column they wrap as the case's own do.
const statement = <Words>Die Heizung bleibt kalt. Bitte einen Termin für die Reparatur abstimmen.</Words>;
const customer = (
  <>
    <div className="font-semibold">
      <Words>Bäckerei & Konditorei Mustermann GmbH</Words>
    </div>
    <div>
      <Words>
        <MapPin aria-hidden className="inline size-4" /> Technikraum im Verwaltungsgebäude
      </Words>
      <Words>Musterstraße 125, 10115 Berlin</Words>
    </div>
  </>
);
/** One device: its name, and its number in small words. */
const equipment = (
  <ListRow variant="record">
    <Line />
    <div className="flex h-4 items-center">
      <Skeleton className="h-3 w-24" />
    </div>
  </ListRow>
);
/** A case that has just been taken in has no files yet. */
const noDocuments = (
  <Skeleton>
    <div className="invisible">
      <ContextualDocumentsEmptyState canUpload canAttach context={{}} />
    </div>
  </Skeleton>
);
/** The sections of the work, with the fixed words of the case that has just been taken in. */
const work = [
  { id: 'aussage', title: 'Ursprüngliche Kundenaussage', state: loading(statement) },
  {
    id: 'einschaetzung',
    title: 'Einschätzung',
    stacked: true,
    state: loading(<AssessmentFrame charge={value} access={value} triage={value} />),
  },
  {
    id: 'auftrag',
    title: 'Operativer Auftrag',
    stacked: true,
    state: loading(
      <>
        <Words>{newJobNote}</Words>
        <ButtonSkeleton variant="outline">{newJobLabel}</ButtonSkeleton>
      </>,
    ),
  },
  {
    id: 'nachweise',
    ...evidenceHeading,
    action: { ...linkEvidence, loading: true },
    state: loading(<Line />),
  },
  {
    id: 'zusammenhaenge',
    ...relationsHeading,
    action: { ...linkRelation, loading: true },
    state: loading(<Words>{`${noRelations.title} ${noRelations.reason} ${noRelations.nextStep}`}</Words>),
  },
] as const;

export function ServiceCaseDetailSkeleton() {
  const caseNumber = useParams<{ caseNumber: string }>()?.caseNumber;
  return (
    <div className="h-full" role="status" aria-label="Servicefall wird geladen">
      <span className="sr-only">Servicefall wird geladen.</span>
      <RecordPage
        back={casePath.back}
        crumbs={casePath.crumbs}
        variant="standard"
        number={caseNumber ?? 'Servicefall'}
        state={{
          kind: 'loading',
          badges: true,
          customer: 'own-line',
          address: true,
          action: editCase,
          menu: true,
          quick: [callContact, routeToSite, editCase],
          feedback: (
            <div className="flex h-5 items-center">
              <Skeleton className="h-3.5 w-64 max-w-full" />
            </div>
          ),
          next: { detail: followUpDetail, action: planFollowUp },
          main: work,
          facts: [
            { id: 'kunde', title: 'Kunde & Einsatzort', state: loading(customer) },
            {
              id: 'rechnung',
              state: loading(<WorkBillingPartiesSkeleton bare />),
            },
          ],
          side: {
            afterMain: [{ id: 'anlagen', title: 'Betroffene Anlagen', state: loading(equipment) }],
            afterFacts: [
              {
                id: 'dokumente',
                state: loading(
                  <ContextualDocumentsSkeleton
                    description={caseDocumentNote}
                    canUpload
                    canAttach
                    emphasizeUpload={false}
                    bare
                    placeholder={noDocuments}
                  />,
                ),
              },
            ],
          },
          history: [
            {
              id: 'verlauf',
              state: loading(
                <>
                  <CaseHistoryTitle />
                  <RecordRow loading kind="history" date="">
                    {null}
                  </RecordRow>
                </>,
              ),
            },
          ],
        }}
      />
    </div>
  );
}
