import { JobPreferencesSkeleton } from '@/components/loading-states/job-preferences-skeleton';
import { AreaPicker } from '@/components/settings/area-picker';

export default function AuftraegeProjekteSettingsLoading() {
  return <JobPreferencesSkeleton picker={AreaPicker} />;
}
