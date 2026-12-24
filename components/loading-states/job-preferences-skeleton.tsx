'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  COLUMNS_GROUP,
  COLUMNS_SUBMIT,
  LOOKAHEAD_GROUP,
  LOOKAHEAD_SUBMIT,
  VisibleColumnsField,
} from '@/components/settings/jobs-projects-parts';
import { SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { SETTINGS_CHECKBOX_PLACEHOLDER } from '@/components/settings/settings-checkbox-row';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { canAdminister } from '@/lib/org/can-administer';

/** Einstellungen → Aufträge & Projekte while it loads. The route's loading file passes the working `picker`. */
export function JobPreferencesSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const { activeOrg } = useOrganization();
  const header = useSettingsHeader('auftraege-projekte', picker);
  const columns = (
    <VisibleColumnsField
      organizationName={activeOrg?.name ?? 'der aktiven Organisation'}
      checkboxOf={() => SETTINGS_CHECKBOX_PLACEHOLDER}
    />
  );
  const lookahead = <SettingsFieldPlaceholder text={SETTINGS_FIELDS.maintenanceLookahead} />;
  const groups = [
    {
      ...COLUMNS_GROUP,
      state: { kind: 'loading', sections: [{ fields: columns }], submit: COLUMNS_SUBMIT },
    },
    {
      ...LOOKAHEAD_GROUP,
      state: { kind: 'loading', sections: [{ fields: lookahead }], submit: LOOKAHEAD_SUBMIT },
    },
  ] as const;
  const isAdmin = activeOrg !== null && canAdminister(activeOrg.role);
  return (
    <FormGroupsLayout
      header={header}
      primary={COLUMNS_GROUP.id}
      groups={isAdmin ? groups : groups.slice(0, 1)}
    />
  );
}
