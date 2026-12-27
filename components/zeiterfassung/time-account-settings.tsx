import { Section } from '@/components/shared/section';
import { TimeAccountList } from '@/components/zeiterfassung/time-account-list';
import { MissingTimeAccountsCard } from '@/components/zeiterfassung/time-account-opening-form';
import { PayrollMapping } from '@/components/zeiterfassung/time-account-payroll-mapping';
import { TimePolicySection } from '@/components/zeiterfassung/time-account-policy-card';
import { EmployeeTimePolicyAssignments } from '@/components/zeiterfassung/time-account-settings-sections';
import { PendingTimeAccountAdjustments } from '@/components/zeiterfassung/time-account-pending-adjustments';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

export function TimeAccountSettingsContent({
  settings,
  access,
}: {
  settings: TimeAccountSettingsData;
  access: { isAdmin: boolean; canProposeAdjustments: boolean };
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
        <PendingTimeAccountAdjustments pendingAdjustments={settings.pendingAdjustments} />
      )}
      {access.isAdmin ? (
        <>
          <TimePolicySection policies={settings.policies} suggestedStartDate={settings.suggestedStartDate} />
          <EmployeeTimePolicyAssignments settings={settings} today={today} />
          <MissingTimeAccountsCard settings={settings} today={today} />
          <PayrollMapping settings={settings} />
        </>
      ) : (
        <Section
          density="form"
          title="Zeitkonten"
          state={{
            kind: 'ready',
            content: (
              <TimeAccountList
                accounts={settings.accounts}
                today={today}
                suggestedStartDate={settings.suggestedStartDate}
                isAdmin={false}
              />
            ),
          }}
        />
      )}
    </>
  );
}
