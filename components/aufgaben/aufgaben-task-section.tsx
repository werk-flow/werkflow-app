'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  Bot,
  CalendarClock,
  CalendarCog,
  CalendarX,
  ClipboardCheck,
  PhoneCall,
  Clock,
  Inbox,
  MessageSquare,
  Palmtree,
  ParkingSquare,
  Send,
  Smartphone,
  TriangleAlert,
  UserMinus,
  UserPlus,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import {
  attentionSectionAnchor,
  groupAttentionTasks,
  type AttentionTaskSection,
  type AttentionTaskSectionKey,
} from '@/lib/attention/task-sections';
import type { AttentionTask } from '@/lib/attention/types';
import { TaskRow } from './aufgaben-task-row';
import { RefusedPhoneTaskRow } from './refused-phone-task-row';
import type { RefusedPhoneSettlement } from './use-refused-phone-settlement';

/** A backlog section shows its first rows; „Alle anzeigen“ opens the rest. */
const BACKLOG_PREVIEW_ROWS = 3;

export const SECTION_PRESENTATION: Record<
  AttentionTaskSectionKey,
  { icon: React.ReactNode; title: string; testId: string; previewRows?: number }
> = {
  callback: {
    icon: <PhoneCall className="size-4" />,
    title: 'Rückruf überfällig',
    testId: 'attention-callback-tasks',
  },
  kiApproval: {
    icon: <Bot className="size-4" />,
    // The section names its assistant from its tasks (sectionTitle).
    title: 'Änderungen',
    testId: 'attention-ki-approval-tasks',
  },
  time: { icon: <Clock className="size-4" />, title: 'Zeitfreigaben', testId: 'attention-time-tasks' },
  vacation: {
    icon: <Palmtree className="size-4" />,
    title: 'Urlaubsanträge',
    testId: 'attention-vacation-tasks',
  },
  visitReplan: {
    icon: <CalendarX className="size-4" />,
    title: 'Einsätze umplanen',
    testId: 'attention-visit-replan-tasks',
  },
  visitReview: {
    icon: <TriangleAlert className="size-4" />,
    title: 'Besuch prüfen',
    testId: 'attention-visit-review-tasks',
  },
  refusedPhoneWork: {
    icon: <Smartphone className="size-4" />,
    title: 'Vom Handy nicht übernommen',
    testId: 'attention-refused-phone-tasks',
    previewRows: BACKLOG_PREVIEW_ROWS,
  },
  overdueJob: {
    icon: <AlarmClock className="size-4" />,
    title: 'Überfällige Aufträge',
    testId: 'attention-overdue-job-tasks',
    previewRows: BACKLOG_PREVIEW_ROWS,
  },
  dueMaintenance: {
    // Not the shell's Wrench: sharing it with these routes splits a shell chunk (lab.office.cold-start).
    icon: <CalendarCog className="size-4" />,
    title: 'Fällige Wartungen',
    testId: 'attention-due-maintenance-tasks',
    previewRows: BACKLOG_PREVIEW_ROWS,
  },
  request: {
    icon: <Inbox className="size-4" />,
    title: 'Offene Anfragen',
    testId: 'attention-request-tasks',
  },
  joinRequest: {
    icon: <UserPlus className="size-4" />,
    title: 'Beitrittsanfragen',
    testId: 'attention-join-request-tasks',
  },
  accountDeletion: {
    icon: <UserMinus className="size-4" />,
    title: 'Kontolöschungen',
    testId: 'attention-account-deletion-tasks',
  },
  siteAccess: {
    icon: <ClipboardCheck className="size-4" />,
    title: 'Zugang prüfen',
    testId: 'attention-site-access-tasks',
  },
  dispatchAcknowledgement: {
    icon: <Send className="size-4" />,
    title: 'Einsätze bestätigen',
    testId: 'attention-dispatch-tasks',
  },
  dispatchChallenge: {
    icon: <MessageSquare className="size-4" />,
    title: 'Offene Rückfragen',
    testId: 'attention-dispatch-challenge-tasks',
  },
  parkingReview: {
    icon: <ParkingSquare className="size-4" />,
    title: 'Wiedervorlagen',
    testId: 'attention-parking-review-tasks',
  },
  followUp: {
    icon: <CalendarClock className="size-4" />,
    title: 'Nachfassaktionen',
    testId: 'attention-follow-up-tasks',
  },
  dueDefect: {
    icon: <TriangleAlert className="size-4" />,
    title: 'Fällige Mängel',
    testId: 'attention-work-defect-tasks',
  },
  artifact: {
    icon: <ClipboardCheck className="size-4" />,
    title: 'Arbeitsnachweise',
    testId: 'attention-work-artifact-tasks',
  },
  extra: {
    icon: <ClipboardCheck className="size-4" />,
    title: 'Nachträge',
    testId: 'attention-order-extra-tasks',
    previewRows: BACKLOG_PREVIEW_ROWS,
  },
  handover: {
    icon: <ClipboardCheck className="size-4" />,
    title: 'Übergaben prüfen',
    testId: 'attention-work-handover-tasks',
    previewRows: BACKLOG_PREVIEW_ROWS,
  },
};

