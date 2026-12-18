import { Link2, Wrench } from 'lucide-react';
import { REQUEST_DOCUMENTS_DESCRIPTION, requestBack } from '@/components/anfragen/request-frame';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { Section } from '@/components/shared/section';
import { RecordPage } from '@/components/shared/record-page';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

function Lines({ rows }: { rows: number }) {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-5 w-full max-w-64" />
      ))}
    </div>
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
                <Lines rows={1} />
                <div className="pt-4">
                  <Section
                    title="Einsatzort"
                    density="fact"
                    state={{ kind: 'loading', skeleton: <Lines rows={2} /> }}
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
              skeleton: (
                <ContextualDocumentsSkeleton
                  description={REQUEST_DOCUMENTS_DESCRIPTION}
                  canUpload
                  emphasizeUpload={false}
                />
              ),
            },
          },
        },
        history: { title: 'Verlauf', state: { kind: 'loading', skeleton: <Lines rows={2} /> } },
      }}
    />
  );
}

function RequestDetailsSkeleton() {
  return (
    <>
      <Lines rows={5} />
      <Skeleton className="mt-1 h-4 w-56 max-w-full" />
      <Skeleton className="mt-1.5 h-8 w-24" />
      <div className="mt-1.5">
        <Lines rows={3} />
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
