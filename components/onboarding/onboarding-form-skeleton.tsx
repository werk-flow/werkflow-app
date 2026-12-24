import type { ReactElement, ReactNode } from 'react';

import type { OnboardingHead } from '@/components/onboarding/onboarding-words';
import { TextPlaceholder } from '@/components/onboarding/text-placeholder';
import { StandaloneActions, StandaloneFields, StandaloneForm } from '@/components/shared/standalone-form';
import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/** An onboarding form with its one field, while its route loads. */
export function OnboardingFormSkeleton({
  head,
  submit,
  children,
}: {
  head: OnboardingHead;
  submit: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <StandaloneForm
      title={
        <div aria-hidden="true">
          <StandaloneTitle>
            <TextPlaceholder>{head.title}</TextPlaceholder>
          </StandaloneTitle>
        </div>
      }
      description={<TextPlaceholder>{head.lead}</TextPlaceholder>}
    >
      <StandaloneFields>
        <div className="grid gap-1.5">
          <Skeleton className="w-32 text-action leading-normal">&nbsp;</Skeleton>
          <Skeleton className="h-11 md:h-9" />
        </div>
      </StandaloneFields>
      <StandaloneActions>
        <ButtonSkeleton size="form-submit" className="w-full">
          {submit}
        </ButtonSkeleton>
      </StandaloneActions>
      {children}
    </StandaloneForm>
  );
}