const TASKS_HEADING_ID = 'aufgaben-heading';

/** „Offene Aufgaben“ above its groups, for the page and its skeleton. */
export function AufgabenTaskSectionFrame({ children }: { children: React.ReactNode }) {
  return (
    <section className="space-y-4" aria-labelledby={TASKS_HEADING_ID}>
      {/* It takes the focus of the last entry's dialog when the entry leaves with it. */}
      <h2
        id={TASKS_HEADING_ID}
        tabIndex={-1}
        data-focus-key={TASKS_HEADING_ID}
        className="text-sm font-semibold focus-control"
      >
        Offene Aufgaben
      </h2>
      {children}
    </section>
  );
}

export function AufgabenTaskSection({
  tasks,
  settlement,
}: {
  tasks: AttentionTask[];
  settlement: RefusedPhoneSettlement;
}) {
  return (
    <AufgabenTaskSectionFrame>
      {tasks.length === 0 && (
        <EmptyState
          size="compact"
          title="Alles erledigt."
          reason="Keine Aufgabe wartet auf dich; neue erscheinen hier sofort."
          done
        />
      )}

      {groupAttentionTasks(tasks).map((section) => (
        <TaskGroup key={section.key} section={section} settlement={settlement} />
      ))}
    </AufgabenTaskSectionFrame>
  );
}

/**
 * A section's title. The WerkFlow KI section names the assistant its tasks carry: the server sets
 * the name, so no client page imports lib/ai/name beside the app shell.
 */
export function sectionTitle(section: AttentionTaskSection): string {
  const agent = section.tasks.find((task) => task.sourceType === 'ki_approval')?.agentName;
  return agent ? `Änderungen von ${agent}` : SECTION_PRESENTATION[section.key].title;
}

function taskKey(task: AttentionTask): string {
  return `${task.sourceType}:${task.sourceId}`;
}

function TaskGroup({
  section,
  settlement,
}: {
  section: AttentionTaskSection;
  settlement: RefusedPhoneSettlement;
}) {
  const { icon, testId, previewRows } = SECTION_PRESENTATION[section.key];
  const title = sectionTitle(section);
  const [showAll, setShowAll] = useState(false);
  const anchor = attentionSectionAnchor(section.key);
  const groupRef = useRef<HTMLDivElement>(null);
  // „Alle in Aufgaben“ opens this section: the tasks arrive after the page, so
  // the browser found no target for the hash. The section scrolls itself into view.
  useEffect(() => {
    if (window.location.hash === `#${anchor}`) groupRef.current?.scrollIntoView({ block: 'start' });
  }, [anchor]);
  const total = section.tasks.length;
  const shown = previewRows ?? total;
  // „Alle anzeigen“ renders the rest from the overview without a read; a long
  // backlog stays out of the page until then. An entry whose settlement failed
  // stays in sight with its reason.
  const visible = section.tasks.filter(
    (task, index) => showAll || index < shown || settlement.failures.has(task.sourceId),
  );

  return (
    <div id={anchor} ref={groupRef} className="scroll-mt-4 space-y-2" data-testid={testId}>
      <h3 className="flex items-center gap-1.5 px-1 text-sm font-medium text-muted-foreground">
        {icon}
        {title}
        {previewRows !== undefined && <span className="tabular-nums">({total})</span>}
      </h3>
      <Card className="gap-0 divide-y py-0">
        {/* One list: a row that moves across the preview's end keeps its focus and its open dialog. */}
        <div className="divide-y">
          {visible.map((task, position) => {
            if (task.sourceType !== 'field_sync_refusal') return <TaskRow key={taskKey(task)} task={task} />;
            // The row in this one's place once it has left: in the preview the next task, which moves up if it
            // was hidden, below it the next returned entry. The last row hands over to the one before it.
            const next = (position < shown ? section.tasks : visible)[position + 1];
            return (
              <RefusedPhoneTaskRow
                key={taskKey(task)}
                task={task}
                settlement={settlement}
                focusReturn={(next ?? visible[position - 1])?.sourceId ?? TASKS_HEADING_ID}
              />
            );
          })}
        </div>
        {total > shown && (
          <div className="flex items-center justify-between gap-2 px-4 py-2">
            <p className="text-xs text-muted-foreground tabular-nums">
              {showAll ? `Alle ${total}, die ältesten zuerst` : `Die ${shown} ältesten von ${total}`}
            </p>
            <Button
              variant="ghost"
              size="sm"
              // No aria-controls: a closing dialog returns focus to the button that controls its row's container.
              aria-expanded={showAll}
              onClick={() => setShowAll((current) => !current)}
            >
              {showAll ? 'Weniger anzeigen' : 'Alle anzeigen'}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
