import { OwnQualifications } from '@/components/mitarbeiter/own-qualifications';
import { ProfileSettings } from '@/components/settings/profile-settings-form';

export default function ProfileSettingsPage() {
  return (
    <ProfileSettings>
      <OwnQualifications />
    </ProfileSettings>
  );
}
