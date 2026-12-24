'use client';

import type { ReactElement } from 'react';

import { useKiReleased } from '@/components/loading-states/ki-release';
import { useOrganization } from '@/components/organization/organization-context';
import { AiSwitchFrame } from '@/components/settings/ai-switch-frame';
import {
  AI_GROUP,
  AiNotReleased,
  DANGER_GROUP,
  DELETE_PLACEHOLDER,
  DETAILS_GROUP,
  DangerZone,
  GENERAL_GROUP,
  GENERAL_READ_GROUP,
  GENERAL_SUBMIT,
  ORGANIZATION_NAME_LENGTH,
  OrganizationAi,
  OrganizationFacts,
  OrganizationFactPlaceholder,
  OrganizationFields,
  OrganizationGeneralFacts,
} from '@/components/settings/organization-parts';
import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { SETTINGS_CHECKBOX_PLACEHOLDER } from '@/components/settings/settings-checkbox-row';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { canAdminister } from '@/lib/org/can-administer';

function editedGeneralGroup(name: string): FormGroupProps {
  const fields = (
    <OrganizationFields
      name={
        <SettingsFieldPlaceholder
          text={SETTINGS_FIELDS.organizationName}
          counted={{ value: name, maxLength: ORGANIZATION_NAME_LENGTH }}
        />
      }
      code={<SettingsFieldPlaceholder text={SETTINGS_FIELDS.organizationCode} />}
    />
  );
  return { ...GENERAL_GROUP, state: { kind: 'loading', sections: [{ fields }], submit: GENERAL_SUBMIT } };
}

function readGeneralGroup(organization: { name: string } | null): FormGroupProps {
  const name = organization && <OrganizationFactPlaceholder text={organization.name} />;
  const fields = <OrganizationGeneralFacts name={name} />;
  return { ...GENERAL_READ_GROUP, state: { kind: 'loading', sections: [{ fields }] } };
}

/** Einstellungen → Organisation while it loads. The route's loading file passes the working `picker`. */
export function OrganizationSettingsSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const { activeOrg } = useOrganization();
  const header = useSettingsHeader('organisation', picker);
  const released = useKiReleased();
  const isAdmin = activeOrg !== null && canAdminister(activeOrg.role);
  const groups: FormGroupProps[] = [
    { ...DETAILS_GROUP, state: { kind: 'loading', sections: [{ fields: <OrganizationFacts /> }] } },
    isAdmin ? editedGeneralGroup(activeOrg.name) : readGeneralGroup(activeOrg),
  ];
  const aiSwitch = released ? (
    <AiSwitchFrame enabled={null} checkbox={SETTINGS_CHECKBOX_PLACEHOLDER} />
  ) : (
    <AiNotReleased loading />
  );
  const ai = <OrganizationAi link={released ? 'loading' : null}>{isAdmin && aiSwitch}</OrganizationAi>;
  if (isAdmin || released)
    groups.push({
      ...AI_GROUP,
      ...(isAdmin && { description: SETTINGS_CARDS.ai.description }),
      state: { kind: 'loading', sections: [{ fields: ai }] },
    });
  if (isAdmin)
    groups.push({
      ...DANGER_GROUP,
      state: { kind: 'loading', sections: [{ fields: <DangerZone button={DELETE_PLACEHOLDER} /> }] },
    });
  return <FormGroupsLayout header={header} groups={groups} primary={GENERAL_GROUP.id} />;
}
