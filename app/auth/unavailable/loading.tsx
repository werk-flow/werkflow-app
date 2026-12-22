import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { StandaloneMessageSkeleton } from '@/components/shared/standalone-message';

export default function AuthUnavailableLoading() {
  return (
    <StandaloneScreen>
      <StandaloneMessageSkeleton kind="unavailable">Zur Anmeldung</StandaloneMessageSkeleton>
    </StandaloneScreen>
  );
}
