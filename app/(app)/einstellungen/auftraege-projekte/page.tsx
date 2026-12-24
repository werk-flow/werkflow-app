import { JobPreferences } from '@/components/settings/job-preferences';
import { getCachedOrganizationUserPreferences } from '@/lib/data/cached';
import { readMaintenanceLookahead } from '@/lib/maintenance/settings-read';
import { canAdminister } from '@/lib/org/can-administer';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

export default async function JobsProjectsSettingsPage() {
  const { userId, membership } = await readSettingsSectionMembership('auftraege-projekte');
  const { orgId, name, role } = membership;

  // The readers logged a failure. Its form is withheld: offering the defaults
  // as the saved choice would overwrite the real one on the next save.
  const [columns, lookahead] = await Promise.all([
    getCachedOrganizationUserPreferences(orgId, userId).then(
      ({ visibleColumns }) => visibleColumns,
      () => null,
    ),
    canAdminister(role)
      ? readMaintenanceLookahead({ orgId, userId, role: 'admin', isManagerOrAbove: true }).then(
          (days) => ({ days }),
          () => ({ days: null }),
        )
      : null,
  ]);

  return (
    <JobPreferences
      key={orgId}
      organizationId={orgId}
      organizationName={name}
      columns={columns}
      lookahead={lookahead}
    />
  );
}
