'use client';

import { memo } from 'react';
import { PlainButton } from '@/components/ui/plain-button';
import { CalendarTeamRow } from '@/components/shared/calendar-grid';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { BoardTeamGroup } from '@/lib/calendar/board-model';

type BoardTeamHeaderProps = {
  group: BoardTeamGroup;
  collapsed: boolean;
  setCollapsedTeams: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
};

/** A team's header row on the Plantafel: name, row count and the collapse toggle. */
export const BoardTeamHeader = memo(function BoardTeamHeader({
  group,
  collapsed,
  setCollapsedTeams,
}: BoardTeamHeaderProps): React.JSX.Element {
  return (
    <CalendarTeamRow>
      <PlainButton
        focusAppearance="surface"
        type="button"
        aria-expanded={!collapsed}
        className="flex w-full min-w-0 items-center gap-1 pr-2 text-left hover:text-foreground"
        onClick={() =>
          setCollapsedTeams((previous) => {
            const next = new Set(previous);
            if (next.has(group.key)) next.delete(group.key);
            else next.add(group.key);
            return next;
          })
        }
      >
        {collapsed ? (
          <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{group.name}</span>
        <span className="ml-auto tabular-nums">{group.rows.length}</span>
      </PlainButton>
    </CalendarTeamRow>
  );
});
