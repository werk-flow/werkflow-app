import { MountFallback } from '@/components/shared/mount-boundary';
import { SettingsSectionSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';

export default function ProfilSettingsLoading() {
  return <MountFallback source="route">{<SettingsSectionSkeleton slug="profil" />}</MountFallback>;
}
