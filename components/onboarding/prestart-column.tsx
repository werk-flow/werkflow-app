import type { ReactElement, ReactNode } from 'react';

import { OnboardingColumn } from '@/components/onboarding/onboarding-column';
import { PRESTART_HEAD } from '@/components/onboarding/onboarding-words';

/**
 * The page before the first day and its loading page. Both keep the height of the section's loading view, so the
 * centered column does not move when the read starts or when little follows.
 */
export function PrestartColumn({
  loading = false,
  children,
}: {
  loading?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <OnboardingColumn head={PRESTART_HEAD} loading={loading}>
      <div className="min-h-117.5 sm:min-h-75 md:min-h-61.5">{children}</div>
    </OnboardingColumn>
  );
}
