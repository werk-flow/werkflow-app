import type { ReactElement } from 'react';

import { CREATE_HEAD } from '@/components/onboarding/onboarding-words';
import { StandaloneForm } from '@/components/shared/standalone-form';

import { CreateOrganizationForm } from './create-organization-form';

/** The page's content without its guards, so the component contracts mount it. */
export function CreateOrganizationScreen(): ReactElement {
  return (
    <StandaloneForm title={CREATE_HEAD.title} description={CREATE_HEAD.lead}>
      <CreateOrganizationForm />
    </StandaloneForm>
  );
}
