import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TimeAccountList } from '@/components/zeiterfassung/time-account-list';
import { MissingTimeAccountsCard } from '@/components/zeiterfassung/time-account-opening-form';
import { PayrollMappingCard } from '@/components/zeiterfassung/time-account-payroll-mapping';
import { TimePolicyCard } from '@/components/zeiterfassung/time-account-policy-card';
import {
  EmployeeTimePolicyAssignmentCard,
  PendingTimeAccountAdjustments,
} from '@/components/zeiterfassung/time-account-settings-sections';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { getTimeAccountAccess } from '@/lib/time-accounts/actions';
import { TIME_ACCOUNT_SETTINGS_LIVE_TABLES } from '@/lib/time-accounts/live-tables';
import { getTimeAccountSettings, type TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

function TimeAccountSettingsContent({
  settings,
  access,
}: {
  settings: TimeAccountSettingsData;
  access: Awaited<ReturnType<typeof getTimeAccountAccess>>;
}) {
  const today = getBusinessTodayIso();
  if (!access.isAdmin && !access.canProposeAdjustments)
    return (
      <p className="text-sm text-muted-foreground">Nur Administratoren können diese Einstellungen ändern.</p>
    );
  return (
    <>
      {/* Hidden while empty: no adjustment waits for a release. */}
      {settings.pendingAdjustments.length > 0 && (
        <Card>
          <CardContent>
            <PendingTimeAccountAdjustments pendingAdjustments={settings.pendingAdjustments} />
          </CardContent>
        </Card>
      )}
      {access.isAdmin ? (
        <>
          <TimePolicyCard policies={settings.policies} suggestedStartDate={settings.suggestedStartDate} />
          <EmployeeTimePolicyAssignmentCard settings={settings} today={today} />
          <MissingTimeAccountsCard settings={settings} today={today} />
          <PayrollMappingCard settings={settings} />
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Zeitkonten</CardTitle>
          </CardHeader>
          <CardContent>
            <TimeAccountList
              accounts={settings.accounts}
              today={today}
              suggestedStartDate={settings.suggestedStartDate}
              isAdmin={false}
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}

export default async function TimeAccountSettingsPage() {
  const [settings, access] = await Promise.all([getTimeAccountSettings(), getTimeAccountAccess()]);
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <LiveRouteRefresh tables={TIME_ACCOUNT_SETTINGS_LIVE_TABLES} />
      <SubpageHeader
        title="Zeitregeln & Lohnexport"
        description="Jede Änderung gilt ab einem Datum. Frühere Versionen bleiben nachvollziehbar."
      />
      {settings.success ? (
        <TimeAccountSettingsContent settings={settings.data} access={access} />
      ) : (
        <RegionLoadError title="Die Zeitregeln konnten nicht geladen werden" />
      )}
    </div>
  );
}
