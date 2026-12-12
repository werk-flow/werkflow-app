import { MountFallback } from '@/components/shared/mount-boundary';
import { SettingsSectionSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';

export default function MitarbeiterSettingsLoading() {
  return <MountFallback source="route">{<SettingsSectionSkeleton slug="mitarbeiter" />}</MountFallback>;
}
