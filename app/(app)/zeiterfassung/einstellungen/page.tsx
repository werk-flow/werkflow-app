import { AreaForm } from '@/components/shared/area-form';
import { TimeAccountSettingsContent } from '@/components/zeiterfassung/time-account-settings';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { getTimeAccountAccess } from '@/lib/time-accounts/actions';
import { TIME_ACCOUNT_SETTINGS_LIVE_TABLES } from '@/lib/time-accounts/live-tables';
import { getTimeAccountSettings } from '@/lib/time-accounts/queries';
export default async function TimeAccountSettingsPage() {
  const [settings, access] = await Promise.all([getTimeAccountSettings(), getTimeAccountAccess()]);
  return (
    <AreaForm description="Jede Änderung gilt ab einem Datum. Frühere Versionen bleiben nachvollziehbar.">
      <LiveRouteRefresh tables={TIME_ACCOUNT_SETTINGS_LIVE_TABLES} />
      {settings.success ? (
        <TimeAccountSettingsContent settings={settings.data} access={access} />
      ) : (
        <RegionLoadError title="Die Zeitregeln konnten nicht geladen werden" />
      )}
    </AreaForm>
  );
}
