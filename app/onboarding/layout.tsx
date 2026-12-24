import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { StandaloneForm } from '@/components/shared/standalone-form';
import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { BannerProvider } from '@/components/ui/banner';
import { Skeleton } from '@/components/ui/skeleton';
import { getAuthenticatedUser } from '@/lib/data/cached';
import { memberLeavesOnboarding } from '@/lib/subscription/helpers';

// The prestart page's own-task section confirms and reports through the
// banner, so onboarding provides it as the app layout does: without it the
// page failed to render for every member whose access starts later (found by
// the standalone screen audit, 2026-10-17).
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <BannerProvider>
      <StandaloneScreen>
        <Suspense fallback={<HeadReserve />}>
          <OnboardingGuard>{children}</OnboardingGuard>
        </Suspense>
      </StandaloneScreen>
    </BannerProvider>
  );
}

/** The head and quiet room below it while the guard decides whether any onboarding page shows. */
function HeadReserve() {
  return (
    <StandaloneForm
      title={<Skeleton className="h-8 w-56 max-w-full" />}
      description={<Skeleton className="my-0.5 h-4 w-2/3" />}
    >
      <div className="h-40" />
    </StandaloneForm>
  );
}

async function OnboardingGuard({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect('/login');
  }

  if (await memberLeavesOnboarding(user.id)) {
    redirect('/dashboard');
  }

  return <>{children}</>;
}
