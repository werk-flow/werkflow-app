import type { ActionResult } from '@/lib/action-result';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { logError } from '@/lib/logging';
import { hasOperationalAccess, readEmployeeRecordsWithAccess } from './employee-access';

export type ProfileNameFields = {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
};

/** An organization member as the calendar and time-tracking pages hand their member list to the views. */
export type MemberListEntry = ProfileNameFields & { user_id: string; email: string; role: string };

export function formatProfileName(profile: ProfileNameFields): string {
  return [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.email || 'Unbekannt';
}

export type ManagerAssigneeOption = {
  userId: string;
  name: string;
};

// Admin/Büro members of the organization as selectable responsible persons.
// Requests are an office surface, so employees are deliberately excluded.
//
// Two-step lookup on purpose: organization_members has no direct foreign key
// to profiles (both only reference auth.users), so a PostgREST embed
// `profiles(...)` fails with a missing-relationship error and would silently
// empty this list. A failed read is `load_failed`, never an empty list.
export async function getManagerAssigneeOptions(
  admin: AdminClient,
  orgId: string,
): Promise<ActionResult<{ options: ManagerAssigneeOption[] }, 'load_failed'>> {
  const { data: members, error: membersError } = await readCompleteRows(
    (from, to) =>
      admin
        .from('organization_members')
        .select('user_id')
        .eq('organization_id', orgId)
        .in('role', ['admin', 'buero'])
        .order('user_id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (membersError) {
    logError('Failed to load manager assignee members:', membersError);
    return { success: false, error: 'load_failed' };
  }

  const userIds = members.map((member) => member.user_id);
  if (userIds.length === 0) return { success: true, options: [] };

  const [profiles, employees] = await Promise.all([
    readInBatches(userIds, (batch) =>
      admin
        .from('profiles')
        .select('id, first_name, last_name, email')
        .in('id', [...batch]),
    ),
    readEmployeeRecordsWithAccess(admin, orgId, userIds),
  ]);
  if (profiles.error || employees.error) {
    logError('Failed to load manager assignee details:', profiles.error ?? employees.error);
    return { success: false, error: 'load_failed' };
  }

  // Members without a lifecycle have access, as in p1_24_has_effective_access.
  const now = Date.now();
  const unavailable = new Set(
    employees.data.filter((record) => !hasOperationalAccess(record, now)).map((record) => record.user_id),
  );
  const profileById = new Map(profiles.data.map((profile) => [profile.id, profile]));
  const options = members
    .filter((member) => !unavailable.has(member.user_id))
    .map((member) => {
      const profile = profileById.get(member.user_id) ?? null;
      return {
        userId: member.user_id,
        name: profile ? formatProfileName(profile) : 'Unbekannt',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { success: true, options };
}

/** Avatar initials of a name already in one piece: its first and last word. */
export function getNameInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return getInitials(parts[0] ?? null, parts.length > 1 ? (parts.at(-1) ?? null) : null);
}

/** Avatar initials; a missing name part contributes nothing. */
export function getInitials(firstName: string | null, lastName: string | null): string {
  return `${firstName?.charAt(0) ?? ''}${lastName?.charAt(0) ?? ''}`.toUpperCase();
}
