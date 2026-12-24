import type { ReactElement, ReactNode } from 'react';

import type { OnboardingHead } from '@/components/onboarding/onboarding-words';
import { WordsPlaceholder } from '@/components/onboarding/words-placeholder';
import { StandaloneTitle } from '@/components/shared/standalone-screen';

/** An onboarding page that holds choices or rows: wider than `StandaloneForm`, with the same head. */
export function OnboardingColumn({
  head,
  loading = false,
  children,
}: {
  head: OnboardingHead;
  loading?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="w-full max-w-2xl space-y-6">
      <div className="space-y-2 wrap-anywhere" aria-hidden={loading || undefined}>
        <StandaloneTitle>
          {loading ? <WordsPlaceholder>{head.title}</WordsPlaceholder> : head.title}
        </StandaloneTitle>
        <p className="text-sm text-muted-foreground">
          {loading ? <WordsPlaceholder>{head.lead}</WordsPlaceholder> : head.lead}
        </p>
      </div>
      {children}
    </div>
  );
}
