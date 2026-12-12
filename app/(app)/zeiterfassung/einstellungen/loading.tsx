import { MountFallback } from '@/components/shared/mount-boundary';
import { TimeAccountSettingsSkeleton } from '@/components/loading-states/zeiterfassung-time-account-skeletons';

export default function TimeAccountSettingsLoading() {
  return <MountFallback source="route">{<TimeAccountSettingsSkeleton />}</MountFallback>;
}
