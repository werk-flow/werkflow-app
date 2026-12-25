import { OrganizationExportSkeleton } from '@/components/loading-states/organization-export-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function DatenexportSettingsLoading() {
  return <OrganizationExportSkeleton picker={AreaPicker} />;
}
