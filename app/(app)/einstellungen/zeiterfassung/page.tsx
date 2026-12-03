import Link from 'next/link';

import { TimeTrackingSettingsForm } from '@/components/settings/time-tracking-settings-form';
import { HolidayCalendarSettings } from '@/components/settings/holiday-calendar-settings';
import { StandbyRuleCard } from '@/components/settings/standby-rule-card';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCachedOrganizationCalendar, getCachedOrganizationSettings } from '@/lib/data/cached';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { breakPolicyFormValues } from '@/lib/time-tracking/break-rule-form';
import { readStandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';

export default async function TimeTrackingSettingsPage() {
  const { membership: activeMembership } = await readSettingsSectionMembership('zeiterfassung');

  const [settings, calendar, standbyRule] = await Promise.all([
    getCachedOrganizationSettings(activeMembership.orgId),
    getCachedOrganizationCalendar(activeMembership.orgId),
    readStandbyRuleSettings(activeMembership.orgId),
  ]);

  return (
    <div className="space-y-6">
      <LiveRouteRefresh tables={['organization_settings', 'organization_closure_days']} />
      <TimeTrackingSettingsForm
        initialSettings={breakPolicyFormValues(settings)}
        role={activeMembership.role}
      />
      {standbyRule.success ? (
        <StandbyRuleCard
          settings={standbyRule.settings}
          organizationId={activeMembership.orgId}
          canEdit={activeMembership.role === 'admin'}
        />
      ) : (
        <RegionLoadError title="Die Bereitschaftsregel konnte nicht geladen werden">
          Die Regel ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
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
