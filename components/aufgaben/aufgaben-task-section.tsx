'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  Layers,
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
import { ListPageSplit } from '@/components/shared/list-page-split';
import { ListFilters } from '@/components/shared/list-filters';
import { AreaTabs, TaskTabs } from './aufgaben-tabs';

import { useListPreview } from '@/components/shared/list-preview';
import { attentionItemKey } from '@/lib/attention/types';
import { TimeLink } from './aufgaben-own-requests-section';
import { EmptyState } from '@/components/ui/empty-state';
import {
  attentionSectionAnchor,
  groupAttentionTasks,
  type AttentionTaskSection,
  type AttentionTaskSectionKey,
} from '@/lib/attention/task-sections';
import type { AttentionTask } from '@/lib/attention/types';
import { TaskEntry, TaskPreview, AREA, type PreviewEvents } from './aufgaben-preview';
import { RefusedPhoneTaskRow } from './refused-phone-task-row';
import type { RefusedPhoneSettlement } from './use-refused-phone-settlement';

/** A backlog section shows its first rows; „Alle anzeigen“ opens the rest. */
const BACKLOG_PREVIEW_ROWS = 3;

export const SECTION_PRESENTATION: Record<
  AttentionTaskSectionKey,
  { icon: React.ReactElement<unknown, typeof Clock>; title: string; testId: string; previewRows?: number }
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

