import { RotateCw } from 'lucide-react';
import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { StandaloneMessageSkeleton } from '@/components/shared/standalone-message';

export default function OfflineLoading() {
  return (
    <StandaloneScreen>
      <StandaloneMessageSkeleton kind="offline">
        <RotateCw />
        Erneut versuchen
      </StandaloneMessageSkeleton>
    </StandaloneScreen>
  );
}
