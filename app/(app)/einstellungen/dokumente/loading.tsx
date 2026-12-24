import { DocumentSettingsSkeleton } from '@/components/loading-states/document-settings-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function DokumenteSettingsLoading() {
  return <DocumentSettingsSkeleton picker={AreaPicker} />;
}
