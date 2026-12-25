'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { SETTINGS_CHECKBOX_PLACEHOLDER } from '@/components/settings/settings-checkbox-row';
import { SettingsCheckboxWithNote } from '@/components/settings/settings-checkbox-with-note';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import {
  ALLOWANCE_FIELDS,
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
  SECOND_STEP_LABEL,
  SECOND_STEP_NOTE_ID,
  secondStepNote,
  STANDBY_RULE_FIELDS,
  STANDBY_RULE_NOTE,
  STANDBY_RULE_SUBMIT,
  standbyRuleHeading,
  TIME_RULES_GROUP,
  TimeRulesLink,
} from '@/components/settings/time-settings-parts';
import { SettingsNote } from '@/components/settings/settings-note';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { canAdminister } from '@/lib/org/can-administer';
import { BREAK_MODE_OPTIONS } from '@/lib/time-tracking/break-rule-form';

const BREAK_MODE = <BreakModePlaceholder help={BREAK_MODE_OPTIONS[0]?.description ?? ''} />;
const SECOND_STEP = (
  <SettingsCheckboxWithNote
    label={SECOND_STEP_LABEL}
    note={secondStepNote(true)}
    noteId={SECOND_STEP_NOTE_ID}
    checkbox={SETTINGS_CHECKBOX_PLACEHOLDER}
    loading
  />
);
/** As long as the words of a company without closure days, which most are. */
const CLOSURE_DAYS = (
  <SettingsNote
    loading
    text="Keine Betriebsruhe-Tage eingetragen. Der Betrieb arbeitet an jedem Werktag außer den Feiertagen. Trag Betriebsferien und Brückentage unten ein."
  />
);

function StandbyRulePlaceholder({ canEdit }: { canEdit: boolean }) {
  return (
    <>
      <DatedHistory
        loading
        today={<LoadingWords words="Zählt nicht als Arbeitszeit" />}
        label="Verlauf"
        start="Seit Beginn: Zählt nicht als Arbeitszeit."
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
      <DatedHistory loading today={<LoadingWords words="Aus" />} label="Verlauf" start="Seit Beginn: Aus." />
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
 * Einstellungen → Zeiterfassung while it loads; Büro's has the button for closure days alone. The route's
 * loading file passes the `picker`.
 */
export function TimeSettingsSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const { activeOrg } = useOrganization();
  const header = useSettingsHeader('zeiterfassung', picker);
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
              secondStep={SECOND_STEP}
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
