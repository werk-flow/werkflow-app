import { PersonnelSettingsSkeleton } from '@/components/loading-states/personnel-settings-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function MitarbeiterSettingsLoading() {
  return <PersonnelSettingsSkeleton picker={AreaPicker} />;
}
