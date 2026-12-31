import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { SECTION_PRESENTATION, sectionTitle } from '@/components/aufgaben/aufgaben-task-section';
import { TaskRow } from '@/components/aufgaben/aufgaben-task-row';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { SideGroup, SideGroups } from '@/components/shared/list-panes';
import { Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { UsableContent } from '@/components/shared/usable-content';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import type { LiveViewState } from '@/hooks/use-live-view';
import {
  attentionSectionHref,
  groupOfficeStartTasks,
  type AttentionTaskSection,
} from '@/lib/attention/task-sections';
import type { AttentionTask } from '@/lib/attention/types';

/** How many items of a section the start page shows before „Alle in Aufgaben“. */
const PREVIEW_ROWS = 3;

/** One live read of the start page, as `useLiveView` reports it. */
export type OfficeStartRead<T> = Pick<LiveViewState<T>, 'data' | 'isLoading' | 'isStale' | 'replace'>;

/**
 * What needs Büro and Admin now, from the Aufgaben overview, due maintenance
 * included. „Nothing open“ needs the read current and no task left out here:
 * with personnel tasks only, the page leads to Aufgaben without naming them,
 * also after a failed refresh.
 */
export function OfficeStartView({
  attention,
}: {
  attention: OfficeStartRead<{ tasks: readonly AttentionTask[] }>;
}) {
  return (
    <div data-testid="office-start">
      <Section title="Was jetzt ansteht" state={officeState(attention)} />
    </div>
  );
}

function officeState(attention: OfficeStartRead<{ tasks: readonly AttentionTask[] }>): RegionState {
  if (attention.isLoading) return { kind: 'loading', skeleton: <OfficeStartSkeleton /> };
  if (!attention.data) {
    return {
      kind: 'failed',
      message: 'Deine offenen Aufgaben konnten nicht geladen werden',
      retry: attention.replace,
    };
  }
  const { tasks } = attention.data;
  const sections = groupOfficeStartTasks(tasks);
  return {
    kind: 'ready',
    content: (
      <UsableContent name="office-start" count={tasks.length}>
        {/* A failed refresh keeps what the last read showed, marked stale, but no longer says that all is done. */}
        <StaleRegion stale={attention.isStale} onRetry={attention.replace}>
          {sections.length > 0 ? (
            <SideGroups>
              {sections.map((section) => (
                <StartTaskSection key={section.key} section={section} testIdPrefix="office-start" />
              ))}
            </SideGroups>
          ) : (
            (tasks.length > 0 || !attention.isStale) && <NothingHere allDone={tasks.length === 0} />
          )}
        </StaleRegion>
      </UsableContent>
    ),
  };
}

function NothingHere({ allDone }: { allDone: boolean }) {
  if (allDone) {
    return (
      <EmptyState
        size="compact"
        title="Alles erledigt."
        reason="Keine Aufgabe ist offen; neue erscheinen hier sofort."
        done
      />
    );
  }
  return (
    <>
      <EmptyState
        size="compact"
        title="Hier steht gerade nichts an."
        reason="Andere offene Aufgaben findest du unter „Aufgaben“."
        done
      />
      <Button asChild variant="outline" size="sm">
        <Link href="/aufgaben">Aufgaben öffnen</Link>
      </Button>
    </>
  );
}

/**
 * One Aufgaben section on a start page: its heading with the count, an
 * optional note on why its tasks are here, its first items and the way into
 * Aufgaben. A section that holds only part of its Aufgaben section opens it
 * without promising all of its tasks.
 */
export function StartTaskSection({
  section,
  testIdPrefix,
  note,
  partOfAufgaben = false,
}: {
  section: AttentionTaskSection;
  testIdPrefix: string;
  note?: string | undefined;
  partOfAufgaben?: boolean;
}) {
  const { icon, testId } = SECTION_PRESENTATION[section.key];
  const title = sectionTitle(section);
  const total = section.tasks.length;
  return (
    <SideGroup
      testId={`${testIdPrefix}-${testId}`}
      icon={icon}
      title={title}
      count={total}
      note={note}
      more={
        <Button asChild variant="link" size="sm">
          <Link
            href={attentionSectionHref(section.key)}
            aria-label={
              partOfAufgaben ? `${title}: in Aufgaben öffnen` : `${title}: alle ${total} in Aufgaben`
            }
          >
            {partOfAufgaben ? 'In Aufgaben öffnen' : 'Alle in Aufgaben'}
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      }
    >
      {section.tasks.slice(0, PREVIEW_ROWS).map((task) => (
        <TaskRow key={`${task.sourceType}:${task.sourceId}`} task={task} />
      ))}
    </SideGroup>
  );
}
