'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { SETTINGS_CHECKBOX_PLACEHOLDER } from '@/components/settings/settings-checkbox-row';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import {
  ALLOWANCE_FIELDS,
  ALLOWANCE_OFF,
  ALLOWANCE_START,
  ALLOWANCE_GROUP,
  ALLOWANCE_NOTE,
  ALLOWANCE_READ_GROUP,
  ALLOWANCE_SUBMIT,
  AllowanceFields,
  BREAK_GROUP,
  BREAK_READ_GROUP,
  BREAK_SUBMIT,
  BreakModePlaceholder,
  BreakRuleFrame,
  CLOSURE_FIELDS,
  CLOSURE_GROUP,
  CLOSURE_SUBMIT,
  ClosureDaysFrame,
  DatedChangeFields,
  DatedHistory,
  HOLIDAY_FIELD,
  HOLIDAY_GROUP,
  HOLIDAY_READ_GROUP,
  HOLIDAY_SUBMIT,
  HolidayRegionFrame,
  LoadingWords,
  NO_CLOSURE_DAYS,
  RULE_LABELS,
  STANDBY_START,
  STANDBY_RULE_FIELDS,
  STANDBY_RULE_NOTE,
  STANDBY_RULE_SUBMIT,
  standbyRuleHeading,
  TIME_RULES_GROUP,
  TimeRulesLink,
} from '@/components/settings/time-settings-parts';
import { SettingsNote } from '@/components/settings/settings-note';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { canAdminister } from '@/lib/org/can-administer';
import { BREAK_MODE_OPTIONS } from '@/lib/time-tracking/break-rule-form';

const BREAK_MODE = <BreakModePlaceholder help={BREAK_MODE_OPTIONS[0]?.description ?? ''} />;
/** As long as the words of a company without closure days, which most are. */
const CLOSURE_DAYS = (
  <SettingsNote
    loading
    text={`${NO_CLOSURE_DAYS.title} ${NO_CLOSURE_DAYS.reason} ${NO_CLOSURE_DAYS.nextStep}`}
  />
);

function StandbyRulePlaceholder({ canEdit }: { canEdit: boolean }) {
  return (
    <>
      <DatedHistory
        loading
        today={<LoadingWords words={RULE_LABELS.doesNotCount} />}
        label="Verlauf"
        start={STANDBY_START}
      />
      {canEdit && (
        <DatedChangeFields note={STANDBY_RULE_NOTE}>
          <FormPair>
            <SettingsFieldPlaceholder text={STANDBY_RULE_FIELDS.choice} />
            <SettingsFieldPlaceholder text={STANDBY_RULE_FIELDS.date} />
          </FormPair>
        </DatedChangeFields>
      )}
    </>
  );
}

function AllowancePlaceholder({ canEdit }: { canEdit: boolean }) {
  return (
    <>
      <DatedHistory
        loading
        today={<LoadingWords words={ALLOWANCE_OFF} />}
        label="Verlauf"
        start={ALLOWANCE_START}
      />
      {canEdit && (
        <DatedChangeFields note={ALLOWANCE_NOTE}>
          <AllowanceFields
            unit={<SettingsFieldPlaceholder text={ALLOWANCE_FIELDS.unit} />}
            amount={<SettingsFieldPlaceholder text={ALLOWANCE_FIELDS.amount} />}
            date={<SettingsFieldPlaceholder text={ALLOWANCE_FIELDS.date} />}
          />
        </DatedChangeFields>
      )}
    </>
  );
}

/**
 * Einstellungen → Zeiterfassung while it loads; Büro's has the button for closure days alone.
 */
export function TimeSettingsSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  const header = useSettingsHeader('zeiterfassung');
  const canEdit = activeOrg !== null && canAdminister(activeOrg.role);
  const loading = (fields: ReactElement, submit?: { label: string }) =>
    ({ kind: 'loading', sections: [{ fields }], ...(canEdit && submit && { submit }) }) as const;
  return (
    <FormGroupsLayout
      header={header}
      primary={BREAK_GROUP.id}
      groups={[
        {
          ...(canEdit ? BREAK_GROUP : BREAK_READ_GROUP),
          state: loading(
            <BreakRuleFrame
              canEdit={canEdit}
              mode={BREAK_MODE}
              secondStep={SETTINGS_CHECKBOX_PLACEHOLDER}
              startsWithSave
              loading
              minutes={(_, text) => <SettingsFieldPlaceholder text={text} />}
            />,
            BREAK_SUBMIT,
          ),
        },
        {
          ...standbyRuleHeading({ zeitkonto: true, canEdit }),
          state: loading(<StandbyRulePlaceholder canEdit={canEdit} />, STANDBY_RULE_SUBMIT),
        },
        {
          ...(canEdit ? ALLOWANCE_GROUP : ALLOWANCE_READ_GROUP),
          state: loading(<AllowancePlaceholder canEdit={canEdit} />, ALLOWANCE_SUBMIT),
        },
        {
          ...(canEdit ? HOLIDAY_GROUP : HOLIDAY_READ_GROUP),
          state: loading(
            <HolidayRegionFrame
              canEdit={canEdit}
              field={<SettingsFieldPlaceholder text={HOLIDAY_FIELD} />}
            />,
            HOLIDAY_SUBMIT,
          ),
        },
        {
          ...CLOSURE_GROUP,
          state: {
            kind: 'loading',
            sections: [
              {
                fields: (
                  <ClosureDaysFrame
                    days={CLOSURE_DAYS}
                    date={<SettingsFieldPlaceholder text={CLOSURE_FIELDS.date} />}
                    label={<SettingsFieldPlaceholder text={CLOSURE_FIELDS.label} />}
                  />
                ),
              },
            ],
            submit: CLOSURE_SUBMIT,
          },
        },
        {
          ...TIME_RULES_GROUP,
          state: loading(<TimeRulesLink loading />),
        },
      ]}
    />
  );
}
