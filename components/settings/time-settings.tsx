'use client';

import { AreaPicker } from '@/components/settings/area-picker';
import { useClosureDaysGroup } from '@/components/settings/closure-days-card';
import { useHolidayRegionGroup } from '@/components/settings/holiday-region-card';
import { standbyAllowanceGroup } from '@/components/settings/standby-allowance-card';
import { standbyRuleGroup } from '@/components/settings/standby-rule-card';
import {
  ALLOWANCE_GROUP,
  ALLOWANCE_READ_GROUP,
  BREAK_GROUP,
  standbyRuleHeading,
  TIME_RULES_GROUP,
  TimeRulesLink,
} from '@/components/settings/time-settings-parts';
import { useBreakRuleGroup } from '@/components/settings/time-tracking-settings-form';
import { useGroupRead } from '@/components/settings/use-group-read';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { ClosureDay } from '@/lib/personnel/targets';
import type { OrgRole } from '@/lib/roles';
import type { StandbyAllowanceSettings } from '@/lib/time-accounts/standby-allowance-read';
import type { TimeTrackingSettingsValues } from '@/lib/time-tracking/break-rule-form';
import type { StandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';

type TimeSettingsProps = {
  organizationId: string;
  role: OrgRole;
  breakRule: TimeTrackingSettingsValues;
  /** Null when its read failed; the other groups stay usable. */
  standbyRule: StandbyRuleSettings | null;
  /** Null when its read failed. */
  standbyAllowance: StandbyAllowanceSettings | null;
  holidayRegion: string | null;
  closureDays: ClosureDay[];
};

/**
 * Einstellungen → Zeiterfassung: Admin edits every group, Büro reads them and enters closure days. Another
 * organization starts the page anew.
 */
export function TimeSettings({
  organizationId,
  role,
  breakRule,
  standbyRule,
  standbyAllowance,
  holidayRegion,
  closureDays,
}: TimeSettingsProps) {
  return (
    <OrganizationTimeSettings
      key={organizationId}
      organizationId={organizationId}
      role={role}
      breakRule={breakRule}
      standbyRule={standbyRule}
      standbyAllowance={standbyAllowance}
      holidayRegion={holidayRegion}
      closureDays={closureDays}
    />
  );
}

function OrganizationTimeSettings({
  organizationId,
  role,
  breakRule,
  standbyRule,
  standbyAllowance,
  holidayRegion,
  closureDays,
}: TimeSettingsProps) {
  const header = useSettingsHeader('zeiterfassung', AreaPicker);
  const canEdit = canAdminister(role);
  const rule = useGroupRead(standbyRule);
  const allowance = useGroupRead(standbyAllowance);
  const breaks = useBreakRuleGroup({ settings: breakRule, canEdit });
  const region = useHolidayRegionGroup({ holidayRegion, canEdit });
  const closures = useClosureDaysGroup({ closureDays, canEdit: canDoOfficeWork(role) });
  return (
    <FormGroupsLayout
      header={header}
      primary={BREAK_GROUP.id}
      groups={[
        breaks,
        rule.shown
          ? { ...standbyRuleGroup({ settings: rule.shown, organizationId, canEdit }), stale: rule.stale }
          : {
              ...standbyRuleHeading({ zeitkonto: false, canEdit }),
              state: { kind: 'failed', message: 'Die Bereitschaftsregel konnte nicht geladen werden' },
            },
        allowance.shown
          ? {
              ...standbyAllowanceGroup({ settings: allowance.shown, organizationId, canEdit }),
              stale: allowance.stale,
            }
          : {
              ...(canEdit ? ALLOWANCE_GROUP : ALLOWANCE_READ_GROUP),
              state: { kind: 'failed', message: 'Die Bereitschaftspauschale konnte nicht geladen werden' },
            },
        region,
        closures,
        {
          ...TIME_RULES_GROUP,
          state: { kind: 'read', content: <TimeRulesLink /> },
        },
      ]}
    />
  );
}
