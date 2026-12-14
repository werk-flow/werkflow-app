import { MaintenanceLookaheadCard } from '@/components/settings/maintenance-lookahead-card';
import { readMaintenanceLookahead } from '@/lib/maintenance/settings-read';
import { AuftraegeColumnSettingsForm } from '@/components/settings/auftraege-column-settings-form';
import { getCachedOrganizationUserPreferences } from '@/lib/data/cached';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { canAdminister } from '@/lib/org/can-administer';

export default async function JobsProjectsSettingsPage() {
  const { userId, membership } = await readSettingsSectionMembership('auftraege-projekte');

  // The reader logged the failure. The form is withheld: offering the defaults
  // as the saved choice would overwrite the real one on the next save.
  const preferences = await getCachedOrganizationUserPreferences(membership.orgId, userId).catch(() => null);
  if (!preferences) {
    return (
      <RegionLoadError title="Spalten konnten nicht geladen werden">
        Deine gespeicherte Spaltenauswahl ist gerade nicht erreichbar. Versuche es erneut.
      </RegionLoadError>
    );
  }

  return (
    <div className="space-y-6">
      <AuftraegeColumnSettingsForm
        initialVisibleColumns={preferences.visibleColumns}
        organizationName={membership.name}
      />
      {canAdminister(membership.role) && (
        <MaintenanceSettings organizationId={membership.orgId} userId={userId} />
      )}
    </div>
  );
}

async function MaintenanceSettings({ organizationId, userId }: { organizationId: string; userId: string }) {
  const days = await readMaintenanceLookahead({
    orgId: organizationId,
    userId,
    role: 'admin',
    isManagerOrAbove: true,
  }).catch(() => null);
  if (days === null)
    return (
      <RegionLoadError title="Wartungsvorlauf konnte nicht geladen werden">
        Deine Organisationseinstellungen sind gerade nicht erreichbar. Versuche es erneut.
      </RegionLoadError>
    );
  return <MaintenanceLookaheadCard key={organizationId} organizationId={organizationId} days={days} />;
}
