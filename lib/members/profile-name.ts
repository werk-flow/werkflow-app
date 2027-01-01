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

/** Avatar initials of a name already in one piece: its first and last word. */
export function getNameInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return getInitials(parts[0] ?? null, parts.length > 1 ? (parts.at(-1) ?? null) : null);
}

/** Avatar initials; a missing name part contributes nothing. */
export function getInitials(firstName: string | null, lastName: string | null): string {
  return `${firstName?.charAt(0) ?? ''}${lastName?.charAt(0) ?? ''}`.toUpperCase();
}
