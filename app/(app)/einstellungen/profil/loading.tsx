import { ProfileSettingsSkeleton } from '@/components/loading-states/profile-settings-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function ProfilSettingsLoading() {
  return <ProfileSettingsSkeleton picker={AreaPicker} />;
}
