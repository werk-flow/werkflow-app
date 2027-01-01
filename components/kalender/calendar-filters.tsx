'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SearchInput } from '@/components/ui/search-input';
import { MemberFilterLabel } from '@/components/shared/calendar-page';
import { memberDisplayName, type CalendarMember } from './members';

/** Both ends of the team filter's selection; null means every member. */
function MemberSelectionActions({ onChange }: { onChange: (members: string[] | null) => void }) {
  return (
    <div className="flex gap-2">
      <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={() => onChange(null)}>
        Alle auswählen
      </Button>
      <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={() => onChange([])}>
        Keine auswählen
      </Button>
    </div>
  );
}

export const layerClass = 'flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-0';

type MemberFilterProps = {
  members: CalendarMember[];
  selectedMemberIds: string[] | null;
  onSelectedMemberIdsChange: (members: string[] | null) => void;
};

/** The manager's member filter behind its popover; null in the selection means every member. */
export function CalendarMemberFilter({
  members,
  selectedMemberIds,
  onSelectedMemberIdsChange,
}: MemberFilterProps) {
  const [search, setSearch] = useState('');
  const selected = members
    .map((member) => member.user_id)
    .filter((id) => !selectedMemberIds || selectedMemberIds.includes(id));
  const count = selected.length;
  const query = search.trim().toLocaleLowerCase('de');
  const matches = members.filter((member) =>
    [memberDisplayName(member), member.email].some((value) => value.toLocaleLowerCase('de').includes(query)),
  );
  return (
    <Popover onOpenChange={() => setSearch('')}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={`Team: ${selectedMemberIds === null ? 'Alle' : count} · Mitarbeiter (${count})`}
          className="gap-1.5 border-input"
        >
          <MemberFilterLabel count={selectedMemberIds === null ? null : count} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(20rem,calc(100vw-1rem))] space-y-3 p-3 sm:w-80"
        align="end"
        collisionPadding={8}
      >
        <SearchInput
          aria-label="Mitarbeiter filtern"
          placeholder="Mitarbeiter suchen …"
          value={search}
          onValueChange={setSearch}
        />
        <MemberSelectionActions onChange={onSelectedMemberIdsChange} />
        <div className="max-h-64 space-y-2 overflow-y-auto p-1">
          {matches.map((member) => (
            <label key={member.user_id} className={layerClass}>
              <Checkbox
                checked={selected.includes(member.user_id)}
                onCheckedChange={(checked) => {
                  const next = checked
                    ? [...selected, member.user_id]
                    : selected.filter((id) => id !== member.user_id);
                  onSelectedMemberIdsChange(next.length === members.length ? null : next);
                }}
              />
              <span className="min-w-0 wrap-anywhere">
                {memberDisplayName(member)}
                {memberDisplayName(member) !== member.email && (
                  <span className="block text-xs text-muted-foreground">{member.email}</span>
                )}
              </span>
            </label>
          ))}
          {!matches.length && (
            <EmptyState
              size="compact"
              title="Keine Mitarbeiter gefunden"
              reason="Kein Name und keine E-Mail-Adresse passen zu deiner Suche."
              resetLabel="Suche leeren"
              onReset={() => setSearch('')}
            />
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CalendarLayers({
  showWorkingHours,
  onShowWorkingHoursChange,
  showJobs,
  onShowJobsChange,
}: {
  showWorkingHours: boolean;
  onShowWorkingHoursChange: (value: boolean) => void;
  showJobs: boolean;
  onShowJobsChange: (value: boolean) => void;
}) {
  return (
    <div role="group" aria-label="Angezeigte Einträge" className="flex flex-wrap gap-x-4 text-sm">
      <label className={layerClass}>
        <Checkbox checked={showJobs} onCheckedChange={(v) => onShowJobsChange(v === true)} />
        Termine
      </label>
      <label className={layerClass}>
        <Checkbox checked={showWorkingHours} onCheckedChange={(v) => onShowWorkingHoursChange(v === true)} />
        Arbeitszeiten
      </label>
    </div>
  );
}
