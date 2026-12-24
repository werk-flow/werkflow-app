import { OrganizationSettingsSkeleton } from '@/components/loading-states/organization-settings-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function OrganisationSettingsLoading() {
  return <OrganizationSettingsSkeleton picker={AreaPicker} />;
}
