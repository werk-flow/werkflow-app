import { MountFallback } from '@/components/shared/mount-boundary';
import { SettingsSectionSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';

export default function GrosshaendlerSettingsLoading() {
  return <MountFallback source="route">{<SettingsSectionSkeleton slug="grosshaendler" />}</MountFallback>;
}
