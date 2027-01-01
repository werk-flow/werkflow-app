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
import { lastListPage, LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { NEW_PHOTO_LINK, PhotoCaseFigures, PhotoCaseRowsSkeleton } from './automations-frame';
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

/**
 * The customers of the chosen stage under its name. `entries` is null until they are read: the heading and the
 * number are known, so only the rows are placeholders.
 */
function StageCustomers({
  query: { stage, page },
  counts,
  entries,
  onCreate,
  onFurtherLink,
  onDelete,
}: {
  query: PhotoCaseListQuery;
  counts: PhotoCasePage['counts'];
  entries: PhotoCasePage['entries'] | null;
  onCreate: () => void;
} & Omit<ComponentProps<typeof PhotoCaseRows>, 'stage' | 'entries'>) {
  return (
    <Section
      title={PHOTO_CASE_STAGE_LABELS[stage]}
      count={counts[stage]}
      state={
        !entries || entries.length > 0
          ? {
              kind: 'ready',
              content: entries ? (
                <PhotoCaseRows
                  stage={stage}
                  entries={entries}
                  onFurtherLink={onFurtherLink}
                  onDelete={onDelete}
                />
              ) : (
                <PhotoCaseRowsSkeleton count={Math.min(counts[stage], LIST_PAGE_SIZE)} />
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

const readKey = (organizationId: string, { stage, page }: PhotoCaseListQuery) =>
  `${organizationId}:${stage}:${page}`;

/** What a pressed stage shows until its read arrives: nobody where its number says so, else its last customers. */
function stageEntries(count: number, last: PhotoCasePage | null): PhotoCasePage['entries'] | null {
  if (count === 0) return [];
  return last?.entries.length ? last.entries : null;
}

/** `/automationen` of an organization with the release. `data` is null when the read failed. */
export function AutomationsContent({ data, ...props }: AutomationsProps & { data: PhotoCasePage | null }) {
  const lastRead = useLastGoodData(readKey(props.organizationId, props.query), data);
  const shown = lastRead(readKey(props.organizationId, props.query));
  return shown ? (
    <LoadedAutomations
      organizationId={props.organizationId}
      query={props.query}
      data={shown}
      lastRead={lastRead}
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

/** A pressed stage counts from the press on, while the address and its read are still on their way. */
function usePressedStage(readQuery: PhotoCaseListQuery) {
  const navigation = useListNavigation();
  const [pressed, setPressed] = useState<PhotoCaseStage | null>(null);
  if (pressed && !navigation.busy) setPressed(null);
  const choose = (stage: PhotoCaseStage) => {
    setPressed(stage);
    navigation.navigate({ schritt: stage === 'gesendet' ? null : stage, page: null });
  };
  return { navigation, pressed, query: pressed ? { stage: pressed, page: 1 } : readQuery, choose };
}

/** The chart, and the customers of the chosen stage. */
function LoadedAutomations({
  organizationId,
  query: readQuery,
  data,
  lastRead,
  refreshFailed,
}: AutomationsProps & {
  data: PhotoCasePage;
  lastRead: (key: string) => PhotoCasePage | null;
  refreshFailed: boolean;
}) {
  useRealtimeRouterRefresh({ tables: PHOTO_CASE_LIVE_TABLES });
  const { navigation, pressed, query, choose } = usePressedStage(readQuery);
  const [deleting, setDeleting] = useState<PhotoCaseListEntry | null>(null);
  const dialog = usePhotoLinkDialog(organizationId);
  const { step } = dialog;
  const { counts } = data;
  const entries = pressed
    ? stageEntries(counts[pressed], lastRead(readKey(organizationId, query)))
    : data.entries;
  const customers = customerCount(counts);
  const summary = `${customers} ${customers === 1 ? 'Kunde' : 'Kunden'}`;

  return (
    <ListPage
      title="Automationen"
      primary={{ ...NEW_PHOTO_LINK, kind: 'action', onClick: dialog.openForm }}
      summary={<span className="text-sm">{summary}</span>}
    >
      <LastGoodCases refreshFailed={refreshFailed}>
        <ListPageContent
          figures={<PhotoCaseFigures counts={counts} selected={query.stage} onSelect={choose} />}
          results={{
            kind: 'ready',
            content: (
              <StageCustomers
                query={query}
                counts={counts}
                entries={entries}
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
