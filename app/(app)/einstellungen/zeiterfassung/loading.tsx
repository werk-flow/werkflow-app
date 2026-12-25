import { TimeSettingsSkeleton } from '@/components/loading-states/time-settings-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function ZeiterfassungSettingsLoading() {
  return <TimeSettingsSkeleton picker={AreaPicker} />;
}
