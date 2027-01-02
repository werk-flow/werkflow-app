'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRef, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';

import { ProfileSettingsSkeleton } from '@/components/loading-states/profile-settings-skeleton';
import { ProfileAvatarSection } from '@/components/settings/profile-avatar-section';
import { NAME_GROUP, NAME_SUBMIT, PICTURE_GROUP } from '@/components/settings/profile-parts';
import { SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { useSaveChangesSubmit } from '@/components/settings/use-save-changes-submit';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { FormField } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useUserProfile } from '@/components/user/user-profile-context';
import { usePendingTask } from '@/hooks/use-server-action';
import type { UserProfile } from '@/lib/profile-reference';
import { updateProfileSettings } from '@/lib/settings/actions';
import { type ProfileSettingsValues, profileSettingsSchema } from '@/lib/settings/schemas';

const SAVE_FAILED = 'Dein Profil konnte nicht gespeichert werden.';

/** The form with the person's names; newly saved names from the server replace its values. */
function useNameGroup(profile: UserProfile): FormGroupProps<typeof NAME_GROUP.id> {
  const { refreshProfile } = useUserProfile();
  const { showBanner } = useBanner();
  const { run: runSave, isPending } = usePendingTask();
  const [saveError, setSaveError] = useState<string | null>(null);
  const firstName = profile.firstName ?? '';
  const lastName = profile.lastName ?? '';
  const form = useForm<ProfileSettingsValues>({
    resolver: zodResolver(profileSettingsSchema),
    // Not an effect with a reset: it would run again when the page comes back into view and drop the draft.
    values: { firstName, lastName },
  });

  const onSubmit = useSaveChangesSubmit(form, async (values) => {
    await runSave(async () => {
      try {
        const result = await updateProfileSettings(values);
        if (!result.success) {
          setSaveError(SAVE_FAILED);
          return;
        }
        form.reset({ firstName: result.firstName, lastName: result.lastName });
        // The action's response renders the route; the profile context reads its own copy.
        await refreshProfile();
        showBanner({ message: 'Dein Profil wurde gespeichert.', variant: 'success' });
      } catch {
        setSaveError(SAVE_FAILED);
      }
    });
  });

  const nameField = (name: keyof ProfileSettingsValues) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <Field density="form" label={SETTINGS_FIELDS[name].label} required error={fieldState.error?.message}>
          <Input
            ref={field.ref}
            name={field.name}
            value={field.value}
            onBlur={field.onBlur}
            onChange={field.onChange}
            readOnly={isPending}
            placeholder={name === 'firstName' ? 'Max' : 'Mustermann'}
          />
        </Field>
      )}
    />
  );
  const fields = (
    <FormPair>
      {nameField('firstName')}
      {nameField('lastName')}
    </FormPair>
  );
  return {
    ...NAME_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...NAME_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: saveError,
      onSubmit: (event) => {
        setSaveError(null);
        void onSubmit(event);
      },
    },
  };
}

/** Einstellungen → Profil, for every role: the person's picture, then the name, then their qualifications (`children`). */
export function ProfileSettings({ children }: { children: ReactNode }) {
  const { profile, isLoading, readFailed, refreshProfile, shellVersion } = useUserProfile();
  if (profile) {
    return (
      <LoadedProfile key={profile.id} profile={profile}>
        {children}
      </LoadedProfile>
    );
  }
  // A failed read is no empty profile: nobody may fill in and save an invented one.
  if (readFailed || !isLoading) {
    return (
      <FailedProfile key={shellVersion} onRetry={refreshProfile}>
        {children}
      </FailedProfile>
    );
  }
  return <ProfileSettingsSkeleton>{children}</ProfileSettingsSkeleton>;
}

function LoadedProfile({ profile, children }: { profile: UserProfile; children: ReactNode }) {
  const { readFailed, refreshProfile } = useUserProfile();
  const header = useSettingsHeader('profil');
  const nameGroup = useNameGroup(profile);
  return (
    <FormGroupsLayout
      header={header}
      primary={NAME_GROUP.id}
      // Picture and names come from one read, so a failed refresh holds both.
      stale={{ stale: readFailed, onRetry: refreshProfile }}
      groups={[
        {
          ...PICTURE_GROUP,
          state: { kind: 'read', content: <ProfileAvatarSection profile={profile} /> },
        },
        nameGroup,
      ]}
    >
      {children}
    </FormGroupsLayout>
  );
}

function FailedProfile({ onRetry, children }: { onRetry: () => Promise<void>; children: ReactNode }) {
  // Both groups retry the same read. A second press joins the first one.
  const pending = useRef<Promise<void> | null>(null);
  function retry() {
    pending.current ??= onRetry().finally(() => {
      pending.current = null;
    });
    return pending.current;
  }
  const header = useSettingsHeader('profil');
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        {
          ...PICTURE_GROUP,
          state: { kind: 'failed', message: 'Dein Profilbild konnte nicht geladen werden', retry },
        },
        {
          ...NAME_GROUP,
          state: { kind: 'failed', message: 'Dein Name konnte nicht geladen werden', retry },
        },
      ]}
    >
      {children}
    </FormGroupsLayout>
  );
}
