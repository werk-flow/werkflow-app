'use client';

import { useState } from 'react';

import { ListPage, ListPagePager } from '@/components/shared/list-page';
import { Section, type RegionState } from '@/components/shared/section';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { deletePhotoCase } from '@/lib/photo-cases/actions';
import type { PhotoCaseListEntry, PhotoCaseListQuery, PhotoCasePage } from '@/lib/photo-cases/list-page';
import { PHOTO_CASE_DELETE_FAILED, PHOTO_CASE_REFUSALS } from '@/lib/photo-cases/messages';
import { PHOTO_CASE_STAGE_LABELS, type PhotoCaseStage } from '@/lib/photo-cases/stages';
import { describeFailure } from '@werkflow/copy/action-messages';
import { NEW_PHOTO_LINK, PhotoCasesFrame } from './automations-frame';
import { PhotoCaseRows } from './photo-case-rows';
import { NewPhotoLinkDialog, PhotoLinkDialog, usePhotoLinkDialog } from './photo-link-dialog';
import { StageChart } from './stage-chart';

function DeletePhotoCaseDialog({
  organizationId,
  entry,
  onClose,
}: {
  organizationId: string;
  entry: PhotoCaseListEntry;
  onClose: () => void;
}) {
  const { showBanner } = useBanner();
  const remove = async () => {
    const result = await deletePhotoCase({ organizationId, caseId: entry.id });
    // Someone else deleted the customer first: that is what this press wanted.
    if (!result.success && result.error !== 'photo_case_not_found')
      return describeFailure(result.error, PHOTO_CASE_REFUSALS, PHOTO_CASE_DELETE_FAILED);
    showBanner({ variant: 'success', message: `„${entry.customerName}“ wurde gelöscht.` });
    return null;
  };
  return (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Kunde „${entry.customerName}“ löschen?`}
      description="Sein Link funktioniert dann nicht mehr. Das lässt sich nicht rückgängig machen."
      confirmLabel="Endgültig löschen"
      variant="destructive"
      onConfirm={remove}
    />
  );
}

/** `/automationen` of an organization with the release: the chart, and the customers of the chosen stage. */
export function AutomationsContent({
  organizationId,
  query,
  data,
}: {
  organizationId: string;
  query: PhotoCaseListQuery;
  data: PhotoCasePage;
}) {
  useRealtimeRouterRefresh({ tables: ['photo_cases'] });
  const navigation = useListNavigation();
  const [chosen, setChosen] = useState(query.stage);
  const [deleting, setDeleting] = useState<PhotoCaseListEntry | null>(null);
  const dialog = usePhotoLinkDialog(organizationId);
  const { counts, entries } = data;
  const customers = Object.values(counts).reduce((sum, count) => sum + count, 0);

  const choose = (stage: PhotoCaseStage) => {
    setChosen(stage);
    navigation.navigate({ schritt: stage === 'gesendet' ? null : stage, page: null });
  };
  const list: RegionState =
    entries.length > 0
      ? {
          kind: 'ready',
          content: (
            <PhotoCaseRows entries={entries} onFurtherLink={dialog.issueFurther} onDelete={setDeleting} />
          ),
        }
      : {
          kind: 'empty',
          empty:
            customers === 0
              ? {
                  title: 'Noch keine Kunden',
                  reason: 'Du hast noch keinem Kunden einen Link gegeben.',
                  action: (
                    <Button variant="outline" onClick={dialog.openForm}>
                      Ersten Link erstellen
                    </Button>
                  ),
                }
              : {
                  title: 'Kein Kunde in diesem Schritt',
                  reason: 'Alle Kunden sind gerade in einem anderen Schritt.',
                  nextStep: 'Wähle ihn oben im Ablauf.',
                },
        };

  return (
    <ListPage
      title="Automationen"
      primary={{ ...NEW_PHOTO_LINK, kind: 'action', onClick: dialog.openForm }}
      summary={
        <span className="text-sm">
          {customers} {customers === 1 ? 'Kunde' : 'Kunden'}
        </span>
      }
    >
      <PhotoCasesFrame
        chart={
          <StageChart
            counts={counts}
            selected={navigation.busy ? chosen : query.stage}
            onSelect={choose}
          />
        }
        results={{
          kind: 'ready',
          content: (
            <Section
              title={PHOTO_CASE_STAGE_LABELS[query.stage]}
              count={counts[query.stage]}
              state={list}
            />
          ),
        }}
        pagination={
          <ListPagePager
            label="Kunden"
            page={query.page}
            total={counts[query.stage]}
            busy={navigation.busy}
            onPageChange={(page) => navigation.navigate({ page })}
          />
        }
      />
      {dialog.step?.kind === 'form' ? (
        <NewPhotoLinkDialog
          organizationId={organizationId}
          onClose={dialog.close}
          onIssued={(issued) => {
            dialog.show(issued);
            // The new customer stands first in the first stage.
            if (query.stage !== 'gesendet' || query.page > 1) choose('gesendet');
          }}
        />
      ) : (
        dialog.step && (
          <PhotoLinkDialog step={dialog.step} onClose={dialog.close} onRetry={dialog.issueFurther} />
        )
      )}
      {deleting && (
        <DeletePhotoCaseDialog
          organizationId={organizationId}
          entry={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </ListPage>
  );
}
