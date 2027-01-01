'use client';

import { useEffect, useMemo, useState } from 'react';
import { Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBanner } from '@/components/ui/banner';
import type { ReadFailure } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { expandTeamForAssignment } from '@/lib/qualifications/actions';

import { SearchableMultiSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';

export type OrgMemberOption = {
  userId: string;
  firstName: string;
  lastName: string;
  role?: string;
};

interface EmployeeMultiSelectProps {
  members: OrgMemberOption[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  assessedForDate?: string | null;
  onTeamApplied?: (teamId: string | null) => void;
  onTeamExpansionPendingChange?: (pending: boolean) => void;
  /** Why a member cannot be planned on the date, shown under their name. */
  memberNotes?: ReadonlyMap<string, string> | undefined;
  /** The member read failed; the open list says so and retries. */
  loadFailure?: ReadFailure | null;
  icon?: LucideIcon;
  disabled?: boolean;
}

function getMemberName(m: OrgMemberOption): string {
  const name = `${m.firstName} ${m.lastName}`.trim();
  return name || 'Unbenannt';
}

export function EmployeeMultiSelect({
  members,
  selectedIds,
  onSelectionChange,
  assessedForDate,
  onTeamApplied,
  onTeamExpansionPendingChange,
  memberNotes,
  loadFailure = null,
  icon,
  disabled = false,
}: EmployeeMultiSelectProps) {
  const { showBanner } = useBanner();
  const [teams, setTeams] = useState<Array<{ id: string; name: string }>>([]);
  const [pendingTeamId, setPendingTeamId] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    // Team shortcuts are optional and stay hidden when their options cannot be loaded.
    void readInBackground('assignment-team-options', {}, controller.signal).then((result) => {
      if (!controller.signal.aborted && result.success) setTeams(result.teams);
    });
    return () => controller.abort();
  }, []);
  const options: SearchableSelectOption[] = useMemo(
    () =>
      members.map((m) => ({
        value: m.userId,
        label: getMemberName(m),
        description: memberNotes?.get(m.userId),
      })),
    [members, memberNotes],
  );

  return (
    <div className="space-y-2">
      {teams.length > 0 && (
        <EmployeeTeamShortcuts
          showIcon={!icon}
          teams={teams}
          pendingTeamId={pendingTeamId}
          setPendingTeamId={setPendingTeamId}
          disabled={disabled}
          assessedForDate={assessedForDate}
          selectedIds={selectedIds}
          onSelectionChange={onSelectionChange}
          onTeamApplied={onTeamApplied}
          onTeamExpansionPendingChange={onTeamExpansionPendingChange}
          showBanner={showBanner}
        />
      )}
      <SearchableMultiSelect
        icon={icon}
        options={options}
        selectedIds={selectedIds}
        onSelectionChange={(ids) => {
          onSelectionChange(ids);
          onTeamApplied?.(null);
        }}
        placeholder="Mitarbeiter zuweisen"
        selectedLabel={(count) => (count === 1 ? '1 Mitarbeiter' : `${count} Mitarbeiter`)}
        searchPlaceholder="Mitarbeiter suchen…"
        emptyMessage="Kein Mitarbeiter gefunden"
        loadFailure={loadFailure}
        // A pending team expansion merges into the selection it started from,
        // so the selection stays fixed until the expansion settles.
        disabled={disabled || pendingTeamId !== null}
      />
    </div>
  );
}

type EmployeeTeamShortcutsProps = {
  showIcon: boolean;
  teams: Array<{ id: string; name: string }>;
  pendingTeamId: string | null;
  setPendingTeamId: (teamId: string | null) => void;
  disabled: boolean;
  assessedForDate: string | null | undefined;
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  onTeamApplied: ((teamId: string | null) => void) | undefined;
  onTeamExpansionPendingChange: ((pending: boolean) => void) | undefined;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

function EmployeeTeamShortcuts({
  showIcon,
  teams,
  pendingTeamId,
  setPendingTeamId,
  disabled,
  assessedForDate,
  selectedIds,
  onSelectionChange,
  onTeamApplied,
  onTeamExpansionPendingChange,
  showBanner,
}: EmployeeTeamShortcutsProps) {
  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label="Team für die Zuweisung übernehmen"
    >
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        {showIcon && <Users className="size-3.5" />}
        Team übernehmen:
      </span>
      {teams.map((team) => (
        <Button
          key={team.id}
          type="button"
          variant="outline"
          size="sm"
          aria-busy={pendingTeamId === team.id || undefined}
          disabled={disabled || (pendingTeamId !== null && pendingTeamId !== team.id)}
          onClick={async () => {
            if (pendingTeamId !== null) return;
            setPendingTeamId(team.id);
            onTeamExpansionPendingChange?.(true);
            try {
              const result = await expandTeamForAssignment({
                teamId: team.id,
                ...(assessedForDate !== undefined ? { assessedForDate } : {}),
              });
              if (!result.success) {
                showBanner({ variant: 'error', message: 'Das Team konnte nicht übernommen werden.' });
                return;
              }
              onSelectionChange([...new Set([...selectedIds, ...result.userIds])]);
              onTeamApplied?.(result.teamSourceId);
              if (result.skippedNames.length > 0) {
                const verb = result.skippedNames.length === 1 ? 'wurde' : 'wurden';
                showBanner({
                  variant: 'info',
                  message: `${result.skippedNames.join(', ')} ${verb} nicht übernommen, da kein aktiver App-Zugang verknüpft ist.`,
                });
              }
            } catch {
              showBanner({ variant: 'error', message: 'Das Team konnte nicht übernommen werden.' });
            } finally {
              setPendingTeamId(null);
              onTeamExpansionPendingChange?.(false);
            }
          }}
        >
          {team.name}
        </Button>
      ))}
    </div>
  );
}
