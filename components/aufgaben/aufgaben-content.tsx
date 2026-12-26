'use client';
import { SectionError } from '@/components/ui/section-error';

import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { StaleRegion } from '@/components/shared/stale-region';
import { UsableContent } from '@/components/shared/usable-content';
import { PersonnelOwnActionsSection } from '@/components/mitarbeiter/personnel-own-actions-section';
import { AufgabenNotificationsFrame, AufgabenNotificationsSection } from './aufgaben-notifications-section';
import { AufgabenOwnRequestsFrame, AufgabenOwnRequestsSection } from './aufgaben-own-requests-section';
import { AufgabenTaskSection, AufgabenTaskSectionFrame } from './aufgaben-task-section';
import { useAufgabenOverview } from './use-aufgaben-overview';

export function AufgabenContent() {
  const { view, overview, settlement, busy, isMarkingAllRead, handleMarkRead, handleMarkAllRead } =
    useAufgabenOverview();

  const loaded = !view.isLoading && Boolean(overview);
  // The personnel section keeps one place while the overview loads, so it mounts and reads once.
  // Only the loaded marker's attributes change; it still spans the personnel section.
  return (
    <div
      className="mx-auto max-w-3xl space-y-8"
      data-testid={loaded ? 'aufgaben-content' : undefined}
      data-loaded={loaded ? 'true' : undefined}
    >
      <PersonnelOwnActionsSection />
      {view.isLoading ? (
        <AufgabenListSkeleton />
      ) : !overview ? (
        // Settled without any data: the first load failed.
        <SectionError title="Die Aufgaben konnten nicht geladen werden" onRetry={view.replace} />
      ) : (
        <UsableContent name="aufgaben" count={overview.tasks.length}>
          <StaleRegion stale={view.isStale} onRetry={view.replace} className="space-y-8">
            <AufgabenTaskSection tasks={overview.tasks} settlement={settlement} />

            <AufgabenNotificationsSection
              notifications={overview.notifications}
              busy={busy}
              isMarkingAllRead={isMarkingAllRead}
              handleMarkRead={handleMarkRead}
              handleMarkAllRead={handleMarkAllRead}
            />

            <AufgabenOwnRequestsSection ownRequests={overview.ownRequests} />
          </StaleRegion>
        </UsableContent>
      )}
    </div>
  );
}

const SKELETON_ROW_KEYS = [0, 1, 2] as const;

/**
 * Mirrors the loaded page: the three sections under their own headings, one
 * task group (icon + title, divided card of task rows), the notification card
 * (unread dot, text, "Gelesen" button slot) and one own request. Cards are not
 * clickable as a whole, so nothing here hovers.
 */
export function AufgabenListSkeleton() {
  return (
    <div className="space-y-8" aria-hidden="true">
      <AufgabenTaskSectionFrame>
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 px-1">
            <Skeleton className="size-4" />
            <Skeleton className="h-4 w-28" />
          </div>
          <Card className="gap-0 divide-y py-0">
            {SKELETON_ROW_KEYS.map((key) => (
              <ListRow key={key} variant="plain" skeleton className="space-y-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56 max-w-full" />
              </ListRow>
            ))}
          </Card>
        </div>
      </AufgabenTaskSectionFrame>
      <AufgabenNotificationsFrame>
        <Card className="gap-0 divide-y py-0">
          {SKELETON_ROW_KEYS.map((key) => (
            <div key={key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Skeleton className="size-2 shrink-0 rounded-full" />
                <Skeleton className="h-4 w-64 max-w-full" />
              </div>
              <Skeleton className="h-8 w-24" />
            </div>
          ))}
        </Card>
      </AufgabenNotificationsFrame>
      <AufgabenOwnRequestsFrame loading>
        <Card className="gap-0 py-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-20" />
          </div>
        </Card>
      </AufgabenOwnRequestsFrame>
    </div>
  );
}
