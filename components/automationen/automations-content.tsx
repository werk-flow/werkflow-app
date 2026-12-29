'use client';

import { useState, type ComponentProps, type ReactElement } from 'react';

import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { EmptyStateProps } from '@/components/ui/empty-state';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { PhotoCaseListEntry, PhotoCaseListQuery, PhotoCasePage } from '@/lib/photo-cases/list-page';
import { PHOTO_CASE_STAGE_LABELS, type PhotoCaseStage } from '@/lib/photo-cases/stages';
import { lastListPage } from '@/lib/ui/list-pagination';
import { NEW_PHOTO_LINK, PhotoCaseFigures } from './automations-frame';
import { DeletePhotoCaseDialog } from './delete-photo-case-dialog';
import { PHOTO_CASE_LIVE_TABLES } from './live-tables';
import { PhotoCaseRows } from './photo-case-rows';
import { PhotoLinkDialog } from './case-request-dialogs';
import { NewPhotoLinkDialog, usePhotoLinkDialog } from './photo-link-dialog';
import { useLastGoodData } from './use-last-good-data';

const customerCount = (counts: PhotoCasePage['counts']) =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

/** Why nobody is listed: this page of the stage is gone, no customer has a link yet, or all are in another stage. */
function emptyStage(pageGone: boolean, noCustomers: boolean, onCreate: () => void): EmptyStateProps {
  if (pageGone)
    return {
      title: 'Auf dieser Seite steht kein Kunde mehr',
      reason: 'In diesem Schritt sind es inzwischen weniger Kunden.',
      nextStep: 'Blättere unten zurück.',
    };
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
  query: { stage, page },
  data: { counts, entries },
  onCreate,
  onFurtherLink,
  onDelete,
}: {
  query: PhotoCaseListQuery;
  data: PhotoCasePage;
  onCreate: () => void;
} & Omit<ComponentProps<typeof PhotoCaseRows>, 'stage' | 'entries'>) {
  return (
    <Section
      title={PHOTO_CASE_STAGE_LABELS[stage]}
      count={counts[stage]}
      state={
        entries.length > 0
          ? {
              kind: 'ready',
              content: (
                <PhotoCaseRows
                  stage={stage}
                  entries={entries}
                  onFurtherLink={onFurtherLink}
                  onDelete={onDelete}
                />
              ),
            }
          : {
              kind: 'empty',
              empty: emptyStage(page > lastListPage(counts[stage]), customerCount(counts) === 0, onCreate),
            }
      }
    />
  );
}

type AutomationsProps = { organizationId: string; query: PhotoCaseListQuery };

/** `/automationen` of an organization with the release. `data` is null when the read failed. */
export function AutomationsContent({ data, ...props }: AutomationsProps & { data: PhotoCasePage | null }) {
  const key = `${props.organizationId}:${props.query.stage}:${props.query.page}`;
  const shown = useLastGoodData(key, data);
  return shown ? (
    <LoadedAutomations
      organizationId={props.organizationId}
      query={props.query}
      data={shown}
      refreshFailed={!data}
    />
  ) : (
    <ListPage title="Automationen">
      <ListPageContent
        results={{ kind: 'failed', message: 'Die Automationen konnten nicht geladen werden' }}
      />
    </ListPage>
  );
}

/** The page's content, which says so and offers the retry when its last refresh failed. */
function LastGoodCases({ refreshFailed, children }: { refreshFailed: boolean; children: ReactElement }) {
  const { refresh } = useRouterRefresh();
  return (
    <StaleRegion
      stale={refreshFailed}
      onRetry={async () => refresh()}
      notice="Die Kunden konnten nicht aktualisiert werden. Bitte versuche es erneut."
    >
      {children}
    </StaleRegion>
  );
}

/** Deletes a case from the list, which offers it only before the case is sent. */
function UnsentCaseDeletion({
  organizationId,
  entry,
  onClose,
}: {
  organizationId: string;
  entry: PhotoCaseListEntry;
  onClose: () => void;
}) {
  const { showBanner } = useBanner();
  return (
    <DeletePhotoCaseDialog
      organizationId={organizationId}
      photoCase={entry}
      sent={null}
      open
      onOpenChange={(open) => !open && onClose()}
      onDeleted={() => {
        showBanner({ variant: 'success', message: `Der Link für „${entry.customerName}“ wurde gelöscht.` });
      }}
    />
  );
}

/** The chart, and the customers of the chosen stage. */
function LoadedAutomations({
  organizationId,
  query,
  data,
  refreshFailed,
}: AutomationsProps & { data: PhotoCasePage; refreshFailed: boolean }) {
  useRealtimeRouterRefresh({ tables: PHOTO_CASE_LIVE_TABLES });
  const navigation = useListNavigation();
  const [chosen, setChosen] = useState(query.stage);
  const [deleting, setDeleting] = useState<PhotoCaseListEntry | null>(null);
  const dialog = usePhotoLinkDialog(organizationId);
  const { step } = dialog;
  const { counts } = data;
  const customers = customerCount(counts);
  const summary = `${customers} ${customers === 1 ? 'Kunde' : 'Kunden'}`;

  const choose = (stage: PhotoCaseStage) => {
    setChosen(stage);
    navigation.navigate({ schritt: stage === 'gesendet' ? null : stage, page: null });
  };
  return (
    <ListPage
      title="Automationen"
      primary={{ ...NEW_PHOTO_LINK, kind: 'action', onClick: dialog.openForm }}
      summary={<span className="text-sm">{summary}</span>}
    >
      <LastGoodCases refreshFailed={refreshFailed}>
        <ListPageContent
          figures={
            <PhotoCaseFigures
              counts={counts}
              selected={navigation.busy ? chosen : query.stage}
              onSelect={choose}
            />
          }
          results={{
            kind: 'ready',
            content: (
              <StageCustomers
                query={query}
                data={data}
                onCreate={dialog.openForm}
                onFurtherLink={dialog.issueFurther}
                onDelete={setDeleting}
              />
            ),
          }}
          pagination={{
            label: 'Kunden',
            page: query.page,
            total: counts[query.stage],
            busy: navigation.busy,
            onPageChange: (page) => navigation.navigate({ page }),
          }}
        />
      </LastGoodCases>
      {step?.kind === 'form' ? (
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
        step && <PhotoLinkDialog open step={step} onOpenChange={dialog.close} onRetry={dialog.issueFurther} />
      )}
      {deleting && (
        <UnsentCaseDeletion
          organizationId={organizationId}
          entry={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </ListPage>
  );
}
