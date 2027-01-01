import type { ReactElement } from 'react';
import { ExternalLink, FilePenLine } from 'lucide-react';

import {
  HANDOVER_BACK,
  HANDOVER_FALLBACK,
  HANDOVER_WORK_LABELS,
  RELEASE_STEP,
} from '@/components/auftraege/handover/work-handover-frame';
import { LoadingField } from '@/components/loading-states/loading-field';
import { CALL_CUSTOMER, ROUTE_TO_CUSTOMER } from '@/components/shared/contact-actions';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';

/** A section whose words are still loading, with the room of its text lines. */
function linesLoading(count: 1 | 2 | 3) {
  return {
    kind: 'loading',
    skeleton: (
      <div className="grid gap-1">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-3/4" />
          </div>
        ))}
      </div>
    ),
  } as const;
}

const sources = (
  <div className="divide-y">
    {Array.from({ length: 4 }, (_, index) => (
      <ListRow key={index} variant="record" skeleton className="flex items-start gap-3">
        <Skeleton className="size-4.5" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <Skeleton className="h-5 w-56 max-w-full" />
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
      </ListRow>
    ))}
  </div>
);

/** Route loading state of every handover page: the record page of `WorkHandoverPage` before its release. */
export function WorkHandoverPageSkeleton({
  targetType = 'job',
}: {
  targetType?: WorkHandoverWorkspace['targetType'];
}): ReactElement {
  return (
    <div className="h-full" role="status" aria-label="Übergabe wird geladen">
      <span className="sr-only">Übergabe wird geladen.</span>
      <RecordPageFrame
        variant="standard"
        back={HANDOVER_BACK}
        number={HANDOVER_FALLBACK}
        state={{
          kind: 'loading',
          badges: true,
          // The state's words fill the line before it.
          customer: 'own-line',
          address: true,
          action: { label: HANDOVER_WORK_LABELS[targetType], icon: ExternalLink },
          quick: [CALL_CUSTOMER, ROUTE_TO_CUSTOMER],
          next: {
            title: RELEASE_STEP.title,
            detail: RELEASE_STEP.detail,
            action: RELEASE_STEP.release,
            secondary: [RELEASE_STEP.preview],
          },
          main: [
            { id: 'abschlusspruefungen', title: 'Abschlussprüfungen', state: linesLoading(1) },
            {
              id: 'inhalte',
              title: 'Inhalte der nächsten Freigabe',
              count: null,
              actions: [{ label: 'Entwurf speichern', icon: FilePenLine, outline: true, loading: true }],
              note: 'Arbeitsnachweise sind intern freigegeben. Dokumente müssen für das Kundenpaket bewusst ausgewählt werden.',
              state: { kind: 'loading', skeleton: sources },
            },
            {
              id: 'freigabe',
              title: 'Freigabe',
              state: {
                kind: 'loading',
                skeleton: (
                  <LoadingField label="Übergabevermerk" required>
                    <Skeleton className="h-15 w-full" />
                  </LoadingField>
                ),
              },
            },
          ],
          facts: [
            { id: 'kunde', title: 'Kunde', state: linesLoading(3) },
            { id: 'einsatzort', title: 'Einsatzort', state: linesLoading(2) },
            { id: 'uebergabe', title: 'Übergabe', state: linesLoading(1) },
          ],
          side: { afterMain: [{ id: 'hinweise', title: 'Hinweise', state: linesLoading(2) }] },
        }}
      />
    </div>
  );
}
