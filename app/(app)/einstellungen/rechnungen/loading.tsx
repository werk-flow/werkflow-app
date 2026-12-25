import { InvoiceSettingsSkeleton } from '@/components/loading-states/invoice-settings-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function RechnungenSettingsLoading() {
  return <InvoiceSettingsSkeleton picker={AreaPicker} />;
}
