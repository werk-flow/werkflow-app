import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { StandaloneMessageSkeleton } from '@/components/shared/standalone-message';

export default function InviteErrorLoading() {
  return (
    <StandaloneScreen>
      <StandaloneMessageSkeleton kind="blocked">Zurück zu WerkFlow</StandaloneMessageSkeleton>
    </StandaloneScreen>
  );
}
