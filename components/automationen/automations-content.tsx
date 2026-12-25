'use client';

import { useState, type ComponentProps } from 'react';

import { ListPage, ListPagePager } from '@/components/shared/list-page';
import { Section } from '@/components/shared/section';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { EmptyStateProps } from '@/components/ui/empty-state';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useServerAction } from '@/hooks/use-server-action';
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
  const { run } = useServerAction(deletePhotoCase);
  return (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Kunde „${entry.customerName}“ löschen?`}
      description="Sein Link funktioniert dann nicht mehr. Das lässt sich nicht rückgängig machen."
      confirmLabel="Endgültig löschen"
      variant="destructive"
      onConfirm={async () => {
        const result = await run({ organizationId, caseId: entry.id });
        // Someone else deleted the customer first: that is what this press wanted.
        if (!result.success && result.error !== 'photo_case_not_found')
          return describeFailure(result.error, PHOTO_CASE_REFUSALS, PHOTO_CASE_DELETE_FAILED);
        showBanner({ variant: 'success', message: `„${entry.customerName}“ wurde gelöscht.` });
        return null;
      }}
    />
  );
}

const customerCount = (counts: PhotoCasePage['counts']) =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

/** Why the chosen stage lists nobody: no customer has a link yet, or everyone is in another stage. */
function emptyStage(noCustomers: boolean, onCreate: () => void): EmptyStateProps {
  return noCustomers
    ? {
        title: 'Noch keine Kunden',
        reason: 'Du hast noch keinem Kunden einen Link gegeben.',
        action: (
          <Button variant="outline" onClick={onCreate}>
            Ersten Link erstellen
          </Button>
        ),
      }
    : {
        title: 'Kein Kunde in diesem Schritt',
        reason: 'Deine Kunden stehen gerade in einem anderen Schritt.',
        nextStep: 'Wähle ihn oben im Ablauf.',
      };
}

/** The customers of the chosen stage under its name. */
function StageCustomers({
  stage,
  data: { counts, entries },
  onCreate,
  ...rowActions
}: {
  stage: PhotoCaseStage;
  data: PhotoCasePage;
  onCreate: () => void;
} & Omit<ComponentProps<typeof PhotoCaseRows>, 'stage' | 'entries'>) {
  return (
    <Section
      title={PHOTO_CASE_STAGE_LABELS[stage]}
      count={counts[stage]}
      state={
        entries.length > 0
          ? { kind: 'ready', content: <PhotoCaseRows stage={stage} entries={entries} {...rowActions} /> }
          : { kind: 'empty', empty: emptyStage(customerCount(counts) === 0, onCreate) }
      }
    />
  );
}

/** The cases, and what decides whether the member still does office work. */
const LIVE_TABLES = [
  'employee_records',
  'organization_members',
  'personnel_access_lifecycles',
  'personnel_onboarding_requirements',
  'photo_cases',
] as const;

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
  useRealtimeRouterRefresh({ tables: LIVE_TABLES });
  const navigation = useListNavigation();
  const [chosen, setChosen] = useState(query.stage);
  const [deleting, setDeleting] = useState<PhotoCaseListEntry | null>(null);
  const dialog = usePhotoLinkDialog(organizationId);
  const { counts } = data;
  const customers = customerCount(counts);

  const choose = (stage: PhotoCaseStage) => {
    setChosen(stage);
    navigation.navigate({ schritt: stage === 'gesendet' ? null : stage, page: null });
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
          <StageChart counts={counts} selected={navigation.busy ? chosen : query.stage} onSelect={choose} />
        }
        results={{
          kind: 'ready',
          content: (
            <StageCustomers
              stage={query.stage}
              data={data}
              onCreate={dialog.openForm}
              onFurtherLink={dialog.issueFurther}
              onDelete={setDeleting}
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
