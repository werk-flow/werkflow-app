import { TimeSettings } from '@/components/settings/time-settings';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { getCachedOrganizationBreakRule, getCachedOrganizationCalendar } from '@/lib/data/cached';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { readStandbyAllowanceSettings } from '@/lib/time-accounts/standby-allowance-read';
import { breakPolicyFormValues } from '@/lib/time-tracking/break-rule-form';
import { readStandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';

export default async function TimeTrackingSettingsPage() {
  const { membership: activeMembership } = await readSettingsSectionMembership('zeiterfassung');

  // The break rule alone: a failed standby read fails only its group, never the break and holiday sections.
  const [breakRule, calendar, standbyRule, standbyAllowance] = await Promise.all([
    getCachedOrganizationBreakRule(activeMembership.orgId),
    getCachedOrganizationCalendar(activeMembership.orgId),
    readStandbyRuleSettings(activeMembership.orgId),
    readStandbyAllowanceSettings(activeMembership.orgId),
  ]);

  return (
    <>
      <LiveRouteRefresh tables={['organization_settings', 'organization_closure_days']} />
      <TimeSettings
        organizationId={activeMembership.orgId}
        role={activeMembership.role}
        breakRule={breakPolicyFormValues(breakRule)}
        standbyRule={standbyRule.success ? standbyRule.settings : null}
        standbyAllowance={standbyAllowance.success ? standbyAllowance.settings : null}
        holidayRegion={calendar.holidayRegion}
        closureDays={calendar.closureDays}
      />
    </>
  );
}
