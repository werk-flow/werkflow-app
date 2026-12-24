import { Link2, Pencil, Wrench } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { REQUEST_DOCUMENTS_DESCRIPTION, requestBack } from '@/components/anfragen/request-frame';
import { RequestHistoryCard } from '@/components/anfragen/request-history-card';
import { ContextualDocumentsEmptyState } from '@/components/dokumente/contextual-documents-empty-state';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { Section } from '@/components/shared/section';
import { RecordPage } from '@/components/shared/record-page';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

function DetailRows() {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className="h-5 w-full max-w-64" />
      ))}
    </div>
  );
}

function BillingName({ children }: { children?: ReactNode }) {
  return (
    <div className="mt-1.5 flex gap-2">
      <Skeleton className="h-5 w-28 shrink-0" />
      <div className="min-w-0 flex-1">
        <Skeleton className="h-5 w-full max-w-64 max-md:h-10" />
        {children}
      </div>
    </div>
  );
}

/** Reserve the lines of the empty message at the available width. */
function MessageSkeleton({ children }: { children: ReactElement }) {
  return (
    <Skeleton>
      <div className="invisible">{children}</div>
    </Skeleton>
  );
}

function RequestDocumentsSkeleton() {
  return (
    <ContextualDocumentsSkeleton
      description={REQUEST_DOCUMENTS_DESCRIPTION}
      canUpload
      emphasizeUpload={false}
      placeholder={
        <MessageSkeleton>
          <ContextualDocumentsEmptyState
            canUpload
            canAttach={false}
            context={{}}
            contextLabel="dieser Anfrage"
          />
        </MessageSkeleton>
      }
    />
  );
}

export default function AnfrageDetailLoading() {
  return (
    <RecordPage
      back={requestBack}
      number="Anfrage"
      state={{
        kind: 'loading',
        next: {
          label: 'Umwandeln',
          secondary: (
            <>
              <ButtonSkeleton size="sm" variant="outline">
                <Wrench />
                Als Servicefall übernehmen
              </ButtonSkeleton>
              <ButtonSkeleton size="sm" variant="outline">
                <Link2 />
                Zu Arbeit hinzufügen
              </ButtonSkeleton>
            </>
          ),
        },
        facts: {
          title: 'Kunde',
          state: {
            kind: 'loading',
            skeleton: (
              <>
                <Skeleton className="h-5 w-full" />
                <Skeleton className="hidden h-5 w-1/3 md:block" />
                <div className="pt-3">
                  <Section
                    title="Einsatzort"
                    density="fact"
                    state={{ kind: 'loading', skeleton: <Skeleton className="h-20 w-full max-md:h-10" /> }}
                  />
                </div>
              </>
            ),
          },
        },
        main: {
          title: 'Details',
          state: {
            kind: 'loading',
            skeleton: <RequestDetailsSkeleton />,
          },
        },
        side: {
          afterMain: {
            state: {
              kind: 'loading',
              skeleton: <RequestDocumentsSkeleton />,
            },
          },
        },
        history: {
          title: 'Verlauf',
          state: {
            kind: 'loading',
            skeleton: (
              <MessageSkeleton>
                <RequestHistoryCard events={[]} />
              </MessageSkeleton>
            ),
          },
        },
      }}
    />
  );
}

function RequestDetailsSkeleton() {
  return (
    <>
      <DetailRows />
      <BillingName />
      <BillingName>
        <Skeleton className="h-4 w-56 max-w-full" />
        <ButtonSkeleton className="mt-1.5" size="sm" variant="outline">
          <Pencil />
          Ändern
        </ButtonSkeleton>
      </BillingName>
      <div className="mt-1.5">
        <DetailRows />
      </div>
      <div className="mt-3 border-t pt-3">
        <Section
          title="Beschreibung"
          state={{
            kind: 'loading',
            skeleton: <Skeleton className="h-5 w-full max-w-xl max-md:h-10" />,
          }}
        />
      </div>
    </>
  );
}
