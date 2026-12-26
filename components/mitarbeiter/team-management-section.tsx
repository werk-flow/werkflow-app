'use client';

import type { DirectoryFilters } from './directory-filters';
import { Section } from '@/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { ManagementFormColumn } from './management-row';
import { TeamManagementCreateForm } from './team-management-create-form';
import { TeamManagementDissolveDialog } from './team-management-dissolve-dialog';
import { TeamManagementPendingRow, TeamManagementTeamRow } from './team-management-team-card';
import { useTeamManagement, type TeamManagementInput } from './use-team-management';

export function TeamManagementSection({
  teams,
  teamMemberships,
  employees,
  filters,
}: TeamManagementInput & { filters?: DirectoryFilters }) {
  const management = useTeamManagement({ teams, teamMemberships, employees });
  const activeTeams = management.activeTeams.filter(
    ({ item, isOptimistic }) => !filters || isOptimistic || filters.matches(item.name),
  );
  const dissolvedTeams = management.dissolvedTeams.filter((team) => !filters || filters.matches(team.name));

  const form = (
    <ManagementFormColumn>
      <TeamManagementCreateForm management={management} />
    </ManagementFormColumn>
  );
  if (!activeTeams.length && !dissolvedTeams.length && filters?.miss)
    return (
      <div>
        {form}
        {filters.miss}
      </div>
    );
  return (
    <div>
      {form}

      {(!filters?.miss || activeTeams.length > 0) && (
        <div className="not-first:mt-7.5">
          <Section
            title="Aktive Teams"
            {...(activeTeams.length > 0 && { count: activeTeams.length })}
            state={
              activeTeams.length === 0
                ? {
                    kind: 'empty',
                    empty: {
                      size: 'compact',
                      title: 'Noch keine Teams angelegt.',
                      reason: 'Teams fassen Leute zusammen, die oft gemeinsam rausfahren.',
                      nextStep: 'Lege oben das erste an.',
                    },
                  }
                : {
                    kind: 'ready',
                    content: (
                      <div className="divide-y">
                        {activeTeams.map(({ item: team, isOptimistic, tempId }) =>
                          tempId === null ? (
                            <TeamManagementTeamRow
                              key={team.id}
                              team={team}
                              isOptimistic={isOptimistic}
                              management={management}
                            />
                          ) : (
                            <TeamManagementPendingRow key={team.id} team={team} />
                          ),
                        )}
                      </div>
                    ),
                  }
            }
          />
        </div>
      )}

      {dissolvedTeams.length > 0 && <DissolvedTeamNames teams={dissolvedTeams} />}
      <TeamManagementDissolveDialog management={management} />
    </div>
  );
}

function DissolvedTeamNames({ teams: dissolvedTeams }: { teams: TeamManagementInput['teams'] }) {
  return (
    <div className="not-first:mt-7.5">
      <Section
        title="Aufgelöste Teams"
        state={{
          kind: 'ready',
          content: (
            <div className="flex flex-wrap gap-2">
              {dissolvedTeams.map((team) => (
                <Badge
                  key={team.id}
                  variant="muted"
                  className="max-w-full shrink whitespace-normal wrap-anywhere"
                >
                  {team.name}
                </Badge>
              ))}
            </div>
          ),
        }}
      />
    </div>
  );
}
