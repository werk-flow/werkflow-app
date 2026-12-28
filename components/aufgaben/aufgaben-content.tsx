'use client';
import { PhoneSummary } from './aufgaben-preview';
import { SectionError } from '@/components/ui/section-error';
import { ListPage } from '@/components/shared/list-page';
import { StaleRegion } from '@/components/shared/stale-region';
import { UsableContent } from '@/components/shared/usable-content';
import { PersonnelOwnActionsSection } from '@/components/mitarbeiter/personnel-own-actions-section';
import { countAttentionItems } from '@/lib/attention/resolution';
import { AufgabenListSkeleton, useTaskLayout } from '@/components/loading-states/aufgaben-page-skeleton';
import { AufgabenNotificationsSection } from './aufgaben-notifications-section';
import { AufgabenOwnRequestsSection } from './aufgaben-own-requests-section';
import { AufgabenTaskSection } from './aufgaben-task-section';
import { useAufgabenOverview } from './use-aufgaben-overview';

export function AufgabenContent() {
  const { view, overview, settlement, ...actions } = useAufgabenOverview();
  const loaded = !view.isLoading && Boolean(overview);
  const counts = overview && countAttentionItems(overview);
  const { hide, fieldWorker, phonePlaceholder } = useTaskLayout(counts?.approvalsCount);
  const placeholder = view.isLoading && !hide ? null : undefined;
  const unread = counts?.unreadNotificationCount ?? 0;
  return (
    <ListPage
      title="Aufgaben"
      summary={
        counts && !hide ? (
          <>
            {counts.actionableCount} offen · {unread} neue{' '}
            {unread === 1 ? 'Benachrichtigung' : 'Benachrichtigungen'}
          </>
        ) : (
          placeholder
        )
      }
      phoneSummary={
        counts && !hide ? (
          fieldWorker ? (
            `${counts.actionableCount} offen`
          ) : (
            <PhoneSummary count={counts.approvalsCount} />
          )
        ) : view.isLoading ? (
          phonePlaceholder
        ) : undefined
      }
    >
      <div data-testid={loaded ? 'aufgaben-content' : undefined} data-loaded={loaded ? 'true' : undefined}>
        <PersonnelOwnActionsSection />
        {view.isLoading ? (
          <AufgabenListSkeleton fieldWorker={fieldWorker} />
        ) : !overview ? (
          <SectionError title="Die Aufgaben konnten nicht geladen werden" onRetry={view.replace} />
        ) : (
          <UsableContent name="aufgaben" count={overview.tasks.length}>
            <StaleRegion stale={view.isStale} onRetry={view.replace}>
              <AufgabenTaskSection
                fieldWorker={fieldWorker}
                tasks={overview.tasks}
                businessDate={overview.businessDate}
                settlement={settlement}
                notices={(preview) => (
                  <AufgabenNotificationsSection
                    preview={preview}
                    notifications={overview.notifications}
                    busy={actions.busy}
                    isMarkingAllRead={actions.isMarkingAllRead}
                    handleMarkRead={actions.handleMarkRead}
                    handleMarkAllRead={actions.handleMarkAllRead}
                  />
                )}
                own={<AufgabenOwnRequestsSection ownRequests={overview.ownRequests} />}
                ownCount={overview.ownRequests.length}
                unread={unread}
              />
            </StaleRegion>
          </UsableContent>
        )}
      </div>
    </ListPage>
  );
}
