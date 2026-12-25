'use client';

import { Section } from '@/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { ManagementFormColumn } from './management-row';
import { TeamManagementCreateForm } from './team-management-create-form';
import { TeamManagementDissolveDialog } from './team-management-dissolve-dialog';
import { TeamManagementPendingRow, TeamManagementTeamRow } from './team-management-team-card';
import { useTeamManagement, type TeamManagementInput } from './use-team-management';

export function TeamManagementSection({ teams, teamMemberships, employees }: TeamManagementInput) {
  const management = useTeamManagement({ teams, teamMemberships, employees });
  const { activeTeams, dissolvedTeams } = management;

  return (
    <div>
      <ManagementFormColumn>
        <TeamManagementCreateForm management={management} />
      </ManagementFormColumn>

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

      {/* Hidden while empty: most companies never dissolved a team. */}
      {dissolvedTeams.length > 0 && (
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
      )}

      <TeamManagementDissolveDialog management={management} />
    </div>
  );
}
