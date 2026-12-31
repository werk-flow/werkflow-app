'use client';

import { useParams } from 'next/navigation';
import type { ReactElement } from 'react';
import { ContextualDocumentsEmptyState } from '@/components/dokumente/contextual-documents-empty-state';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { ContractFacts } from '@/components/service/maintenance-contract-parts';
import {
  contractBack,
  contractFacts,
  contractFiles,
  plansTitle,
} from '@/components/service/maintenance-contract-record';
import { callContact, routeToSite } from '@/components/service/service-case-record';
import { ListPaginationSkeleton } from '@/components/shared/list-pagination';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordBody } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { textPlaceholder } from '@/components/shared/text-placeholder';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

const placeholderState = (skeleton: ReactElement) => ({ kind: 'loading', skeleton }) as const;

// The unseen words of a usual contract hold the width and the lines its own will take.
const facts = contractFacts({
  coverageNumber: 'WDV-2026-001',
  reference: null,
  validFrom: '2026-01-01',
  validUntil: '2026-12-31',
  noticeDate: null,
  renewalDate: null,
  reviewDueDate: null,
});
const site = (
  <div className="space-y-1">
    <div>
      {textPlaceholder('Wohnhaus', 'w-fit text-action')}
      {textPlaceholder('Musterstraße 125, 10115 Berlin', 'w-fit text-action')}
    </div>
    {textPlaceholder('Kim Beispiel', 'w-fit text-action')}
    {textPlaceholder('030 5550100', 'w-fit text-action')}
  </div>
);

export function MaintenanceContractSkeleton() {
  const number = useParams<{ coverageNumber: string }>()?.coverageNumber;
  return (
    <div className="h-full" role="status" aria-label="Wartungsvertrag wird geladen">
      <span className="sr-only">Wartungsvertrag wird geladen.</span>
      <RecordPageFrame
        variant="standard"
        back={contractBack}
        number={number ? decodeURIComponent(number) : 'Wartungsvertrag'}
        state={{
          kind: 'loading',
          badges: true,
          customer: true,
          address: true,
          quick: [callContact, routeToSite],
          main: [{ id: 'plaene', region: <MaintenanceContractPlansSkeleton /> }],
          facts: [
            {
              id: 'kunde',
              title: 'Kunde',
              state: placeholderState(textPlaceholder('Familie Mustermann', 'w-fit font-semibold')),
            },
            { id: 'einsatzort', title: 'Einsatzort', state: placeholderState(site) },
            {
              id: 'vertrag',
              title: 'Vertrag',
              state: placeholderState(<ContractFacts facts={facts} loading />),
            },
          ],
          side: {
            afterMain: [
              {
                id: 'beschreibung',
                title: 'Beschreibung',
                state: placeholderState(textPlaceholder('Nicht erfasst')),
              },
              {
                id: 'notiz',
                title: 'Interne Notiz',
                state: placeholderState(textPlaceholder('Nicht erfasst')),
              },
            ],
            afterFacts: [{ id: 'dokumente', region: <MaintenanceContractDocumentsSkeleton /> }],
          },
        }}
      />
    </div>
  );
}

/** One plan of one site: most contracts have no more. */
export function MaintenanceContractPlansSkeleton() {
  return (
    <div>
      <Section
        title={plansTitle}
        count={null}
        state={placeholderState(
          <RecordBody>
            <div>
              {textPlaceholder('Wohnhaus', 'w-fit text-action')}
              <ListRow variant="record" skeleton className="block">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-5.5 w-20 rounded-sm" />
                </div>
                <Skeleton className="mt-0.5 h-5 w-60 max-w-full" />
                <Skeleton className="mt-0.5 h-4 w-72 max-w-full" />
              </ListRow>
            </div>
          </RecordBody>,
        )}
      />
      <ListPaginationSkeleton />
    </div>
  );
}

/** Most contracts have no files yet, so the sentence of an empty list holds the place. */
export function MaintenanceContractDocumentsSkeleton() {
  return (
    <Section
      state={{
        kind: 'loading',
        skeleton: (
          <ContextualDocumentsSkeleton
            {...contractFiles}
            canUpload
            canAttach
            placeholder={
              <Skeleton>
                <div className="invisible">
                  <ContextualDocumentsEmptyState canUpload canAttach context={{}} />
                </div>
              </Skeleton>
            }
          />
        ),
      }}
    />
  );
}
