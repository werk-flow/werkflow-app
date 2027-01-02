'use client';

import { CountBadge } from '@/components/ui/badge';
// eslint-disable-next-line no-restricted-syntax -- A button opens the registered SearchInput, as in GlobalSearchButton.
import { CircleHelp, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchInput } from '@/components/ui/search-input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
import { CALENDAR_DISPATCH_STATE_LABELS } from '@/lib/calendar/board';
import {
  CALENDAR_DISPATCH_FILTERS,
  CALENDAR_HORIZON_WEEKS,
  type CalendarPreferences,
} from '@/lib/calendar/preferences';

import {
  BOARD_FILTER_LABEL,
  BOARD_HORIZON_CLASS,
  BoardDensityLabel,
  BoardFilterSlot,
  BoardSearchSkeleton,
} from './board-parts';

import { useLayoutEffect, useRef, useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { useMediaQuery } from '@/hooks/use-media-query';
import { CalendarLayers, CalendarMemberFilter, layerClass } from '../calendar-filters';
import type { CalendarViewScope } from '../use-calendar-view-scope';

type BoardToolbarProps = {
  board: boolean;
  phone: boolean;
  members: CalendarViewScope['filterMembers'];
  showWorkingHours: boolean;
  onShowWorkingHoursChange: (show: boolean) => void;
  preferences: CalendarPreferences;
  onChange: (update: Partial<CalendarPreferences>) => void;
  teams: ReadonlyArray<{ id: string; name: string }>;
  showActualTime: boolean;
  onHelp: () => void;
};

type PreferenceChange = BoardToolbarProps['onChange'];

function horizonSelect(preferences: CalendarPreferences, onChange: PreferenceChange): React.JSX.Element {
  return (
    <Select
      value={String(preferences.horizonWeeks)}
      onValueChange={(value) => {
        const horizonWeeks = CALENDAR_HORIZON_WEEKS.find((weeks) => String(weeks) === value);
        if (horizonWeeks !== undefined) onChange({ horizonWeeks });
      }}
    >
      <SelectTrigger className={BOARD_HORIZON_CLASS} aria-label="Horizont">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {CALENDAR_HORIZON_WEEKS.map((weeks) => (
          <SelectItem key={weeks} value={String(weeks)}>
            {weeks === 1 ? '1 Woche' : `${weeks} Wochen`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function dispatchStateFilter(
  preferences: CalendarPreferences,
  onChange: PreferenceChange,
): React.JSX.Element {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">Einsatzstatus</legend>
      {CALENDAR_DISPATCH_FILTERS.map((state) => (
        <label key={state} className={layerClass}>
          <Checkbox
            checked={preferences.dispatchStates.includes(state)}
            onCheckedChange={(checked) =>
              onChange({
                dispatchStates: checked
                  ? [...preferences.dispatchStates, state]
                  : preferences.dispatchStates.filter((entry) => entry !== state),
              })
            }
          />
          {CALENDAR_DISPATCH_STATE_LABELS[state]}
        </label>
      ))}
    </fieldset>
  );
}

function displayOptions(
  preferences: CalendarPreferences,
  showActualTime: boolean,
  onChange: PreferenceChange,
): React.JSX.Element {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">Anzeige</legend>
      <label className={layerClass}>
        <Checkbox
          checked={preferences.onlyConflicts}
          onCheckedChange={(checked) => onChange({ onlyConflicts: checked === true })}
        />
        <span>
          Nur Konflikte
          <span className="block text-xs text-muted-foreground">
            Überbuchung, Rückfrage oder fehlende Verfügbarkeit
          </span>
        </span>
      </label>
      <label className={layerClass}>
        <Checkbox
          checked={preferences.hideWeekends}
          onCheckedChange={(checked) => onChange({ hideWeekends: checked === true })}
        />
        Wochenende ausblenden
      </label>
      <label className={layerClass}>
        <Checkbox
          checked={showActualTime}
          onCheckedChange={(checked) => onChange({ showActualTime: checked === true })}
        />
        Ist-Zeiten anzeigen
      </label>
    </fieldset>
  );
}

function BoardSearch({
  preferences,
  onChange,
  phone,
}: Pick<BoardToolbarProps, 'preferences' | 'onChange' | 'phone'>) {
  const hydrated = useHydrated();
  const wide = useMediaQuery('(min-width: 1536px)');
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const label = 'Plantafel durchsuchen';
  if (!hydrated && !preferences.search) return <BoardSearchSkeleton />;
  if (!phone && !wide && !open && !preferences.search)
    return (
      <Button variant="ghost" size="icon" label={label} onClick={() => setOpen(true)}>
        <Search />
      </Button>
    );
  return (
    <SearchInput
      value={preferences.search}
      onValueChange={(search) => onChange({ search })}
      aria-label={label}
      placeholder="Suchen …"
      wrapperClassName={phone ? 'w-full' : 'w-40'}
      ref={input}
      onBlur={() => setOpen(false)}
    />
  );
}

function BoardLayoutControls({ preferences, onChange }: Pick<BoardToolbarProps, 'preferences' | 'onChange'>) {
  const compact = preferences.density === 'compact';
  const label = compact ? 'Komfortabel anzeigen' : 'Kompakt anzeigen';
  return (
    <div className="flex items-center gap-2">
      {horizonSelect(preferences, onChange)}
      <Button
        variant={compact ? 'selected' : 'outline'}
        size="default"
        className="gap-2"
        aria-pressed={compact}
        onClick={() => onChange({ density: compact ? 'comfortable' : 'compact' })}
        aria-label={label}
        title={label}
      >
        <BoardDensityLabel compact={compact} />
      </Button>
    </div>
  );
}

function BoardFilterTrigger({ activeFilters }: { activeFilters: number }) {
  const label = activeFilters ? `${BOARD_FILTER_LABEL}, ${activeFilters} aktiv` : BOARD_FILTER_LABEL;
  return (
    <BoardFilterSlot>
      <PopoverTrigger asChild>
        <Button variant="outline" className="w-full border-input" aria-label={label} title={label}>
          <SlidersHorizontal aria-hidden />
          <span className="hidden @2xl:block">{BOARD_FILTER_LABEL}</span>
          {activeFilters > 0 && (
            <CountBadge tone="inverted" size="xs">
              {activeFilters}
            </CountBadge>
          )}
        </Button>
      </PopoverTrigger>
    </BoardFilterSlot>
  );
}

export function BoardToolbar(props: BoardToolbarProps) {
  const { preferences, onChange, teams, showActualTime, board, phone, members } = props;
  const [open, setOpen] = useState(false);
  const activeFilters = activeFilterCount(props);
  const search = board && <BoardSearch preferences={preferences} onChange={onChange} phone={phone} />;
  return (
    <>
      {!phone && search && <div className="hidden sm:block">{search}</div>}
      {members.length > 0 && (
        <CalendarMemberFilter
          members={members}
          selectedMemberIds={preferences.memberUserIds}
          onSelectedMemberIdsChange={(memberUserIds) => onChange({ memberUserIds })}
        />
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <BoardFilterTrigger activeFilters={activeFilters} />
        <PopoverContent
          align="end"
          className="w-[min(20rem,calc(100vw-1rem))] space-y-4"
          collisionPadding={8}
        >
          {phone && search}
          {board && <BoardLayoutControls preferences={preferences} onChange={onChange} />}
          <CalendarLayers
            showWorkingHours={props.showWorkingHours}
            onShowWorkingHoursChange={props.onShowWorkingHoursChange}
            showJobs={preferences.showJobs}
            onShowJobsChange={(showJobs) => onChange({ showJobs })}
          />
          {board && (
            <>
              <div className="space-y-1.5">
                <span className="text-sm font-medium">Team</span>
                <SearchableMultiSelect
                  options={teams.map((team) => ({ value: team.id, label: team.name }))}
                  selectedIds={preferences.teamIds}
                  onSelectionChange={(teamIds) => onChange({ teamIds })}
                  placeholder="Alle Teams"
                  ariaLabel="Teams filtern"
                  allowNone
                />
              </div>
              {dispatchStateFilter(preferences, onChange)}
              {displayOptions(preferences, showActualTime, onChange)}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  props.onHelp();
                }}
              >
                <CircleHelp aria-hidden />
                Tastenkürzel anzeigen
              </Button>
            </>
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}

function activeFilterCount({ preferences, board, showWorkingHours }: BoardToolbarProps) {
  return (
    Number(!preferences.showJobs) +
    Number(showWorkingHours) +
    (board
      ? preferences.teamIds.length +
        preferences.dispatchStates.length +
        Number(preferences.onlyConflicts) +
        Number(!!preferences.search) +
        Number(preferences.hideWeekends)
      : 0)
  );
}
