'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';

import { updateProfileSettings } from '@/lib/settings/actions';
import { type ProfileSettingsValues, profileSettingsSchema } from '@/lib/settings/schemas';
import { useSaveChangesSubmit } from '@/components/settings/use-save-changes-submit';
import { ProfileAvatarSection } from '@/components/settings/profile-avatar-section';
import { DisplayNameBody } from '@/components/settings/profile-card-parts';
import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { useBanner } from '@/components/ui/banner';
import { useUserProfile } from '@/components/user/user-profile-context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Form, FormField } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { InlinePending } from '@/components/ui/inline-pending';
import { SectionError } from '@/components/ui/section-error';
import { usePendingTask } from '@/hooks/use-server-action';

async function saveProfileSettings(
  values: ProfileSettingsValues,
  {
    refreshProfile,
    showBanner,
  }: {
    refreshProfile: () => Promise<void>;
    showBanner: ReturnType<typeof useBanner>['showBanner'];
  },
): Promise<void> {
  try {
    const result = await updateProfileSettings(values);

    if (!result.success) {
      showBanner({
        message: 'Dein Profil konnte nicht gespeichert werden.',
        variant: 'error',
      });
      return;
    }

    // The action's response renders the route; the profile context reads its own copy.
    await refreshProfile();
    showBanner({
      message: 'Dein Profil wurde gespeichert.',
      variant: 'success',
    });
  } catch {
    showBanner({
      message: 'Dein Profil konnte nicht gespeichert werden.',
      variant: 'error',
    });
  }
}

export function ProfileSettingsForm() {
  const { profile, readFailed, refreshProfile } = useUserProfile();
  const { showBanner } = useBanner();
  const { run: runSave, isPending: isSaving } = usePendingTask();

  const form = useForm<ProfileSettingsValues>({
    resolver: zodResolver(profileSettingsSchema),
    defaultValues: {
      firstName: profile?.firstName ?? '',
      lastName: profile?.lastName ?? '',
    },
  });

  useEffect(() => {
    form.reset({
      firstName: profile?.firstName ?? '',
      lastName: profile?.lastName ?? '',
    });
  }, [form, profile?.firstName, profile?.lastName]);

  const onSubmit = useSaveChangesSubmit(form, async (values) => {
    await runSave(() => saveProfileSettings(values, { refreshProfile, showBanner }));
  });

  // A failed read is no empty profile: nobody may fill in and save an invented one.
  if (!profile && readFailed)
    return <SectionError title="Dein Profil konnte nicht geladen werden" onRetry={refreshProfile} />;

  return (
    <div className="space-y-6">
      <ProfileAvatarSection />

      <Card>
        <SettingsCardHeading
          {...SETTINGS_CARDS.displayName}
          pending={<InlinePending active={isSaving} label="Profil wird gespeichert" />}
        />
        <Form {...form}>
          <form onSubmit={onSubmit}>
            <DisplayNameBody
              fields={
                <>
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field, fieldState }) => (
                      <Field {...SETTINGS_FIELDS.firstName} error={fieldState.error?.message}>
                        <Input placeholder="Max" {...field} />
                      </Field>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="lastName"
                    render={({ field, fieldState }) => (
                      <Field {...SETTINGS_FIELDS.lastName} error={fieldState.error?.message}>
                        <Input placeholder="Mustermann" {...field} />
                      </Field>
                    )}
                  />
                </>
              }
              submit={
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Speichert…' : 'Profil speichern'}
                </Button>
              }
            />
          </form>
        </Form>
      </Card>
    </div>
  );
}
