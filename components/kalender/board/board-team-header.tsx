'use client';

import { memo } from 'react';
import { PlainButton } from '@/components/ui/plain-button';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BoardTeamGroup } from '@/lib/calendar/board-model';
import { BOARD_TEAM_NAME_CLASS, BoardTeamLine } from './board-parts';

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
    <BoardTeamLine>
      <PlainButton
        focusAppearance="surface"
        type="button"
        aria-expanded={!collapsed}
        className={cn(
          BOARD_TEAM_NAME_CLASS,
          'text-left text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground',
        )}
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
          <ChevronRight className="size-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="size-3.5" aria-hidden="true" />
        )}
        <span className="truncate">{group.name}</span>
        <span className="ml-auto tabular-nums">{group.rows.length}</span>
      </PlainButton>
    </BoardTeamLine>
  );
});
