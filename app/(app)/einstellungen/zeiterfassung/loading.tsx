import { MountFallback } from '@/components/shared/mount-boundary';
import { SettingsSectionSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';

export default function ZeiterfassungSettingsLoading() {
  return <MountFallback source="route">{<SettingsSectionSkeleton slug="zeiterfassung" />}</MountFallback>;
}
