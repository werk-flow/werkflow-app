'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type { CalendarView } from './calendar-container';
import {
  CALENDAR_MEMBER_FILTER_CLASS,
  CALENDAR_SWITCH_CLASS,
  CALENDAR_SWITCH_LABELS,
  CALENDAR_SWITCHES_CLASS,
  CalendarFilterFrame,
  calendarViewLabels,
  MemberFilterLabel,
} from './calendar-parts';
import { memberDisplayName, type CalendarMember } from './members';

interface CalendarViewTabsProps {
  view: CalendarView;
  onViewChange: (view: CalendarView) => void;
  members: CalendarMember[];
  /** null means every member. */
  selectedMemberIds: string[] | null;
  onSelectedMemberIdsChange: (memberIds: string[] | null) => void;
  isAdminOrManager: boolean;
  showWorkingHours: boolean;
  onShowWorkingHoursChange: (value: boolean) => void;
  showJobs: boolean;
  onShowJobsChange: (value: boolean) => void;
  /** The active view's own toolbar (the board's horizon, density and filters). */
  children?: ReactNode;
}

const CALENDAR_VIEWS: readonly CalendarView[] = ['day', 'week', 'month'];

function changeCalendarView(value: string, onViewChange: (view: CalendarView) => void): void {
  const nextView = CALENDAR_VIEWS.find((candidate) => candidate === value);
  if (nextView) onViewChange(nextView);
}

/** The manager's member filter behind its popover; null in the selection means every member. */
function CalendarMemberFilter({
  members,
  selectedMemberIds,
  onSelectedMemberIdsChange,
  selectedCount,
}: Pick<CalendarViewTabsProps, 'members' | 'selectedMemberIds' | 'onSelectedMemberIdsChange'> & {
  selectedCount: number;
}): React.JSX.Element {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={CALENDAR_MEMBER_FILTER_CLASS}>
          <MemberFilterLabel count={selectedCount} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(20rem,calc(100vw-1rem))] space-y-3 p-3 sm:w-80"
        align="end"
        collisionPadding={8}
      >
        <SearchableMultiSelect
          options={members.map((member) => ({
            value: member.user_id,
            label: memberDisplayName(member),
            description: member.email,
          }))}
          selectedIds={selectedMemberIds ?? members.map((member) => member.user_id)}
          onSelectionChange={(ids) => onSelectedMemberIdsChange(ids.length === members.length ? null : ids)}
          placeholder="Mitarbeiter wählen"
          ariaLabel="Mitarbeiter filtern"
          searchPlaceholder="Mitarbeiter suchen …"
          emptyMessage="Keine Mitarbeiter gefunden"
        />
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs"
            onClick={() => onSelectedMemberIdsChange(null)}
          >
            Alle auswählen
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-xs"
            onClick={() => onSelectedMemberIdsChange([])}
          >
            Keine auswählen
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CalendarViewTabs({
  view,
  onViewChange,
  members,
  selectedMemberIds,
  onSelectedMemberIdsChange,
  isAdminOrManager,
  showWorkingHours,
  onShowWorkingHoursChange,
  showJobs,
  onShowJobsChange,
  children,
}: CalendarViewTabsProps) {
  const selectedCount = selectedMemberIds ? selectedMemberIds.length : members.length;
  const labels = calendarViewLabels(isAdminOrManager);
  return (
    <CalendarFilterFrame toolbar={children}>
      <Tabs
        panels={false}
        value={view}
        onValueChange={(value) => changeCalendarView(value, onViewChange)}
        className="shrink-0"
      >
        <TabsList className="h-11 p-0 sm:h-9 sm:p-0.5">
          <TabsTrigger className="h-11 sm:h-8" value="day">
            {labels.day}
          </TabsTrigger>
          <TabsTrigger className="h-11 sm:h-8" value="week">
            {labels.week}
          </TabsTrigger>
          <TabsTrigger className="h-11 sm:h-8" value="month">
            {labels.month}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div role="group" aria-label="Angezeigte Einträge" className={CALENDAR_SWITCHES_CLASS}>
        <label className={cn(CALENDAR_SWITCH_CLASS, 'cursor-pointer select-none')}>
          <Checkbox
            checked={showWorkingHours}
            onCheckedChange={(checked) => onShowWorkingHoursChange(checked === true)}
          />
          <span
            className={cn(
              'transition-colors',
              showWorkingHours ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {CALENDAR_SWITCH_LABELS.workingHours}
          </span>
        </label>
        <label className={cn(CALENDAR_SWITCH_CLASS, 'cursor-pointer select-none')}>
          <Checkbox checked={showJobs} onCheckedChange={(checked) => onShowJobsChange(checked === true)} />
          <span className={cn('transition-colors', showJobs ? 'text-foreground' : 'text-muted-foreground')}>
            {CALENDAR_SWITCH_LABELS.jobs}
          </span>
        </label>
      </div>

      {isAdminOrManager && members.length > 0 && (
        <CalendarMemberFilter
          members={members}
          selectedMemberIds={selectedMemberIds}
          onSelectedMemberIdsChange={onSelectedMemberIdsChange}
          selectedCount={selectedCount}
        />
      )}
    </CalendarFilterFrame>
  );
}
