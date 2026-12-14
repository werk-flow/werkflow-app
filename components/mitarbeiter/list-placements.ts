import type { InsertPlacement } from '@/hooks/use-optimistic-list';
import { compareByName } from '@/lib/format/name-order';
import type { EmployeeCapabilityRecord, Team } from '@/lib/qualifications/types';
import type { Invite } from './invitations-table';
import type { TeamMembership } from './use-team-management-memberships';

// Where a new row of the Mitarbeiter lists lands (realtime-and-caching.md, "A create lands in place").

/** Active teams by the name the form carries, dissolved ones after them. */
export const TEAM_PLACEMENT: InsertPlacement<Team> = {
  strategy: 'client-key',
  compare: (left, right) =>
    Number(left.dissolvedAt !== null) - Number(right.dissolvedAt !== null) || compareByName(left, right),
};

/**
 * Members newest first by the start date the form carries. The reader breaks
 * ties by the row id, which the server makes; the employee breaks them here,
 * so a new member among others of the same day keeps its place on confirm.
 */
export const MEMBERSHIP_PLACEMENT: InsertPlacement<TeamMembership> = {
  strategy: 'client-key',
  compare: (left, right) =>
    right.validFrom.localeCompare(left.validFrom) ||
    left.employeeRecordId.localeCompare(right.employeeRecordId),
};

/** Qualification entries newest first by their start date, then by employee and qualification, as for members. */
export const QUALIFICATION_RECORD_PLACEMENT: InsertPlacement<EmployeeCapabilityRecord> = {
  strategy: 'client-key',
  compare: (left, right) =>
    right.validFrom.localeCompare(left.validFrom) ||
    left.employeeRecordId.localeCompare(right.employeeRecordId) ||
    left.capabilityId.localeCompare(right.capabilityId),
};

/** Invitations newest first: the pending one carries the client's clock and leads, as the confirmed one will. */
export const INVITE_PLACEMENT: InsertPlacement<Invite> = {
  strategy: 'server-time',
  compare: (left, right) => right.created_at.localeCompare(left.created_at),
};
