import Link from 'next/link';

import { TimeTrackingSettingsForm } from '@/components/settings/time-tracking-settings-form';
import { HolidayCalendarSettings } from '@/components/settings/holiday-calendar-settings';
import { StandbyAllowanceCard } from '@/components/settings/standby-allowance-card';
import { StandbyRuleCard } from '@/components/settings/standby-rule-card';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCachedOrganizationBreakRule, getCachedOrganizationCalendar } from '@/lib/data/cached';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { readStandbyAllowanceSettings } from '@/lib/time-accounts/standby-allowance-read';
import { breakPolicyFormValues } from '@/lib/time-tracking/break-rule-form';
import { readStandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';
import { canAdminister } from '@/lib/org/can-administer';

export default async function TimeTrackingSettingsPage() {
  const { membership: activeMembership } = await readSettingsSectionMembership('zeiterfassung');

  // The break rule alone: a failed standby-rule read fails only its card, never the break and holiday sections.
  const [breakRule, calendar, standbyRule, standbyAllowance] = await Promise.all([
    getCachedOrganizationBreakRule(activeMembership.orgId),
    getCachedOrganizationCalendar(activeMembership.orgId),
    readStandbyRuleSettings(activeMembership.orgId),
    readStandbyAllowanceSettings(activeMembership.orgId),
  ]);

  return (
    <div className="space-y-6">
      <LiveRouteRefresh tables={['organization_settings', 'organization_closure_days']} />
      <TimeTrackingSettingsForm
        initialSettings={breakPolicyFormValues(breakRule)}
        role={activeMembership.role}
      />
      {standbyRule.success ? (
        <StandbyRuleCard
          settings={standbyRule.settings}
          organizationId={activeMembership.orgId}
          canEdit={canAdminister(activeMembership.role)}
        />
      ) : (
        <RegionLoadError title="Die Bereitschaftsregel konnte nicht geladen werden">
          Die Regel ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      )}
      {standbyAllowance.success ? (
        <StandbyAllowanceCard
          settings={standbyAllowance.settings}
          organizationId={activeMembership.orgId}
          canEdit={canAdminister(activeMembership.role)}
        />
      ) : (
        <RegionLoadError title="Die Bereitschaftspauschale konnte nicht geladen werden">
          Die Pauschale ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      )}
      <HolidayCalendarSettings
        holidayRegion={calendar.holidayRegion}
        closureDays={calendar.closureDays}
        role={activeMembership.role}
      />
      {/* Time rules live in the Zeiterfassung area (owner ruling 2, 2026-09-03); settings only links there. */}
      <Card>
        <CardHeader>
          <CardTitle>Zeitkonten, Regeln & Lohnexport</CardTitle>
          <CardDescription>
            Arbeitszeitregeln, Zeitkonten und die Lohnarten-Zuordnung werden im Bereich Zeiterfassung
            gepflegt.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/zeiterfassung/einstellungen">Zu den Zeitkonto-Regeln</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
