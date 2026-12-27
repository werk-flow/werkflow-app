'use client';
import { useParams } from 'next/navigation';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { RecordPage } from '@/components/shared/record-page';
import { Section } from '@/components/shared/section';
import { FormPair } from '@/components/shared/form-pair';
import { Skeleton } from '@/components/ui/skeleton';
import { equipmentPath, changeState } from '@/components/service/equipment-record';
import {
  callContact,
  routeToSite,
  editCase,
  CaseFiles,
  caseDocumentNote,
} from '@/components/service/service-case-record';

function equipmentPlaceholder(id: string, title: string, lines: number) {
  const skeleton = (
    <div className="space-y-2">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-4 w-2/3" />
      ))}
    </div>
  );
  return { id, title, state: { kind: 'loading', skeleton } as const };
}

export function EquipmentDetailSkeleton() {
  const number = useParams<{ equipmentNumber: string }>()?.equipmentNumber;
  const files = (
    <CaseFiles>
      <ContextualDocumentsSkeleton
        description={caseDocumentNote}
        canUpload
        canAttach
        emphasizeUpload={false}
      />
    </CaseFiles>
  );
  const pairs = (
    <div className="space-y-4">
      {Array.from({ length: 5 }, (_, i) => (
        <FormPair key={i}>
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-10 w-2/3" />
        </FormPair>
      ))}
    </div>
  );
  const data = (
    <Section
      title="Anlagendaten"
      action={{ ...changeState, outline: true, onClick: () => {} }}
      state={{ kind: 'loading', skeleton: pairs }}
    />
  );
  return (
    <div className="h-full" role="status" aria-label="Anlage wird geladen">
      <span className="sr-only">Anlage wird geladen.</span>
      <RecordPage
        variant="standard"
        back={equipmentPath.back}
        crumbs={equipmentPath.crumbs}
        number={number ?? 'Anlage'}
        state={{
          kind: 'loading',
          badges: true,
          customer: true,
          address: true,
          action: editCase,
          menu: true,
          quick: [callContact, routeToSite, editCase],
          main: [
            { id: 'daten', state: { kind: 'loading', skeleton: data } },
            equipmentPlaceholder('arbeit', 'Verknüpfte Arbeit', 2),
          ],
          facts: [
            equipmentPlaceholder('kunde', 'Kunde & Einsatzort', 4),
            equipmentPlaceholder('kennungen', 'Kennungen', 2),
          ],
          side: { afterFacts: [{ id: 'dokumente', state: { kind: 'loading', skeleton: files } }] },
          history: [equipmentPlaceholder('historie', 'Servicehistorie', 3)],
        }}
      />
    </div>
  );
}
