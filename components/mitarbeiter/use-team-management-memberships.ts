'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import type { useBusyIds } from '@/hooks/use-busy-id';
import { useBanner } from '@/components/ui/banner';
import { addTeamMembership, endTeamMembership } from '@/lib/qualifications/actions';
import type { QualificationWorkspace, Team } from '@/lib/qualifications/types';
import type { useOptimisticList } from '@/hooks/use-optimistic-list';
import { describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type TeamMembership = QualificationWorkspace['teamMemberships'][number];

type TeamMembershipOptimisticList = Pick<
  ReturnType<typeof useOptimisticList<TeamMembership>>,
  'insert' | 'rollback' | 'settle'
>;

type TeamManagementMembershipsInput = {
  membershipList: TeamMembershipOptimisticList;
  today: string;
  runAction: ReturnType<typeof useBusyIds>['run'];
  refresh: () => void;
  settle: (list: { settle: (id: string) => void }, id: string) => void;
};

type MembershipEnd = Pick<TeamManagementMembershipsInput, 'today' | 'runAction' | 'refresh'> & {
  membership: TeamMembership;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

/** Ends a membership at the end of today. */
async function endMembership({ membership, today, runAction, refresh, showBanner }: MembershipEnd) {
  await runAction(`end:${membership.id}`, async () => {
    try {
      const result = await endTeamMembership({
        membershipId: membership.id,
        validUntil: today,
      });
      if (!result.success) {
        showBanner({
          variant: 'error',
          message: 'Die Teamzugehörigkeit konnte nicht beendet werden.',
        });
        return;
      }
      showBanner({
        variant: 'success',
        message: 'Die Teamzugehörigkeit wurde zum Tagesende beendet.',
      });
      refresh();
    } catch {
      showBanner({
        variant: 'error',
        message: 'Die Teamzugehörigkeit konnte nicht beendet werden.',
      });
    }
  });
}

type MembershipWindow = { validFrom: string; validUntil: string };

type MembershipAddition = Pick<
  TeamManagementMembershipsInput,
  'today' | 'membershipList' | 'runAction' | 'settle'
> & {
  team: Team;
  employeeRecordId: string;
  validFrom: string;
  validUntil: string | null;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  setAddError: (message: string | null) => void;
  setSelectedEmployeeByTeam: Dispatch<SetStateAction<Record<string, string>>>;
  setMembershipWindowByTeam: Dispatch<SetStateAction<Record<string, MembershipWindow>>>;
};

/** Adds the validated member, echoed in the team until the server answers, and resets the team's form. */
async function addMembership({
  team,
  employeeRecordId,
  validFrom,
  validUntil,
  today,
  membershipList,
  runAction,
  settle,
  showBanner,
  setAddError,
  setSelectedEmployeeByTeam,
  setMembershipWindowByTeam,
}: MembershipAddition) {
  await runAction(`add:${team.id}`, async () => {
    const draftId = crypto.randomUUID();
    membershipList.insert(draftId, {
      id: draftId,
      organizationId: team.organizationId,
      teamId: team.id,
      employeeRecordId,
      validFrom,
      validUntil,
      createdAt: '',
      updatedAt: '',
    });
    try {
      const result = await addTeamMembership({
        teamId: team.id,
        employeeRecordId,
        validFrom,
        validUntil,
      });
      if (!result.success) {
        membershipList.rollback(draftId);
        setAddError(
          describeFailure(
            result.error,
            { overlap: 'Diese Teamzugehörigkeit besteht bereits.' },
            'Das Teammitglied konnte nicht hinzugefügt werden.',
          ),
        );
        return;
      }
      setSelectedEmployeeByTeam((current) => ({
        ...current,
        [team.id]: '',
      }));
      setMembershipWindowByTeam((current) => ({
        ...current,
        [team.id]: { validFrom: today, validUntil: '' },
      }));
      showBanner({
        variant: 'success',
        message: 'Das Teammitglied wurde hinzugefügt.',
      });
      settle(membershipList, draftId);
    } catch {
      membershipList.rollback(draftId);
      setAddError('Das Teammitglied konnte nicht hinzugefügt werden.');
    }
  });
}

/** Add a member to a team and end a membership; the add form state is per team. */
export function useTeamManagementMemberships({
  membershipList,
  today,
  runAction,
  refresh,
  settle,
}: TeamManagementMembershipsInput) {
  const { showBanner } = useBanner();
  const [addErrorByTeam, setAddErrorByTeam] = useState<Record<string, string>>({});
  const [addFieldErrorsByTeam, setAddFieldErrorsByTeam] = useState<
    Record<string, { member?: string | undefined; validUntil?: string | undefined }>
  >({});
  const [selectedEmployeeByTeam, setSelectedEmployeeByTeam] = useState<Record<string, string>>({});
  const [membershipWindowByTeam, setMembershipWindowByTeam] = useState<Record<string, MembershipWindow>>({});

  const handleEndMembership = async (membership: TeamMembership) => {
    await endMembership({ membership, today, runAction, refresh, showBanner });
  };

  const handleAddMembership = async (team: Team) => {
    const employeeRecordId = selectedEmployeeByTeam[team.id];
    const membershipWindow = membershipWindowByTeam[team.id];
    const validFrom = membershipWindow?.validFrom ?? today;
    const validUntil = membershipWindow?.validUntil || null;
    const setAddError = (message: string | null) =>
      setAddErrorByTeam((current) => {
        const next = { ...current };
        if (message) next[team.id] = message;
        else delete next[team.id];
        return next;
      });
    setAddError(null);
    const fieldErrors = {
      member: employeeRecordId ? undefined : 'Bitte wähle einen Mitarbeiter aus.',
      validUntil:
        validUntil && validUntil < validFrom ? '„Gültig bis“ darf nicht vor „Gültig ab“ liegen.' : undefined,
    };
    setAddFieldErrorsByTeam((current) => ({
      ...current,
      [team.id]: fieldErrors,
    }));
    const invalid = focusFirstInvalidField({
      [`team-${team.id}-member`]: fieldErrors.member,
      [`team-${team.id}-valid-until`]: fieldErrors.validUntil,
    });
    if (invalid || !employeeRecordId) return;
    await addMembership({
      team,
      employeeRecordId,
      validFrom,
      validUntil,
      today,
      membershipList,
      runAction,
      settle,
      showBanner,
      setAddError,
      setSelectedEmployeeByTeam,
      setMembershipWindowByTeam,
    });
  };

  return {
    handleEndMembership,
    selectedEmployeeByTeam,
    setSelectedEmployeeByTeam,
    membershipWindowByTeam,
    setMembershipWindowByTeam,
    addFieldErrorsByTeam,
    addErrorByTeam,
    handleAddMembership,
  };
}
