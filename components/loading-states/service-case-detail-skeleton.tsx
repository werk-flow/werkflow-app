'use client';

import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { Skeleton } from '@/components/ui/skeleton';
import { useParams } from 'next/navigation';
import { WorkBillingPartiesSkeleton } from '@/components/auftraege/shared/work-billing-parties-skeleton';
import {
  callContact,
  routeToSite,
  editCase,
  planFollowUp,
  casePath,
  caseDocumentNote,
  CaseFiles,
} from '@/components/service/service-case-record';
import { RecordPage } from '@/components/shared/record-page';

function placeholder(id: string, title: string, lines = 2) {
  return {
    id,
    title,
    state: {
      kind: 'loading',
      skeleton: (
        <div className="space-y-2">
          {Array.from({ length: lines }, (_, index) => (
            <Skeleton key={index} className={index === lines - 1 ? 'h-3 w-2/3' : 'h-3 w-full'} />
          ))}
        </div>
      ),
    } as const,
  };
}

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
          customer: true,
          address: true,
          action: editCase,
          menu: true,
          quick: [callContact, routeToSite, editCase],
          next: { detail: true, action: planFollowUp },
          main: [
            placeholder('aussage', 'Ursprüngliche Kundenaussage', 3),
            placeholder('einschaetzung', 'Einschätzung', 6),
            placeholder('auftrag', 'Operativer Auftrag', 1),
            placeholder('nachweise', 'Arbeitsnachweise'),
            placeholder('zusammenhaenge', 'Zusammenhänge'),
          ],
          facts: [
            placeholder('kunde', 'Kunde & Einsatzort', 4),
            {
              id: 'rechnung',
              state: {
                kind: 'loading',
                skeleton: <WorkBillingPartiesSkeleton className="border-0 p-0 sm:p-0" />,
              },
            },
          ],
          side: {
            afterMain: [placeholder('anlagen', 'Betroffene Anlagen')],
            afterFacts: [
              {
                id: 'dokumente',
                state: {
                  kind: 'loading',
                  skeleton: (
                    <CaseFiles>
                      <ContextualDocumentsSkeleton
                        description={caseDocumentNote}
                        canUpload
                        canAttach
                        emphasizeUpload={false}
                      />
                    </CaseFiles>
                  ),
                },
              },
            ],
          },
          history: [placeholder('verlauf', 'Verlauf', 3)],
        }}
      />
    </div>
  );
}
