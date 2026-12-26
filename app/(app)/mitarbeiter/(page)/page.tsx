import { ListPage } from '@/components/shared/list-page';
import { CachedReadError } from '@/lib/data/cached-read-failure';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { resolvePageMembership } from '@/lib/org/page-context';
import { getCachedOrganizationSettings } from '@/lib/data/cached';
import { breakPolicyOf } from '@/lib/time-tracking/settings';
import { MitarbeiterTabs } from '@/components/mitarbeiter/mitarbeiter-tabs';
import { MitarbeiterPageSkeleton } from '@/components/loading-states/mitarbeiter-page-skeleton';
import { getProfilesByIds } from '@/lib/members/actions';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import { getOrgMembersForUser, type ProfileNamesRead } from '@/lib/members/queries';
import { logError } from '@/lib/logging';
import { readPendingJoinRequests } from '@/lib/org/join-requests';
import { getPersonnelRecords, type PersonnelListEntry } from '@/lib/personnel/record-read-actions';
import { getTodayTargetsForMembers } from '@/lib/personnel/target-actions';
import { getQualificationWorkspace } from '@/lib/qualifications/workspace-actions';
import { getResponsibilitySettingsData } from '@/lib/responsibilities/server';
import { getResponsibilitiesStrandedByEmployeeRemoval } from '@/lib/responsibilities/resolution';
import { getResponsibilityRemovalBlockMessage } from '@/lib/members/errors';

// Complete on purpose: a plain select stops at the response cap without
// an error and would hide older invitations.
function readOrganizationInviteRows(activeOrgId: string) {
  return readCompleteRows(
    (from, to) =>
      createSupabaseAdminClient()
        .from('organization_invites')
        .select('id, email, status, created_at, expires_at, accepted_at, invited_role')
        .eq('organization_id', activeOrgId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/** Why each linked member cannot be removed yet: the responsibilities only they hold. */
function removalBlockMessagesByUserId(
  personnelEntries: PersonnelListEntry[],
  effective: Parameters<typeof getResponsibilitiesStrandedByEmployeeRemoval>[0],
): Record<string, string> {
  const removalBlockedByUserId: Record<string, string> = {};
  for (const entry of personnelEntries) {
    if (!entry.record.userId) continue;
    const message = getResponsibilityRemovalBlockMessage(
      getResponsibilitiesStrandedByEmployeeRemoval(effective, entry.record.id),
    );
    if (message) removalBlockedByUserId[entry.record.userId] = message;
  }
  return removalBlockedByUserId;
}

/** The profile name of each linked personnel record, keyed by record id. */
function personnelProfileNamesByRecordId(
  personnelEntries: PersonnelListEntry[],
  profileNamesByUserId: Extract<ProfileNamesRead, { success: true }>['profiles'],
): Record<string, string> {
  const personnelProfileNames: Record<string, string> = {};
  for (const entry of personnelEntries) {
    if (!entry.record.userId) continue;
    const profile = profileNamesByUserId[entry.record.userId];
    if (!profile) continue;
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
    if (name) personnelProfileNames[entry.record.id] = name;
  }
  return personnelProfileNames;
}

type MitarbeiterDataProps = {
  activeOrgId: string;
  userId: string;
  currentUserRole: OrgRole;
};

async function MitarbeiterData({ activeOrgId, userId, currentUserRole }: MitarbeiterDataProps) {
  const [
    membersResult,
    invitesResult,
    personnelResult,
    targetsResult,
    responsibilitySettingsResult,
    qualificationWorkspaceResult,
    organizationSettings,
    joinRequestsResult,
  ] = await Promise.all([
    getOrgMembersForUser(activeOrgId, userId),
    readOrganizationInviteRows(activeOrgId),
    getPersonnelRecords(),
    getTodayTargetsForMembers(),
    getResponsibilitySettingsData(),
    getQualificationWorkspace(),
    getCachedOrganizationSettings(activeOrgId).catch((error: unknown) => {
      if (!(error instanceof CachedReadError)) throw error;
      return null;
    }),
    readPendingJoinRequests(activeOrgId),
  ]);

  if (!qualificationWorkspaceResult.success) {
    logError('Mitarbeiter: qualification workspace read failed', qualificationWorkspaceResult.error);
  }

  const memberList = membersResult.success ? membersResult.members : [];
  const inviteList = invitesResult.data;

  if (invitesResult.error) {
    logError('Mitarbeiter: invite read failed', invitesResult.error);
  }

  if (!personnelResult.success) {
    logError('Mitarbeiter: personnel record read failed', personnelResult.error);
  }
  const personnelEntries = personnelResult.success ? personnelResult.entries : [];
  const removalBlockedByUserId = responsibilitySettingsResult.success
    ? removalBlockMessagesByUserId(personnelEntries, responsibilitySettingsResult.data.effective)
    : {};

  // Exited people keep their linked login; resolve those names from profiles.
  const linkedUserIds = personnelEntries
    .map((entry) => entry.record.userId)
    .filter((id): id is string => Boolean(id));
  const profileNamesResult = await getProfilesByIds(linkedUserIds);
  const profileNamesByUserId = profileNamesResult.success ? profileNamesResult.profiles : {};
  const personnelProfileNames = personnelProfileNamesByRecordId(personnelEntries, profileNamesByUserId);

  return (
    <MitarbeiterTabs
      membersFailed={!membersResult.success}
      invitesFailed={Boolean(invitesResult.error)}
      failedRegions={[
        joinRequestsResult.success ? null : 'Beitrittsanfragen',
        personnelResult.success ? null : 'Personalakten',
        targetsResult.success ? null : 'Tagesziele',
        responsibilitySettingsResult.success ? null : 'Verantwortlichkeiten',
        profileNamesResult.success ? null : 'Namen ausgeschiedener Mitarbeiter',
        organizationSettings ? null : 'Arbeitszeiteinstellungen',
      ].filter((region): region is string => region !== null)}
      members={memberList}
      invites={inviteList}
      joinRequests={joinRequestsResult.success ? joinRequestsResult.requests : []}
      personnelEntries={personnelEntries}
      personnelProfileNames={personnelProfileNames}
      targetsByUserId={targetsResult.success ? targetsResult.targetsByUserId : undefined}
      removalBlockedByUserId={removalBlockedByUserId}
      nextHolderAccessChangeAt={
        responsibilitySettingsResult.success
          ? responsibilitySettingsResult.data.nextHolderAccessChangeAt
          : null
      }
      currentUserId={userId}
      currentUserRole={currentUserRole}
      organizationId={activeOrgId}
      breakPolicy={organizationSettings && breakPolicyOf(organizationSettings)}
      qualificationWorkspace={qualificationWorkspaceResult.success ? qualificationWorkspaceResult.data : null}
    />
  );
}

export default async function MitarbeiterPage() {
  const { user, membership } = await resolvePageMembership();

  if (!membership) {
    return <ListPage title="Mitarbeiter">Bitte wähle zuerst eine Organisation aus.</ListPage>;
  }

  const activeOrgId = membership.orgId;
  const currentUserRole = membership.role;
  if (!canDoOfficeWork(currentUserRole)) {
    redirect('/dashboard');
  }

  return (
    <Suspense fallback={<MitarbeiterPageSkeleton />}>
      <MitarbeiterData activeOrgId={activeOrgId} userId={user.id} currentUserRole={currentUserRole} />
    </Suspense>
  );
}