function readTab() {
  const tab = new URLSearchParams(globalThis.location?.search).get('tab');
  return tab === 'notes' || tab === 'own' ? tab : 'tasks';
}
function useTaskTab() {
  const [tab, setTab] = useState(readTab);
  useEffect(() => {
    function restore() {
      setTab(readTab());
    }
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  function changeTab(next: string) {
    const url = new URL(location.href);
    if (next === 'tasks') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    url.hash = '';
    history.pushState(null, '', url);
    setTab(readTab());
  }
  return [tab, changeTab] as const;
}
type TaskSectionProps = {
  fieldWorker?: boolean;
  tasks: AttentionTask[];
  settlement: RefusedPhoneSettlement;
  notices?: (preview: boolean) => React.ReactNode;
  own?: React.ReactNode;
  businessDate?: string;
  ownCount?: number;
  unread?: number;
};
export function AufgabenTaskSection(props: TaskSectionProps) {
  const { tasks, settlement, notices, own, ownCount = 0, unread = 0 } = props;
  const { area, areas, setArea, groups, toggle, desktop, rowProps, value, changeTab, selected, current } =
    useInbox(props);
  const filter = value === 'tasks' && (!areas || areas.size > 1) && (
    <AreaTabs areas={areas} value={area} onChange={setArea} />
  );
  const list = (
    <>
      <div
        data-focus-key={TASKS_HEADING_ID}
        tabIndex={-1}
        aria-label="Offene Aufgaben"
        role="region"
        className={desktop ? 'mb-4 focus-control' : 'focus-control'}
      >
        {tasks.length === 0 ? (
          <EmptyState
            size="compact"
            className="pt-4"
            title="Alles erledigt."
            reason="Keine Aufgabe wartet auf dich; neue erscheinen hier sofort."
            done
          />
        ) : groups.length === 0 ? (
          <EmptyState
            size="compact"
            className="pt-4"
            title="Keine Aufgaben gefunden"
            reason="Keine Aufgabe passt zu deiner Auswahl."
            onReset={() => setArea('Alle')}
          />
        ) : (
          groups.map((group) => (
            <TaskGroup
              key={group.section.key}
              {...group}
              settlement={settlement}
              rowProps={rowProps}
              desktop={desktop}
              toggle={() => toggle(group.section.key)}
            />
          ))
        )}
      </div>
      {desktop ? <TimeLink /> : <div className="mt-7.5">{own}</div>}
    </>
  );
  return (
    <ListPageSplit
      tabs={
        <TaskTabs
          counts={[tasks.length, unread, ownCount]}
          desktop={desktop}
          value={value}
          onChange={changeTab}
        />
      }
      filters={filter}
      phoneFilter={
        filter && (
          <ListFilters filters={[{ label: 'Bereich', value: area, icon: Layers, fields: () => filter }]} />
        )
      }
      results={{
        kind: 'ready',
        content: value === 'notes' ? notices?.(false) : value === 'own' ? own : list,
      }}
      detail={
        value === 'tasks' &&
        selected &&
        current && <TaskPreview section={current.section} task={selected} businessDate={props.businessDate} />
      }
      notes={value === 'tasks' && desktop && notices?.(Boolean(current))}
    />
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

type GroupProps = ReturnType<typeof useInbox>['groups'][number] & {
  settlement: RefusedPhoneSettlement;
  rowProps: (task: AttentionTask) => PreviewEvents;
  toggle: () => void;
  desktop: boolean;
};
function TaskGroup(props: GroupProps) {
  const { section, settlement, visible, shown, showAll, rowProps, toggle, desktop } = props;
  const { testId, previewRows } = SECTION_PRESENTATION[section.key];
  const anchor = attentionSectionAnchor(section.key);
  const groupRef = useRef<HTMLDivElement>(null);
  // „Alle in Aufgaben“ opens this section: the tasks arrive after the page, so
  // the browser found no target for the hash. The section scrolls itself into view.
  useEffect(() => {
    if (window.location.hash === `#${anchor}`) groupRef.current?.scrollIntoView({ block: 'start' });
  }, [anchor]);
  const total = section.tasks.length;

  return (
    <div
      role="group"
      aria-label={section.title + (previewRows ? ` (${total})` : '')}
      id={anchor}
      ref={groupRef}
      className="scroll-mt-4"
      data-testid={testId}
    >
      {visible.map((task, position) => {
        const entry = { desktop, events: rowProps(task) };
        const key = attentionItemKey(task);
        if (task.sourceType !== 'field_sync_refusal')
          return (
            <TaskEntry
              key={key}
              wrapDetails={Boolean(props.fieldWorker) && !desktop}
              {...entry}
              section={section}
              task={task}
            />
          );
        // The row in this one's place once it has left: in the preview the next task, which moves up if it
        // was hidden, below it the next returned entry. The last row hands over to the one before it.
        const next = (position < shown ? section.tasks : visible)[position + 1];
        return (
          <RefusedPhoneTaskRow
            key={key}
            {...entry}
            task={task}
            settlement={settlement}
            focusReturn={(next ?? visible[position - 1])?.sourceId ?? TASKS_HEADING_ID}
          />
        );
      })}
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
            onClick={toggle}
          >
            {showAll ? 'Weniger anzeigen' : 'Alle anzeigen'}
          </Button>
        </div>
      )}
    </div>
  );
}

function useInbox({ tasks, settlement, fieldWorker }: TaskSectionProps) {
  const [area, setArea] = useState('Alle');
  const [expanded, setExpanded] = useState<ReadonlySet<AttentionTaskSectionKey>>(() => new Set());
  function toggle(key: AttentionTaskSectionKey) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  const [tab, changeTab] = useTaskTab();
  const sections = groupAttentionTasks(tasks);
  const areas = fieldWorker ? new Set(sections.map(({ key }) => AREA[key])) : null;
  // A live update can remove the chosen area along with the switch that would clear it.
  if (areas && area !== 'Alle' && !areas.has(area)) setArea('Alle');
  const groups = sections
    .filter(({ key }) => area === 'Alle' || AREA[key] === area)
    .map((section) => {
      const { previewRows } = SECTION_PRESENTATION[section.key];
      const shown = previewRows ?? section.tasks.length;
      const showAll = expanded.has(section.key);
      const visible = section.tasks.filter(
        (task, index) => showAll || index < shown || settlement.failures.has(task.sourceId),
      );
      return {
        section: {
          ...section,
          title: sectionTitle(section),
          icon: SECTION_PRESENTATION[section.key].icon.type,
        },
        fieldWorker,
        shown,
        showAll,
        visible,
      };
    });
  const { desktop, selected, rowProps } = useListPreview<AttentionTask>(
    groups.flatMap((group) => group.visible),
    attentionItemKey,
    tab + area,
  );
  const current = groups.find((group) => selected && group.visible.includes(selected));
  const value = tab === 'own' && !desktop ? 'tasks' : tab;
  return { area, areas, setArea, groups, toggle, desktop, rowProps, value, changeTab, selected, current };
}
