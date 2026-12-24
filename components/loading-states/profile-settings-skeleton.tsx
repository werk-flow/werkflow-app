'use client';

import type { ReactElement } from 'react';

import {
  NAME_GROUP,
  NAME_SUBMIT,
  PICTURE_GROUP,
  ProfilePicturePlaceholder,
} from '@/components/settings/profile-parts';
import { SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { useUserProfile } from '@/components/user/user-profile-context';

/** Einstellungen → Profil while it loads. The route's loading file passes the working `picker`. */
export function ProfileSettingsSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const { profile } = useUserProfile();
  const header = useSettingsHeader('profil', picker);
  const picture = <ProfilePicturePlaceholder hasPicture={Boolean(profile?.avatarPath)} />;
  const fields = (
    <FormPair>
      <SettingsFieldPlaceholder text={SETTINGS_FIELDS.firstName} />
      <SettingsFieldPlaceholder text={SETTINGS_FIELDS.lastName} />
    </FormPair>
  );
  return (
    <FormGroupsLayout
      header={header}
      primary={NAME_GROUP.id}
      groups={[
        { ...PICTURE_GROUP, state: { kind: 'loading', sections: [{ fields: picture }] } },
        { ...NAME_GROUP, state: { kind: 'loading', sections: [{ fields }], submit: NAME_SUBMIT } },
      ]}
    />
  );
}
