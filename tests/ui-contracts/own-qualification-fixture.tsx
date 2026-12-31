import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OwnQualificationOverview } from '@/components/mitarbeiter/own-qualification-overview';
import type { OwnQualificationProfile } from '@/lib/qualifications/types';

export function OwnQualificationHost({
  profile,
}: {
  profile: OwnQualificationProfile | null;
}): React.JSX.Element {
  return (
    <RealtimeProvider>
      <OwnQualificationOverview profile={profile} />
    </RealtimeProvider>
  );
}
