'use client';

// The record page takes its icons as components, which only a client file can hand over.
import { ArrowRightLeft, Link2, Navigation, Pencil, Phone, Wrench } from 'lucide-react';

import { REQUEST_DOCUMENTS_DESCRIPTION, requestBack } from '@/components/anfragen/request-frame';
import { RequestHistorySkeleton } from '@/components/anfragen/request-history-card';
import {
  RequestCustomerSkeleton,
  RequestDescriptionSkeleton,
  RequestDocumentsPlaceholder,
  RequestFactsSkeleton,
  RequestSiteSkeleton,
} from '@/components/anfragen/request-skeletons';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { RecordPage } from '@/components/shared/record-page';

export default function AnfrageDetailLoading() {
  return (
    <RecordPage
      variant="standard"
      back={requestBack}
      number="Anfrage"
      state={{
        kind: 'loading',
        badges: 'small',
        customer: 'own-line',
        address: true,
        action: { label: 'Bearbeiten', icon: Pencil },
        menu: true,
        quick: [
          { label: 'Anrufen', icon: Phone },
          { label: 'Route', icon: Navigation },
        ],
        next: {
          action: { label: 'Umwandeln', icon: ArrowRightLeft },
          secondary: [
            { label: 'Als Servicefall übernehmen', icon: Wrench },
            { label: 'Zu Arbeit hinzufügen', icon: Link2 },
          ],
        },
        facts: [
          {
            id: 'kunde',
            title: 'Kunde',
            state: { kind: 'loading', skeleton: <RequestCustomerSkeleton /> },
          },
          {
            id: 'einsatzort',
            title: 'Einsatzort',
            state: { kind: 'loading', skeleton: <RequestSiteSkeleton /> },
          },
        ],
        main: [
          { id: 'details', title: 'Details', state: { kind: 'loading', skeleton: <RequestFactsSkeleton /> } },
          {
            id: 'beschreibung',
            title: 'Beschreibung',
            state: { kind: 'loading', skeleton: <RequestDescriptionSkeleton /> },
          },
        ],
        side: {
          afterFacts: [
            {
              id: 'dokumente',
              state: {
                kind: 'loading',
                skeleton: (
                  <ContextualDocumentsSkeleton
                    description={REQUEST_DOCUMENTS_DESCRIPTION}
                    canUpload
                    emphasizeUpload={false}
                    placeholder={<RequestDocumentsPlaceholder />}
                  />
                ),
              },
            },
          ],
        },
        history: [
          {
            id: 'verlauf',
            title: 'Verlauf',
            state: { kind: 'loading', skeleton: <RequestHistorySkeleton /> },
          },
        ],
      }}
    />
  );
}
