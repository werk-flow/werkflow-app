import type { ReactElement } from 'react';
import { Save } from 'lucide-react';

import { DetailPageHeader } from '@/components/shared/detail-page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Section } from '@/components/shared/section';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

/** Route loading state of every handover page: the shell, header and section card of `WorkHandoverPage`. */
export function WorkHandoverPageSkeleton(): ReactElement {
  return (
    <PageShell>
      <DetailPageHeader
        breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }, { label: 'Übergabeprüfung' }]}
        title={<Skeleton className="h-7 w-64 max-w-full" />}
        subtitle="Übergabeprüfung"
      />
      <PageBody maxWidth="wide">
        <Card className="gap-0 border py-0" role="status" aria-label="Übergabe wird geladen">
          <div className="space-y-5 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">Übergabe an das Büro</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Kundenfähige Inhalte auswählen, prüfen und als unveränderliche Freigabe sichern.
                </p>
              </div>
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
            <Section
              title="Inhalte der nächsten Freigabe"
              count={null}
              action={{
                label: 'Entwurf speichern',
                icon: Save,
                outline: true,
                afterNote: true,
                loading: true,
              }}
              note="Arbeitsnachweise sind intern freigegeben. Dokumente müssen für das Kundenpaket bewusst ausgewählt werden."
              state={{
                kind: 'loading',
                skeleton: (
                  <div className="divide-y">
                    {Array.from({ length: 4 }).map((_, index) => (
                      <ListRow key={index} variant="record" skeleton className="flex items-start gap-3">
                        <Skeleton className="size-4.5" />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <Skeleton className="h-5 w-56 max-w-full" />
                          <Skeleton className="h-5 w-80 max-w-full" />
                        </div>
                      </ListRow>
                    ))}
                  </div>
                ),
              }}
            />
          </div>
        </Card>
      </PageBody>
    </PageShell>
  );
}
