import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export default function PhotoPrivacyLoading() {
  return (
    <StandaloneScreen guest>
      <div className="w-full max-w-md space-y-6">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-18 w-full" />
        {['receivers', 'content', 'purpose', 'rights'].map((section) => (
          <div key={section} className="space-y-1">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-20 w-full" />
          </div>
        ))}
        <ButtonSkeleton variant="outline" size="form-submit">
          Zurück
        </ButtonSkeleton>
      </div>
    </StandaloneScreen>
  );
}
